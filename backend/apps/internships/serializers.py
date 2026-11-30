from rest_framework import serializers

from apps.accounts.models import Role, User
from apps.documents.serializers import UploadSerializer, letter_info
from apps.workflow.serializers import StatusChangeSerializer

from .choices import (CLOSED, FORM_C_CRITERIA, FORM_C_MARKS, MARKS, STUDENT_DOCUMENTS, InternshipStatus,
                      ReviewStatus)
from .deadlines import schedule
from .models import (ActivityLogEntry, Company, FinalDeadline, Internship, InternshipDocument, InternshipEvaluation,
                     InternshipStatusChange, ProgressReport)
from .workflow import available_actions


class CompanySerializer(serializers.ModelSerializer):
    internship_count = serializers.SerializerMethodField()

    class Meta:
        model = Company
        fields = ['id', 'name', 'address', 'contact_person', 'contact_email', 'contact_phone', 'internship_count']

    def get_internship_count(self, obj) -> int | None:
        """How many internships use the company (in the company list only)."""
        return getattr(obj, 'internship_count', None)

    def validate_name(self, value):
        value = value.strip()
        same = Company.objects.filter(name__iexact=value)
        if self.instance:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError('This company is already in the list. Choose it instead of adding it '
                                              'again.')
        return value


class InternshipDocumentSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source='get_kind_display', read_only=True)
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = InternshipDocument
        fields = ['id', 'kind', 'kind_label', 'original_name', 'content_type', 'size', 'uploaded_at', 'download_url',
                  'review_status', 'review_note', 'reviewed_at']

    def get_download_url(self, obj) -> str:
        return f'/api/v1/internships/documents/{obj.pk}/'


class DocumentUploadSerializer(UploadSerializer):
    kind = serializers.ChoiceField(choices=[(kind.value, kind.label) for kind in STUDENT_DOCUMENTS])


class EvaluationSerializer(serializers.ModelSerializer):
    """The Faculty Supervisor's evaluation; the server works out the Form C marks, the total and the grade."""
    evaluated_by = serializers.CharField(source='evaluated_by.full_name', read_only=True)
    form_c_total = serializers.IntegerField(read_only=True)
    form_c_marks = serializers.DecimalField(max_digits=4, decimal_places=1, read_only=True, allow_null=True)
    total = serializers.DecimalField(max_digits=4, decimal_places=1, read_only=True, allow_null=True)
    grade = serializers.CharField(read_only=True, allow_null=True)
    complete = serializers.BooleanField(read_only=True)

    class Meta:
        model = InternshipEvaluation
        fields = ['form_c_ratings', 'log_marks', 'final_report_marks', 'viva_marks', 'remarks', 'evaluated_by',
                  'updated_at', 'form_c_total', 'form_c_marks', 'total', 'grade', 'complete']
        read_only_fields = ['updated_at']

    def validate_form_c_ratings(self, ratings):
        if ratings and (len(ratings) != len(FORM_C_CRITERIA)
                        or any(isinstance(r, bool) or not isinstance(r, int) or not 1 <= r <= 5 for r in ratings)):
            raise serializers.ValidationError(f'Give all {len(FORM_C_CRITERIA)} ratings, each from 1 to 5.')
        return ratings

    def validate(self, attrs):
        for field, most in MARKS.items():
            if attrs.get(field) is not None and not 0 <= attrs[field] <= most:
                raise serializers.ValidationError({field: f'Enter marks from 0 to {most}.'})
        return attrs


class SiteSupervisorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Internship
        fields = ['site_supervisor_name', 'site_supervisor_designation', 'site_supervisor_email',
                  'site_supervisor_phone']
        extra_kwargs = {'site_supervisor_name': {'required': True, 'allow_blank': False},
                        'site_supervisor_designation': {'required': True, 'allow_blank': False}}


REVIEW_FIELDS = ['review_status', 'review_status_label', 'review_remarks', 'reviewed_by', 'reviewed_at',
                 'submitted_at', 'updated_at']


class EntrySerializer(serializers.ModelSerializer):
    """The student's text of a log entry or progress report, and the Faculty Supervisor's review of it."""
    review_status_label = serializers.CharField(source='get_review_status_display', read_only=True)
    reviewed_by = serializers.CharField(source='reviewed_by.full_name', read_only=True, default=None)

    class Meta:
        read_only_fields = REVIEW_FIELDS


