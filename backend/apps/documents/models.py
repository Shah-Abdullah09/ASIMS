from django.conf import settings
from django.core.files.base import ContentFile
from django.db import models, transaction
from django.utils import timezone

from .choices import DocumentReview
from .paths import stored_name


class UploadedFile(models.Model):
    """A file someone uploaded, stored under a random name. Each kind of file adds the link to its case, the
    `file` field (its upload folder) and `uploaded_by` (its reverse name)."""
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=50)
    size = models.PositiveIntegerField(help_text='Bytes')
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        abstract = True

    def take(self, upload, scan_type, user):
        """Put a checked upload (`scan_type` is the (content type, extension) found by inspect_upload) into this
        record. Returns the replaced file as (storage, name), to delete once the change is committed, or None."""
        old = (self.file.storage, self.file.name) if self.pk and self.file else None
        content_type, ext = scan_type
        self.original_name = upload.name[:255]
        upload.name = stored_name(ext)
        self.file = upload
        self.content_type, self.size = content_type, upload.size
        self.uploaded_by, self.uploaded_at = user, timezone.now()
        return old


class ReviewedFile(UploadedFile):
    """An uploaded file the Placement Office checks: Verified, or Needs clarification with a note the student sees.
    A new upload clears the check, since the new file has to be checked again."""
    review_status = models.CharField(max_length=20, choices=DocumentReview.choices, blank=True)
    review_note = models.CharField(max_length=500, blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                    related_name='+')
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True

    def take(self, upload, scan_type, user):
        old = super().take(upload, scan_type, user)
        self.clear_review()
        return old

    def clear_review(self):
        self.review_status, self.review_note, self.reviewed_by, self.reviewed_at = '', '', None, None

    def review(self, status, note, user):
        self.review_status, self.review_note, self.reviewed_by, self.reviewed_at = status, note, user, timezone.now()
        self.save(update_fields=['review_status', 'review_note', 'reviewed_by', 'reviewed_at'])


class IssuedLetter(models.Model):
    """A letter ASIMS generates as a PDF and the Placement Office signs and stamps by hand. The office records when
    the signed copy was issued and may upload its scan, which the student then gets instead of the PDF.

    Each letter adds the link to its case and the `pdf`, `signed_scan` and `signed_marked_by` fields (their upload
    folder and reverse name differ)."""
    reference = models.CharField(max_length=60, unique=True)
    issued_on = models.DateField()
    generated_at = models.DateTimeField(auto_now_add=True)
    signed_issued_on = models.DateField(null=True, blank=True)
    signed_scan_original_name = models.CharField(max_length=255, blank=True)
    signed_scan_content_type = models.CharField(max_length=50, blank=True)
    signed_scan_size = models.PositiveIntegerField(null=True, blank=True)
    signed_scan_uploaded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True

    def __str__(self):
        return self.reference

    def save_pdf(self, content, filename):
        """Store a newly generated PDF; when the letter is regenerated, the old file is deleted."""
        old = (self.pdf.storage, self.pdf.name) if self.pk and self.pdf else None
        self.pdf.save(filename, ContentFile(content), save=False)
        self.save()
        if old:
            old[0].delete(old[1])

    def record_signed_copy(self, issued_on, user, upload=None, scan_type=None):
        """Record when the signed copy was issued and, optionally, its scan (`scan_type` is the (content type,
        extension) found by inspect_upload). A new scan replaces the old one, which is deleted after the commit.
        Returns True the first time the signed copy is recorded."""
        first = self.signed_issued_on is None
        self.signed_issued_on, self.signed_marked_by = issued_on, user
        old = None
        if upload:
            old = (self.signed_scan.storage, self.signed_scan.name) if self.signed_scan else None
            content_type, ext = scan_type
            self.signed_scan_original_name = upload.name[:255]
            upload.name = stored_name(ext)
            self.signed_scan = upload
            self.signed_scan_content_type, self.signed_scan_size = content_type, upload.size
            self.signed_scan_uploaded_at = timezone.now()
        self.save()
        if old:
            transaction.on_commit(lambda: old[0].delete(old[1]))
        return first
