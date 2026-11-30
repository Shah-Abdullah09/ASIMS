"""The internship request chain:

Draft -> Submitted to DIC -> Pending Placement approval -> Approved, letter issued -> Supervisor assigned ->
Internship in progress. The DIC forwards the request or returns it to the student; the Placement Office approves,
returns or rejects it; the DIC then assigns a Faculty Supervisor of the student's department; the student starts the
internship after uploading the joining form. A returned request is corrected and submitted to
the DIC again. A rejection ends it.

The Administrator sees every stage but takes only the Placement Office actions."""
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import PLACEMENT_ROLES as PLACEMENT, Role
from apps.audit.log import record
from apps.audit.models import AuditAction
from apps.workflow.chain import Chain
from apps.workflow.engine import Transition, Workflow, WorkflowError

from .alerts import request_moved, supervisor_assigned
from .choices import DocumentKind
from .choices import InternshipStatus as S
from .letters import issue_recommendation_letter
from .models import Internship, InternshipStatusChange

REQUIRED = {'program': 'Choose your program.', 'semester': 'Enter your semester.',
            'company': 'Choose the company.', 'start_date': 'Enter the starting date.',
            'duration_weeks': 'Choose 6 or 8 weeks.', 'mode': 'Choose on-site, remote or hybrid.'}


def own_request(user, internship):
    return internship.student_id == user.pk


def own_department(user, internship):
    return user.department_id is not None and user.department_id == internship.student.department_id


TRANSITIONS = [
    Transition('submit', 'Submit to DIC', S.DRAFT, S.DIC_REVIEW, (Role.STUDENT,), scope=own_request),
    Transition('resubmit', 'Submit to DIC again', S.RETURNED, S.DIC_REVIEW, (Role.STUDENT,), scope=own_request),
    Transition('forward', 'Forward to Placement Office', S.DIC_REVIEW, S.PLACEMENT_APPROVAL, (Role.DIC,),
               scope=own_department),
    Transition('return', 'Return to student', S.DIC_REVIEW, S.RETURNED, (Role.DIC,), remarks_required=True,
               scope=own_department),
    Transition('approve', 'Approve', S.PLACEMENT_APPROVAL, S.APPROVED, PLACEMENT),
    Transition('return', 'Return to student', S.PLACEMENT_APPROVAL, S.RETURNED, PLACEMENT, remarks_required=True),
    Transition('reject', 'Reject', S.PLACEMENT_APPROVAL, S.REJECTED, PLACEMENT, remarks_required=True),
    Transition('assign_supervisor', 'Assign supervisor', S.APPROVED, S.SUPERVISOR_ASSIGNED, (Role.DIC,),
               scope=own_department),
    Transition('start', 'Start internship', S.SUPERVISOR_ASSIGNED, S.IN_PROGRESS, (Role.STUDENT,), scope=own_request),
]

# The student uploads documents and records the site supervisor once the Faculty Supervisor is assigned
DOCUMENT_STAGES = (S.SUPERVISOR_ASSIGNED, S.IN_PROGRESS)

CHAIN = Workflow(TRANSITIONS, S.choices)


def check_complete(internship):
    """Every field of the request must be filled in before it goes to the DIC."""
    missing = {field: message for field, message in REQUIRED.items() if getattr(internship, field) in (None, '')}
    if missing:
        raise ValidationError(missing)


def check_supervisor(internship):
    if internship.supervisor_id is None:
        raise ValidationError({'supervisor': 'Choose the Faculty Supervisor first.'})


def check_joined(internship):
    """The internship starts once the joining form is uploaded and the site supervisor is recorded."""
    problems = {}
    if not internship.documents.filter(kind=DocumentKind.JOINING_FORM).exists():
        problems['joining_form'] = 'Upload the joining form first.'
    if not (internship.site_supervisor_name and internship.site_supervisor_designation
            and (internship.site_supervisor_email or internship.site_supervisor_phone)):
        problems['site_supervisor'] = 'Enter the site supervisor: name, designation and an email or phone number.'
    if problems:
        raise ValidationError(problems)


CHECKS = {('submit', S.DRAFT): check_complete, ('resubmit', S.RETURNED): check_complete,
          ('assign_supervisor', S.APPROVED): check_supervisor, ('start', S.SUPERVISOR_ASSIGNED): check_joined}


def update_internship(internship, transition, user, remarks, values):
    if transition.action == 'submit':
        internship.submitted_at = timezone.now()
        return ['submitted_at']
    return []


def after_approval(internship, user):
    """The recommendation letter is generated as soon as the Placement Office approves."""
    letter = issue_recommendation_letter(internship)
    record(AuditAction.RECOMMENDATION_LETTER_GENERATED, actor=user, target=letter, internship=internship.pk,
           reference=letter.reference)


AFTER = {('approve', S.PLACEMENT_APPROVAL): after_approval}

RUNNER = Chain(CHAIN, Internship, InternshipStatusChange, 'internship',
               related=('student__department', 'company', 'program'), checks=CHECKS, update=update_internship,
               after=AFTER, on_moved=request_moved)


def available_actions(user, internship):
    return [t.info() for t in CHAIN.available(user, internship, internship.status)]


# The supervisor is chosen once the letter is issued, and can be changed later
SUPERVISOR_STAGES = (S.APPROVED, S.SUPERVISOR_ASSIGNED)


def assign_supervisor(internship_id, supervisor, user, request=None):
    """The DIC assigns the Faculty Supervisor, or changes them later. The first assignment moves the request to
    "Supervisor assigned"; every assignment is audited."""
    with transaction.atomic():
        internship = (Internship.objects.select_for_update(of=('self',)).select_related('student')
                      .get(pk=internship_id))
        if user.role != Role.DIC or not own_department(user, internship):
            raise WorkflowError("Only the DIC of the student's department can assign the supervisor.", 'forbidden')
        if internship.status not in SUPERVISOR_STAGES:
            raise WorkflowError(f'This request is at "{internship.get_status_display()}", so a supervisor cannot be '
                                'assigned yet.', 'stage_conflict')
        if supervisor.department_id != internship.student.department_id:
            raise ValidationError({'supervisor': "Choose a Faculty Supervisor of the student's department."})
        previous = internship.supervisor_id
        internship.supervisor = supervisor
        internship.save(update_fields=['supervisor', 'updated_at'])
        record(AuditAction.SUPERVISOR_ASSIGNED, request=request, actor=user, target=internship,
               supervisor=supervisor.pk, previous=previous)
        supervisor_assigned(internship, supervisor, replaced=previous is not None)
        if internship.status == S.APPROVED:
            RUNNER.perform(internship.pk, 'assign_supervisor', user, request=request,
                           remarks=f'Faculty Supervisor: {supervisor.full_name}')
