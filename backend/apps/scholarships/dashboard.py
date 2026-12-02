"""The scholarship work waiting for each role, for the dashboard: counts, each with the queue it opens, or the
student's latest application."""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import PLACEMENT_ROLES, Role
from apps.workflow.dashboard import tile

from .access import APPROVER_STAGE, visible_cases
from .choices import ApplicationStatus as S

APPROVAL_STAGES = tuple(APPROVER_STAGE.values())


def staff_tiles(user):
    cases = visible_cases(user)

    def at(status):
        return cases.filter(status=status).count()

    if user.role in PLACEMENT_ROLES:
        return [tile('Applications to verify', at(S.PLACEMENT_VERIFICATION), S.PLACEMENT_VERIFICATION),
                tile('Returned to students', at(S.RETURNED), S.RETURNED),
                tile('Shortlisted, to forward', at(S.AWAITING_FORWARDING), S.AWAITING_FORWARDING),
                tile('With the approvers', cases.filter(status__in=APPROVAL_STAGES).count()),
                tile('Award letters waiting for the signed copy',
                     cases.filter(award_letter__isnull=False, award_letter__signed_issued_on__isnull=True).count()),
                tile('Completed', at(S.COMPLETED), S.COMPLETED)]
    if user.role == Role.DAC_MEMBER:
        return [tile('Cases to interview and decide', at(S.DAC_REVIEW), S.DAC_REVIEW)]
    if stage := APPROVER_STAGE.get(user.role):
        return [tile('Cases waiting for your approval', at(stage), stage)]
    if user.role == Role.FINANCE_OFFICER:
        return [tile('Fee adjustments to record', at(S.AWAITING_FEE_ADJUSTMENT), S.AWAITING_FEE_ADJUSTMENT),
                tile('Completed', at(S.COMPLETED), S.COMPLETED)]
    return []


def student_summary(user):
    app = user.scholarship_applications.select_related('cycle').order_by('-pk').first()
    if app is None:
        return None
    return {'id': app.pk, 'cycle': app.cycle.name, 'status': app.status, 'status_label': app.get_status_display()}


class DashboardView(APIView):
    """The signed-in user's scholarship work: the student's latest application, or the staff member's counts."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        if request.user.role == Role.STUDENT:
            return Response({'application': student_summary(request.user)})
        return Response({'tiles': staff_tiles(request.user)})
