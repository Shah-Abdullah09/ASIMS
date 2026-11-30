"""The student's work during the internship (documents, Form E weekly log, Form D progress reports) and the
Faculty Supervisor's review of it. Both kinds of entry follow the same rules (models.SupervisedEntry)."""
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.audit.log import record
from apps.audit.models import AuditAction

from .alerts import work_reviewed, work_saved
from .choices import ReviewStatus
from .models import InternshipDocument


def to_review():
    """An expression counting the log entries and progress reports waiting for the Faculty Supervisor's review."""
    pending = ReviewStatus.PENDING
    return (Count('activity_log', filter=Q(activity_log__review_status=pending), distinct=True)
            + Count('progress_reports', filter=Q(progress_reports__review_status=pending), distinct=True))


def store_document(internship, kind, serializer, request):
    """Save a checked upload (an UploadSerializer) as the internship's document of `kind`, replacing the old file."""
    doc = internship.documents.filter(kind=kind).first() or InternshipDocument(internship=internship, kind=kind)
    old = doc.take(serializer.validated_data['file'], serializer.scan_type, request.user)
    with transaction.atomic():
        doc.save()
        record(AuditAction.DOCUMENT_UPLOADED, request=request, target=doc, internship=internship.pk, kind=kind,
               name=doc.original_name, replaced=bool(old))
        if old:
            transaction.on_commit(lambda: old[0].delete(old[1]))
    return doc


def save_entry(internship, model, key, values, request):
    """Create or change the student's entry picked by `key` (e.g. {'week': 3}); it goes (back) to the Faculty
    Supervisor for review. An accepted entry stays as it is."""
    with transaction.atomic():
        entry = model.objects.select_for_update().filter(internship=internship, **key).first()
        if entry is not None and entry.review_status == ReviewStatus.ACCEPTED:
            raise ValidationError({'detail': f'Your Faculty Supervisor has accepted the {entry.title}, so it can no '
                                             'longer be changed.'})
        revised = entry is not None
        entry = entry or model(internship=internship, **key)
        for field, value in values.items():
            setattr(entry, field, value)
        entry.review_status = ReviewStatus.PENDING
        entry.save()
        record(AuditAction.WORK_SAVED, request=request, target=entry, internship=internship.pk, entry=entry.title,
               revised=revised)
        work_saved(internship, entry, revised)
    return entry


def review_entry(entry, status, remarks, request):
    """The Faculty Supervisor accepts the entry, or returns it for revision (remarks are required then)."""
    remarks = remarks.strip()
    if status == ReviewStatus.NEEDS_REVISION and not remarks:
        raise ValidationError({'remarks': 'Say what the student should revise.'})
    with transaction.atomic():
        entry.review_status, entry.review_remarks = status, remarks
        entry.reviewed_by, entry.reviewed_at = request.user, timezone.now()
        entry.save()
        record(AuditAction.WORK_REVIEWED, request=request, target=entry, internship=entry.internship_id,
               entry=entry.title, status=status)
        work_reviewed(entry.internship, entry)