class ActivityLogEntrySerializer(EntrySerializer):
    class Meta(EntrySerializer.Meta):
        model = ActivityLogEntry
        fields = ['id', 'week', 'tasks', *REVIEW_FIELDS]

    def validate_week(self, week):
        weeks = self.context['internship'].duration_weeks
        if not 1 <= week <= weeks:
            raise serializers.ValidationError(f'Choose a week from 1 to {weeks}.')
        return week


class ProgressReportSerializer(EntrySerializer):
    class Meta(EntrySerializer.Meta):
        model = ProgressReport
        fields = ['id', 'number', 'tasks_performed', 'learning_experience', 'challenges', *REVIEW_FIELDS]

    def validate_number(self, number):
        if not 1 <= number <= 3:
            raise serializers.ValidationError('There are three progress reports: 1, 2 and 3.')
        return number


class ReviewSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[ReviewStatus.ACCEPTED, ReviewStatus.NEEDS_REVISION])
    remarks = serializers.CharField(required=False, allow_blank=True, max_length=2000, default='')


class MergeSerializer(serializers.Serializer):
    into = serializers.PrimaryKeyRelatedField(queryset=Company.objects.all())


class InternshipStatusChangeSerializer(StatusChangeSerializer):
    class Meta(StatusChangeSerializer.Meta):
        model = InternshipStatusChange


class InternshipSerializer(serializers.ModelSerializer):
    """A student's internship request: the fields they fill in, and where it stands."""
    reference = serializers.CharField(read_only=True)
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    program_name = serializers.CharField(source='program.name', read_only=True, default=None)
    company_detail = CompanySerializer(source='company', read_only=True)
    end_date = serializers.DateField(read_only=True)
    supervisor_name = serializers.CharField(source='supervisor.full_name', read_only=True, default=None)
    supervisor_email = serializers.CharField(source='supervisor.email', read_only=True, default=None)
    letter = serializers.SerializerMethodField()
    documents = InternshipDocumentSerializer(many=True, read_only=True)
    activity_log = ActivityLogEntrySerializer(many=True, read_only=True)
    progress_reports = ProgressReportSerializer(many=True, read_only=True)
    progress_weeks = serializers.ListField(child=serializers.IntegerField(), read_only=True)
    schedule = serializers.SerializerMethodField()
    evaluation = serializers.SerializerMethodField()
    summary_url = serializers.SerializerMethodField()
    forms = serializers.SerializerMethodField()
    status_history = InternshipStatusChangeSerializer(many=True, read_only=True)

    class Meta:
        model = Internship
        fields = ['id', 'reference', 'status', 'status_label', 'program', 'program_name', 'semester', 'company',
                  'company_detail', 'start_date', 'duration_weeks', 'end_date', 'mode', 'supervisor_name',
                  'supervisor_email', 'site_supervisor_name', 'site_supervisor_designation', 'site_supervisor_email',
                  'site_supervisor_phone', 'letter', 'documents', 'activity_log', 'progress_reports', 'progress_weeks',
                  'schedule', 'evaluation', 'summary_url', 'forms', 'submitted_at', 'status_history']
        read_only_fields = ['status', 'submitted_at', 'site_supervisor_name', 'site_supervisor_designation',
                            'site_supervisor_email', 'site_supervisor_phone']

    staff_view = False

    def get_evaluation(self, obj) -> dict | None:
        """Staff see the evaluation as it is entered; the student sees the grade once the internship is completed."""
        evaluation = getattr(obj, 'evaluation', None)
        if evaluation is None or not (self.staff_view or obj.status == InternshipStatus.COMPLETED):
            return None
        return EvaluationSerializer(evaluation).data

    def get_forms(self, obj) -> list[dict]:
        """Forms D and E filled in with what the student has written, to print and sign."""
        base = f'/api/v1/internships/forms/{obj.pk}'
        forms = [{'title': f'Form D, progress report {r.number}', 'url': f'{base}/form-d-{r.number}/'}
                 for r in obj.progress_reports.all()]
        if obj.activity_log.all():
            forms.append({'title': 'Form E, activity log', 'url': f'{base}/form-e/'})
        return forms

    def get_summary_url(self, obj) -> str | None:
        """The completion summary PDF, once the internship is completed."""
        return f'/api/v1/internships/summary/{obj.pk}/' if obj.status == InternshipStatus.COMPLETED else None

    def get_schedule(self, obj) -> list[dict]:
        """Due dates of the log, the progress reports and the final documents, once the internship has started."""
        return schedule(obj) if obj.status == InternshipStatus.IN_PROGRESS else []

    def get_letter(self, obj) -> dict | None:
        """The recommendation letter, or None before the Placement Office approves."""
        letter = getattr(obj, 'letter', None)
        return letter_info(letter, f'/api/v1/internships/letters/{obj.pk}/', self.staff_view) if letter else None

    def validate_program(self, program):
        student = self.context['request'].user
        if program is not None and (program.department_id != student.department_id or not program.is_active):
            raise serializers.ValidationError('Choose an active program of your department.')
        return program

    def validate(self, attrs):
        student = self.context['request'].user
        if self.instance is None and student.internships.exclude(status__in=CLOSED).exists():
            raise serializers.ValidationError('You already have an internship request. Only one can be open at a '
                                              'time.')
        return attrs

    def create(self, validated):
        student = self.context['request'].user
        validated.setdefault('program', student.program)  # prefilled from the student's profile
        return Internship.objects.create(student=student, **validated)


