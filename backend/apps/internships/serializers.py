from rest_framework import serializers

from apps.accounts.models import Role, User
from apps.documents.serializers import UploadSerializer, letter_info
from apps.workflow.serializers import StatusChangeSerializer

from .choices import DocumentKind, InternshipStatus
from .models import Company, Internship, InternshipDocument, InternshipStatusChange
from .workflow import available_actions


class CompanySerializer(serializers.ModelSerializer):
    class Meta:
        model = Company
        fields = ['id', 'name', 'address', 'contact_person', 'contact_email', 'contact_phone']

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
        fields = ['id', 'kind', 'kind_label', 'original_name', 'content_type', 'size', 'uploaded_at', 'download_url']

    def get_download_url(self, obj) -> str:
        return f'/api/v1/internships/documents/{obj.pk}/'


class DocumentUploadSerializer(UploadSerializer):
    kind = serializers.ChoiceField(choices=DocumentKind.choices)


class SiteSupervisorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Internship
        fields = ['site_supervisor_name', 'site_supervisor_designation', 'site_supervisor_email',
                  'site_supervisor_phone']
        extra_kwargs = {'site_supervisor_name': {'required': True, 'allow_blank': False},
                        'site_supervisor_designation': {'required': True, 'allow_blank': False}}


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
    status_history = InternshipStatusChangeSerializer(many=True, read_only=True)

    class Meta:
        model = Internship
        fields = ['id', 'reference', 'status', 'status_label', 'program', 'program_name', 'semester', 'company',
                  'company_detail', 'start_date', 'duration_weeks', 'end_date', 'mode', 'supervisor_name',
                  'supervisor_email', 'site_supervisor_name', 'site_supervisor_designation', 'site_supervisor_email',
                  'site_supervisor_phone', 'letter', 'documents', 'submitted_at', 'status_history']
        read_only_fields = ['status', 'submitted_at', 'site_supervisor_name', 'site_supervisor_designation',
                            'site_supervisor_email', 'site_supervisor_phone']

    staff_view = False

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
        if self.instance is None and student.internships.exclude(status=InternshipStatus.REJECTED).exists():
            raise serializers.ValidationError('You already have an internship request. Only one can be open at a '
                                              'time.')
        return attrs

    def create(self, validated):
        student = self.context['request'].user
        validated.setdefault('program', student.program)  # prefilled from the student's profile
        return Internship.objects.create(student=student, **validated)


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

    class Meta:
        model = Internship
        fields = ['id', 'reference', 'status', 'status_label', 'student_name', 'registration_id', 'department_name',
                  'company_name', 'start_date', 'submitted_at']
        read_only_fields = fields


class StaffInternshipSerializer(InternshipSerializer):
    """A request as staff see it: the student's details and the actions open to the viewer."""
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    student_email = serializers.CharField(source='student.email', read_only=True)
    registration_id = serializers.CharField(source='student.registration_id', read_only=True, default=None)
    department_name = serializers.CharField(source='student.department.name', read_only=True, default=None)
    available_actions = serializers.SerializerMethodField()
    staff_view = True

    class Meta(InternshipSerializer.Meta):
        fields = [*InternshipSerializer.Meta.fields, 'supervisor', 'student_name', 'student_email', 'registration_id',
                  'department_name', 'available_actions']
        read_only_fields = fields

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
