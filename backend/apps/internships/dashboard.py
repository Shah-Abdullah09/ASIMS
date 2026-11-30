"""The internship work waiting for each role, for the dashboard: counts, each with the queue it opens."""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import PLACEMENT_ROLES, Role
from apps.documents.choices import DocumentReview

from .access import visible_internships
from .choices import CLOSED
from .choices import InternshipStatus as S
from .deadlines import overdue
from .models import InternshipDocument
from .progress import to_review


def tile(label, count, status=''):
    """One figure; `status` filters the staff queue it links to."""
    return {'label': label, 'count': count, 'status': status}


def staff_tiles(user):
    internships = visible_internships(user)

    def at(status):
        return internships.filter(status=status).count()

    if user.role == Role.DIC:
        return [tile('Requests to review', at(S.DIC_REVIEW), S.DIC_REVIEW),
                tile('Supervisors to assign', at(S.APPROVED), S.APPROVED),
                tile('Records to verify', at(S.DIC_VERIFICATION), S.DIC_VERIFICATION),
                tile('Internships in progress', at(S.IN_PROGRESS), S.IN_PROGRESS)]
    if user.role in PLACEMENT_ROLES:
        documents = InternshipDocument.objects.filter(internship__in=internships.exclude(status__in=CLOSED))
        return [tile('Requests to approve', at(S.PLACEMENT_APPROVAL), S.PLACEMENT_APPROVAL),
                tile('Letters waiting for the signed copy',
                     internships.filter(letter__isnull=False, letter__signed_issued_on__isnull=True).count()),
                tile('Final verifications', at(S.PLACEMENT_VERIFICATION), S.PLACEMENT_VERIFICATION),
                tile('Waiting for corrected documents', at(S.DOCUMENTS_INCOMPLETE), S.DOCUMENTS_INCOMPLETE),
                tile('Documents not checked yet', documents.filter(review_status='').count()),
                tile('Documents verified', documents.filter(review_status=DocumentReview.VERIFIED).count()),
                tile('Documents needing clarification',
                     documents.filter(review_status=DocumentReview.NEEDS_CLARIFICATION).count())]
    if user.role == Role.FACULTY_SUPERVISOR:
        current = internships.exclude(status__in=CLOSED)
        waiting = current.aggregate(n=to_review())['n']
        return [tile('Current students', current.count()),
                tile('Log entries and reports to review', waiting, S.IN_PROGRESS),
                tile('Final work to evaluate', at(S.FACULTY_REVIEW), S.FACULTY_REVIEW)]
    return []


def student_summary(user):
    internship = user.internships.exclude(status__in=CLOSED).first() or user.internships.first()
    if internship is None:
        return None
    return {'id': internship.pk, 'reference': internship.reference, 'status': internship.status,
            'status_label': internship.get_status_display(),
            'overdue': len(overdue(internship)) if internship.status == S.IN_PROGRESS else 0}


class DashboardView(APIView):
    """The signed-in user's internship work: the student's current internship, or the staff member's counts."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        if request.user.role == Role.STUDENT:
            return Response({'internship': student_summary(request.user)})
        return Response({'tiles': staff_tiles(request.user)})