class FinalDeadlineSerializer(serializers.ModelSerializer):
    class Meta:
        model = FinalDeadline
        fields = ['id', 'year', 'due_on']

    def validate(self, attrs):
        year = attrs.get('year', getattr(self.instance, 'year', None))
        due_on = attrs.get('due_on', getattr(self.instance, 'due_on', None))
        if year and due_on and due_on.year not in (year, year + 1):
            raise serializers.ValidationError({'due_on': f'Choose a date in {year} or early {year + 1}.'})
        return attrs


class SubmitSerializer(serializers.Serializer):
    remarks = serializers.CharField(required=False, allow_blank=True, max_length=2000, default='')


class StaffInternshipListSerializer(serializers.ModelSerializer):
    """One row of a staff queue."""
    reference = serializers.CharField(read_only=True)
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    registration_id = serializers.CharField(source='student.registration_id', read_only=True, default=None)
    department_name = serializers.CharField(source='student.department.name', read_only=True, default=None)
    company_name = serializers.CharField(source='company.name', read_only=True, default=None)
    to_review = serializers.IntegerField(read_only=True, help_text='Log entries and progress reports waiting for '
                                                                   'the Faculty Supervisor')

    class Meta:
        model = Internship
        fields = ['id', 'reference', 'status', 'status_label', 'student_name', 'registration_id', 'department_name',
                  'company_name', 'start_date', 'submitted_at', 'to_review']
        read_only_fields = fields


class StaffInternshipSerializer(InternshipSerializer):
    """A request as staff see it: the student's details and the actions open to the viewer."""
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    student_email = serializers.CharField(source='student.email', read_only=True)
    registration_id = serializers.CharField(source='student.registration_id', read_only=True, default=None)
    department_name = serializers.CharField(source='student.department.name', read_only=True, default=None)
    available_actions = serializers.SerializerMethodField()
    evaluation_form = serializers.SerializerMethodField()
    staff_view = True

    class Meta(InternshipSerializer.Meta):
        fields = [*InternshipSerializer.Meta.fields, 'supervisor', 'student_name', 'student_email', 'registration_id',
                  'department_name', 'available_actions', 'evaluation_form']
        read_only_fields = fields

    def get_evaluation_form(self, obj) -> dict:
        """What the evaluation asks for: the Form C statements and the marks out of each maximum."""
        return {'form_c_criteria': FORM_C_CRITERIA, 'marks': MARKS, 'form_c_marks': FORM_C_MARKS}

    def get_available_actions(self, obj) -> list[dict]:
        return available_actions(self.context['request'].user, obj)


class SupervisorSerializer(serializers.ModelSerializer):
    """A Faculty Supervisor the DIC can choose."""

    class Meta:
        model = User
        fields = ['id', 'full_name', 'email']


class AssignSupervisorSerializer(serializers.Serializer):
    supervisor = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(role=Role.FACULTY_SUPERVISOR, is_active=True))
