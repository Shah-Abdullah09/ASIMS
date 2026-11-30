from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import PLACEMENT_ROLES, Role, User
from apps.accounts.permissions import has_role
from apps.audit.log import record
from apps.audit.models import AuditAction
from apps.documents.serializers import DocumentReviewSerializer, SignedLetterSerializer, UploadSerializer
from apps.documents.views import letter_response, private_file
from apps.workflow.engine import WorkflowError
from apps.workflow.serializers import ActionSerializer
from apps.workflow.views import run_action, workflow_error

from .access import STAFF_ROLES, can_open, visible_internships
from .alerts import signed_letter_ready
from .choices import DocumentKind, InternshipStatus
from .forms import BLANK_FORMS, render_form_d, render_form_e
from .letters import issue_recommendation_letter, render_completion_summary
from .models import Company, FinalDeadline, Internship, InternshipDocument, RecommendationLetter
from .progress import review_entry, save_entry, store_document, to_review
from .serializers import (ActivityLogEntrySerializer, AssignSupervisorSerializer, CompanySerializer,
                          DocumentUploadSerializer, EvaluationSerializer, FinalDeadlineSerializer, InternshipSerializer,
                          MergeSerializer,
                          ProgressReportSerializer, ReviewSerializer, SiteSupervisorSerializer,
                          StaffInternshipListSerializer, StaffInternshipSerializer, SubmitSerializer,
                          SupervisorSerializer)
from .workflow import DOCUMENT_STAGES, RUNNER, assign_supervisor

EDITABLE = (InternshipStatus.DRAFT, InternshipStatus.RETURNED)
DETAIL_PREFETCH = ['status_history__changed_by', 'documents', 'activity_log__reviewed_by',
                   'progress_reports__reviewed_by']
# The student's work during the internship, by URL: (serializer, the field that picks the entry)
WORK = {'activity-log': (ActivityLogEntrySerializer, 'week'), 'progress-reports': (ProgressReportSerializer, 'number')}


class StudentInternshipViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                               mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """A student's own internship requests. Other students' requests are invisible (404)."""

    queryset = Internship.objects.none()  # for the API schema; get_queryset limits it to the student
    permission_classes = [has_role(Role.STUDENT)]
    serializer_class = InternshipSerializer
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        return (Internship.objects.filter(student=self.request.user)
                .select_related('program', 'company', 'supervisor', 'letter', 'evaluation')
                .prefetch_related(*DETAIL_PREFETCH))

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

    @action(detail=True, methods=['post'])
    def start(self, request, pk=None):
        """Start the internship once the joining form is uploaded and the site supervisor recorded."""
        if error := run_action(RUNNER, self.get_object().pk, 'start', request.user, request,
                               remarks='Joined the company.'):
            return error
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path='submit-final')
    def submit_final(self, request, pk=None):
        """Send the final work (log, progress reports, final report, completion certificate) to the Faculty
        Supervisor for evaluation."""
        serializer = SubmitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if error := run_action(RUNNER, self.get_object().pk, 'submit_final', request.user, request,
                               remarks=serializer.validated_data['remarks']):
            return error
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path='resubmit-documents')
    def resubmit_documents(self, request, pk=None):
        """Send the corrected documents back to the Placement Office."""
        if error := run_action(RUNNER, self.get_object().pk, 'resubmit_documents', request.user, request,
                               remarks='Documents corrected.'):
            return error
        return Response(self.get_serializer(self.get_object()).data)

    def _working(self):
        """The request, while the student can add documents and the site supervisor."""
        internship = self.get_object()
        if internship.status not in DOCUMENT_STAGES:
            raise ValidationError({'detail': 'Documents are added once your Faculty Supervisor is assigned.'})
        return internship

    @action(detail=True, methods=['post'], url_path='site-supervisor')
    def site_supervisor(self, request, pk=None):
        """The site supervisor at the company: name, designation, and an email or phone number."""
        serializer = SiteSupervisorSerializer(self._working(), data=request.data)
        serializer.is_valid(raise_exception=True)
        internship = serializer.save()
        record(AuditAction.INTERNSHIP_SAVED, request=request, target=internship,
               fields=sorted(serializer.validated_data))
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path='documents',
            parser_classes=[MultiPartParser, FormParser])
    def upload_document(self, request, pk=None):
        """Upload one document ({kind, file}); a new file of the same kind replaces the old one."""
        internship = self._working()
        serializer = DocumentUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        store_document(internship, serializer.validated_data['kind'], serializer, request)
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path=r'(?P<kind>activity-log|progress-reports)')
    def save_work(self, request, pk=None, kind=None):
        """Write or change a Form E week ({week, tasks}) or a Form D progress report ({number, tasks_performed,
        learning_experience, challenges}) while the internship is in progress."""
        internship = self.get_object()
        if internship.status != InternshipStatus.IN_PROGRESS:
            raise ValidationError({'detail': 'The log and progress reports are written while the internship is in '
                                             'progress.'})
        serializer_class, key = WORK[kind]
        serializer = serializer_class(data=request.data, context={'internship': internship})
        serializer.is_valid(raise_exception=True)
        values = dict(serializer.validated_data)
        save_entry(internship, serializer_class.Meta.model, {key: values.pop(key)}, values, request)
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
                                                                   'supervisor', 'letter', 'evaluation')
        if self.action != 'list':
            return qs.prefetch_related(*DETAIL_PREFETCH)
        params = self.request.query_params
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        if search := params.get('search', '').strip():
            qs = qs.filter(Q(student__full_name__icontains=search) | Q(student__email__icontains=search)
                           | Q(student__registration_id__icontains=search) | Q(company__name__icontains=search))
        return qs.annotate(to_review=to_review()).order_by('-submitted_at', 'pk')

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


    # ---------- recommendation letter ----------

    def _letter(self):
        if self.request.user.role not in PLACEMENT_ROLES:
            raise PermissionDenied('Only the Placement Office handles the recommendation letter.')
        letter = getattr(self.get_object(), 'letter', None)
        if letter is None:
            raise ValidationError({'detail': 'There is no letter yet; it is generated when the request is approved.'})
        return letter

    @action(detail=True, methods=['post'], url_path='letter/signed',
            parser_classes=[MultiPartParser, FormParser, JSONParser])
    def signed_letter(self, request, pk=None):
        """Placement records the date the signed letter was issued (collected by the student), optionally with its
        scan. A new scan replaces the previous one."""
        letter = self._letter()
        serializer = SignedLetterSerializer(data=request.data, context={'letter': letter})
        serializer.is_valid(raise_exception=True)
        upload = serializer.validated_data.get('file')
        with transaction.atomic():
            first = letter.record_signed_copy(serializer.validated_data['signed_issued_on'], request.user, upload,
                                              getattr(serializer, 'scan_type', None))
            record(AuditAction.SIGNED_RECOMMENDATION_ISSUED, request=request, target=letter,
                   internship=letter.internship_id, signed_issued_on=str(letter.signed_issued_on), scan=bool(upload))
            if first:
                signed_letter_ready(letter.internship)
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path='letter/regenerate')
    def regenerate_letter(self, request, pk=None):
        """Placement generates the letter again after correcting a detail, e.g. the company address; only before
        the signed copy is issued."""
        letter = self._letter()
        if letter.signed_issued_on:
            raise ValidationError({'detail': 'The signed letter has already been issued.'})
        letter = issue_recommendation_letter(letter.internship)
        record(AuditAction.RECOMMENDATION_LETTER_GENERATED, request=request, target=letter,
               internship=letter.internship_id, reference=letter.reference, regenerated=True)
        return Response(self.get_serializer(self.get_object()).data)


    @action(detail=True, methods=['post'],
            url_path=r'(?P<kind>activity-log|progress-reports)/(?P<entry_id>\d+)/review')
    def review_work(self, request, pk=None, kind=None, entry_id=None):
        """The Faculty Supervisor accepts a log entry or progress report, or returns it for revision with
        remarks."""
        internship = self.get_object()
        if internship.supervisor_id != request.user.pk:
            raise PermissionDenied('Only the Faculty Supervisor of this internship reviews its work.')
        entry = get_object_or_404(WORK[kind][0].Meta.model, internship=internship, pk=entry_id)
        serializer = ReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        review_entry(entry, serializer.validated_data['status'], serializer.validated_data['remarks'], request)
        return Response(self.get_serializer(self.get_object()).data)


    # ---------- the Faculty Supervisor's evaluation ----------

    def _evaluating(self, stages=(InternshipStatus.FACULTY_REVIEW,)):
        """The internship, while its own Faculty Supervisor evaluates the final work."""
        internship = self.get_object()
        if internship.supervisor_id != self.request.user.pk:
            raise PermissionDenied('Only the Faculty Supervisor of this internship evaluates it.')
        if internship.status not in stages:
            raise ValidationError({'detail': 'The evaluation is entered once the student has submitted the final '
                                             'work.'})
        return internship

    @action(detail=True, methods=['post'])
    def evaluation(self, request, pk=None):
        """Save the Form C ratings and the marks (any of them; submitted with 'submit_evaluation')."""
        internship = self._evaluating()
        existing = getattr(internship, 'evaluation', None)
        serializer = EvaluationSerializer(existing, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        evaluation = serializer.save(internship=internship, evaluated_by=request.user)
        record(AuditAction.EVALUATION_SAVED, request=request, target=evaluation, internship=internship.pk,
               total=str(evaluation.total), grade=evaluation.grade)
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'], url_path='form-c', parser_classes=[MultiPartParser, FormParser])
    def form_c(self, request, pk=None):
        """Upload the signed Form C the site supervisor sent (a new file replaces the old one); also when the
        Placement Office asks for a clearer copy."""
        internship = self._evaluating((InternshipStatus.FACULTY_REVIEW, InternshipStatus.DOCUMENTS_INCOMPLETE))
        serializer = UploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        store_document(internship, DocumentKind.FORM_C, serializer, request)
        return Response(self.get_serializer(self.get_object()).data)


    @action(detail=True, methods=['post'], url_path=r'documents/(?P<doc_id>\d+)/review')
    def review_document(self, request, pk=None, doc_id=None):
        """Placement's final check of one document: Verified, or Needs clarification with a note."""
        internship = self.get_object()
        if request.user.role not in PLACEMENT_ROLES:
            raise PermissionDenied('Only the Placement Office verifies the documents.')
        if internship.status != InternshipStatus.PLACEMENT_VERIFICATION:
            raise ValidationError({'detail': 'Documents are verified while the internship is with the Placement '
                                             'Office for final verification.'})
        serializer = DocumentReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        doc = get_object_or_404(internship.documents, pk=doc_id)
        doc.review(serializer.validated_data['review_status'], serializer.validated_data['note'], request.user)
        record(AuditAction.DOCUMENT_REVIEWED, request=request, target=doc, internship=internship.pk, kind=doc.kind,
               review_status=doc.review_status, note=doc.review_note)
        return Response(self.get_serializer(self.get_object()).data)


def pdf_response(content, filename):
    response = HttpResponse(content, content_type='application/pdf')
    response['Content-Disposition'] = f'inline; filename="{filename}"'
    response['Cache-Control'] = 'private, no-store'
    return response


class FormDownloadView(APIView):
    """Form D (one progress report) or Form E (the activity log), filled in, for the student or staff who can open
    the internship: form-d-1, form-d-2, form-d-3 or form-e."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={(200, 'application/pdf'): OpenApiTypes.BINARY})
    def get(self, request, internship_id, form):
        internship = get_object_or_404(
            Internship.objects.select_related('student__department', 'company', 'supervisor'), pk=internship_id)
        if not can_open(request.user, internship):
            raise NotFound()
        if form == 'form-e' and internship.activity_log.exists():
            return pdf_response(render_form_e(internship), f'form-e-{internship.pk}.pdf')
        if form.startswith('form-d-'):
            report = get_object_or_404(internship.progress_reports.select_related('reviewed_by'),
                                       number=form.removeprefix('form-d-'))
            return pdf_response(render_form_d(internship, report), f'form-d-{report.number}-{internship.pk}.pdf')
        raise NotFound('This form has nothing written in it yet.')


class BlankFormView(APIView):
    """The blank official forms to print and fill in by hand: form-c, form-d or form-e."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={(200, 'application/pdf'): OpenApiTypes.BINARY})
    def get(self, request, form):
        if form not in BLANK_FORMS:
            raise NotFound()
        return pdf_response(BLANK_FORMS[form](), f'{form}-blank.pdf')


class SummaryDownloadView(APIView):
    """The completion summary of a completed internship, for its student or staff who can open it."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={(200, 'application/pdf'): OpenApiTypes.BINARY})
    def get(self, request, internship_id):
        internship = get_object_or_404(
            Internship.objects.select_related('student__department', 'company', 'program', 'supervisor', 'evaluation'),
            pk=internship_id, status=InternshipStatus.COMPLETED)
        if not can_open(request.user, internship):
            raise NotFound()
        return pdf_response(render_completion_summary(internship), f'internship-summary-{internship.pk}.pdf')


class LetterDownloadView(APIView):
    """The recommendation letter for its student or staff who can open the request: the signed scan once uploaded,
    otherwise the PDF; staff can still ask for the generated one (?version=generated)."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={(200, '*/*'): OpenApiTypes.BINARY})
    def get(self, request, internship_id):
        letter = get_object_or_404(RecommendationLetter.objects.select_related('internship'),
                                   internship_id=internship_id)
        if not can_open(request.user, letter.internship):
            raise NotFound()  # do not reveal that the letter exists
        generated = request.query_params.get('version') == 'generated' and request.user.role != Role.STUDENT
        return letter_response(letter, f'recommendation-letter-{internship_id}', generated)


class DocumentDownloadView(APIView):
    """An internship document, for its student or staff who can open the request."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={(200, '*/*'): OpenApiTypes.BINARY})
    def get(self, request, doc_id):
        doc = get_object_or_404(InternshipDocument.objects.select_related('internship'), pk=doc_id)
        if not can_open(request.user, doc.internship):
            raise NotFound()
        return private_file(doc.file, doc.content_type, doc.original_name)


class SupervisorListView(ListAPIView):
    """The active Faculty Supervisors of the DIC's department."""

    permission_classes = [has_role(Role.DIC)]
    serializer_class = SupervisorSerializer
    pagination_class = None

    def get_queryset(self):
        return User.objects.filter(role=Role.FACULTY_SUPERVISOR, is_active=True,
                                   department_id=self.request.user.department_id).order_by('full_name')


class FinalDeadlineViewSet(viewsets.ModelViewSet):
    """The Administrator sets the final internship deadline of each year."""

    permission_classes = [has_role(Role.ADMINISTRATOR)]
    serializer_class = FinalDeadlineSerializer
    queryset = FinalDeadline.objects.all()
    pagination_class = None

    def _audit(self, deadline, change):
        record(AuditAction.DEADLINE_CHANGED, request=self.request, target=deadline, change=change, year=deadline.year,
               due_on=str(deadline.due_on))

    def perform_create(self, serializer):
        self._audit(serializer.save(), 'created')

    def perform_update(self, serializer):
        self._audit(serializer.save(), 'updated')

    def perform_destroy(self, instance):
        self._audit(instance, 'deleted')
        instance.delete()


class CompanyViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.UpdateModelMixin,
                     viewsets.GenericViewSet):
    """The shared list of companies (?search= by name). Students and staff add companies; the Placement Office
    corrects them."""

    queryset = Company.objects.all()
    serializer_class = CompanySerializer
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_permissions(self):
        placement_only = self.action in ('partial_update', 'merge')
        roles = PLACEMENT_ROLES if placement_only else (Role.STUDENT, Role.DIC, *PLACEMENT_ROLES)
        return [has_role(*roles)()]

    def get_queryset(self):
        qs = self.queryset.annotate(internship_count=Count('internships'))
        if search := self.request.query_params.get('search', '').strip():
            return qs.filter(name__icontains=search)
        return qs

    def perform_create(self, serializer):
        company = serializer.save(added_by=self.request.user)
        record(AuditAction.COMPANY_CHANGED, request=self.request, target=company, change='created', name=company.name)

    def perform_update(self, serializer):
        company = serializer.save()
        record(AuditAction.COMPANY_CHANGED, request=self.request, target=company, change='updated',
               fields=sorted(serializer.validated_data))

    @action(detail=True, methods=['post'])
    def merge(self, request, pk=None):
        """Merge this duplicate into another company ({into}): its internships move there and it is removed."""
        duplicate = self.get_object()
        serializer = MergeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        into = serializer.validated_data['into']
        if into.pk == duplicate.pk:
            raise ValidationError({'into': 'Choose a different company to merge into.'})
        with transaction.atomic():
            moved = duplicate.internships.update(company=into)
            record(AuditAction.COMPANY_CHANGED, request=request, target=into, change='merged', merged=duplicate.name,
                   into=into.name, internships=moved)
            duplicate.delete()
        return Response(CompanySerializer(self.get_queryset().get(pk=into.pk)).data)
