from django.db.models import Q
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.response import Response

from apps.accounts.models import PLACEMENT_ROLES, Role, User
from apps.accounts.permissions import has_role
from apps.audit.log import record
from apps.audit.models import AuditAction
from apps.workflow.engine import WorkflowError
from apps.workflow.serializers import ActionSerializer
from apps.workflow.views import run_action, workflow_error

from .access import STAFF_ROLES, visible_internships
from .choices import InternshipStatus
from .models import Company, Internship
from .serializers import (AssignSupervisorSerializer, CompanySerializer, InternshipSerializer,
                          StaffInternshipListSerializer, StaffInternshipSerializer, SubmitSerializer,
                          SupervisorSerializer)
from .workflow import RUNNER, assign_supervisor

EDITABLE = (InternshipStatus.DRAFT, InternshipStatus.RETURNED)


class StudentInternshipViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                               mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """A student's own internship requests. Other students' requests are invisible (404)."""

    queryset = Internship.objects.none()  # for the API schema; get_queryset limits it to the student
    permission_classes = [has_role(Role.STUDENT)]
    serializer_class = InternshipSerializer
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        return (Internship.objects.filter(student=self.request.user).select_related('program', 'company')
                .prefetch_related('status_history__changed_by'))

    def perform_create(self, serializer):
        internship = serializer.save()
        record(AuditAction.INTERNSHIP_CREATED, request=self.request, target=internship)

    def perform_update(self, serializer):
        if serializer.instance.status not in EDITABLE:
            raise ValidationError({'detail': 'This request has been submitted and can no longer be changed.'})
        serializer.save()
        record(AuditAction.INTERNSHIP_SAVED, request=self.request, target=serializer.instance,
               fields=sorted(serializer.validated_data))

    @action(detail=True, methods=['post'])
    def submit(self, request, pk=None):
        """Send the request to the DIC: the first time, or again after it was returned."""
        internship = self.get_object()
        serializer = SubmitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        step = 'resubmit' if internship.status == InternshipStatus.RETURNED else 'submit'
        if error := run_action(RUNNER, internship.pk, step, request.user, request,
                               remarks=serializer.validated_data['remarks']):
            return error
        return Response(self.get_serializer(self.get_object()).data)


class StaffInternshipViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Staff work on submitted requests; each role sees what access.visible_internships gives it.
    Query parameters: status, search (student name, email or Registration ID, or company)."""

    queryset = Internship.objects.none()  # for the API schema; get_queryset applies access.visible_internships
    permission_classes = [has_role(*STAFF_ROLES)]

    def get_serializer_class(self):
        return StaffInternshipListSerializer if self.action == 'list' else StaffInternshipSerializer

    def get_queryset(self):
        qs = visible_internships(self.request.user).select_related('student__department', 'company', 'program',
                                                                   'supervisor')
        if self.action != 'list':
            return qs.prefetch_related('status_history__changed_by')
        params = self.request.query_params
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        if search := params.get('search', '').strip():
            qs = qs.filter(Q(student__full_name__icontains=search) | Q(student__email__icontains=search)
                           | Q(student__registration_id__icontains=search) | Q(company__name__icontains=search))
        return qs.order_by('-submitted_at', 'pk')

    @action(detail=True, methods=['post'], url_path='actions')
    def take_action(self, request, pk=None):
        """Move the request along the chain: {action, remarks}. The detail lists the actions open to the current
        user in `available_actions`. Every action is recorded."""
        internship = self.get_object()
        serializer = ActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if error := run_action(RUNNER, internship.pk, serializer.validated_data['action'], request.user, request,
                               remarks=serializer.validated_data['remarks']):
            return error
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path='supervisor')
    def supervisor(self, request, pk=None):
        """The DIC assigns the Faculty Supervisor ({supervisor}), or changes them later."""
        internship = self.get_object()
        serializer = AssignSupervisorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            assign_supervisor(internship.pk, serializer.validated_data['supervisor'], request.user, request)
        except WorkflowError as exc:
            return workflow_error(exc)
        return Response(self.get_serializer(self.get_object()).data)


class SupervisorListView(ListAPIView):
    """The active Faculty Supervisors of the DIC's department."""

    permission_classes = [has_role(Role.DIC)]
    serializer_class = SupervisorSerializer
    pagination_class = None

    def get_queryset(self):
        return User.objects.filter(role=Role.FACULTY_SUPERVISOR, is_active=True,
                                   department_id=self.request.user.department_id).order_by('full_name')


class CompanyViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.UpdateModelMixin,
                     viewsets.GenericViewSet):
    """The shared list of companies (?search= by name). Students and staff add companies; the Placement Office
    corrects them."""

    queryset = Company.objects.all()
    serializer_class = CompanySerializer
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_permissions(self):
        roles = PLACEMENT_ROLES if self.action == 'partial_update' else (Role.STUDENT, Role.DIC, *PLACEMENT_ROLES)
        return [has_role(*roles)()]

    def get_queryset(self):
        if search := self.request.query_params.get('search', '').strip():
            return self.queryset.filter(name__icontains=search)
        return self.queryset

    def perform_create(self, serializer):
        company = serializer.save(added_by=self.request.user)
        record(AuditAction.COMPANY_CHANGED, request=self.request, target=company, change='created', name=company.name)

    def perform_update(self, serializer):
        company = serializer.save()
        record(AuditAction.COMPANY_CHANGED, request=self.request, target=company, change='updated',
               fields=sorted(serializer.validated_data))
