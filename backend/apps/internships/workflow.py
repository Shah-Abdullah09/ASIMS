"""The internship chain:

Draft -> Submitted to DIC -> Pending Placement approval -> Approved, letter issued -> Supervisor assigned ->
Internship in progress -> Under Faculty Review -> Under DIC Verification -> Under Placement Verification -> Completed.

- The DIC forwards the request or returns it to the student (who corrects and submits it again); the Placement Office
  approves, returns or rejects it (a rejection ends it).
- The DIC assigns a Faculty Supervisor of the student's department; the student starts the internship after
  uploading the joining form, and submits the final work at the end.
- The Faculty Supervisor returns the final work or evaluates and grades it; the DIC verifies, or returns it to the
  supervisor or the student.
- The Placement Office checks every document and completes the internship, or asks for documents (Documents
  Incomplete) and the student sends them back.

The Administrator sees every stage but takes only the Placement Office actions."""
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import PLACEMENT_ROLES as PLACEMENT, Role
from apps.audit.log import record
from apps.audit.models import AuditAction
from apps.documents.choices import DocumentReview
from apps.workflow.chain import Chain
from apps.workflow.engine import Transition, Workflow, WorkflowError

from .alerts import request_moved, supervisor_assigned
from .choices import DocumentKind, ReviewStatus
from .choices import InternshipStatus as S
from .deadlines import FINAL_DOCUMENTS
from .letters import issue_recommendation_letter
from .models import Internship, InternshipStatusChange

REQUIRED = {'program': 'Choose your program.', 'semester': 'Enter your semester.',
            'company': 'Choose the company.', 'start_date': 'Enter the starting date.',
            'duration_weeks': 'Choose 6 or 8 weeks.', 'mode': 'Choose on-site, remote or hybrid.'}


def own_request(user, internship):
    return internship.student_id == user.pk


def own_department(user, internship):
    return user.department_id is not None and user.department_id == internship.student.department_id


def own_supervisor(user, internship):
    return internship.supervisor_id == user.pk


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
    Transition('submit_final', 'Submit final work', S.IN_PROGRESS, S.FACULTY_REVIEW, (Role.STUDENT,),
               scope=own_request),
    Transition('return_final', 'Return to student', S.FACULTY_REVIEW, S.IN_PROGRESS, (Role.FACULTY_SUPERVISOR,),
               remarks_required=True, scope=own_supervisor),
    Transition('submit_evaluation', 'Submit evaluation and grade', S.FACULTY_REVIEW, S.DIC_VERIFICATION,
               (Role.FACULTY_SUPERVISOR,), scope=own_supervisor),
    Transition('verify', 'Verify and forward to Placement Office', S.DIC_VERIFICATION, S.PLACEMENT_VERIFICATION,
               (Role.DIC,), scope=own_department),
    Transition('return_to_supervisor', 'Return to Faculty Supervisor', S.DIC_VERIFICATION, S.FACULTY_REVIEW,
               (Role.DIC,), remarks_required=True, scope=own_department),
    Transition('return_to_student', 'Return to student', S.DIC_VERIFICATION, S.IN_PROGRESS, (Role.DIC,),
               remarks_required=True, scope=own_department),
    Transition('complete', 'Mark internship completed', S.PLACEMENT_VERIFICATION, S.COMPLETED, PLACEMENT),
    Transition('return_documents', 'Return for documents', S.PLACEMENT_VERIFICATION, S.DOCUMENTS_INCOMPLETE, PLACEMENT,
               remarks_required=True),
    Transition('resubmit_documents', 'Send documents to the Placement Office', S.DOCUMENTS_INCOMPLETE,
               S.PLACEMENT_VERIFICATION, (Role.STUDENT,), scope=own_request),
]

# The student uploads documents and records the site supervisor once the Faculty Supervisor is assigned
DOCUMENT_STAGES = (S.SUPERVISOR_ASSIGNED, S.IN_PROGRESS, S.DOCUMENTS_INCOMPLETE)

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


def check_final_ready(internship):
    """The final work: the final report and completion certificate uploaded, every log week and progress report
    written."""
    problems = []
    documents = set(internship.documents.values_list('kind', flat=True))
    problems += [f'Upload the {kind.label.lower()}.' for kind in FINAL_DOCUMENTS if kind not in documents]
    weeks = set(internship.activity_log.values_list('week', flat=True))
    if missing := [w for w in range(1, internship.duration_weeks + 1) if w not in weeks]:
        problems.append(f'Write the activity log for week(s) {", ".join(map(str, missing))}.')
    if internship.progress_reports.count() < len(internship.progress_weeks):
        problems.append('Write all three progress reports.')
    if problems:
        raise ValidationError({'action': problems})


def check_evaluation(internship):
    """Grades are given only on accepted work, with the site supervisor's Form C and every mark entered."""
    problems = []
    evaluation = getattr(internship, 'evaluation', None)
    if evaluation is None or not evaluation.complete:
        problems.append('Enter the nine Form C ratings and all the marks.')
    if not internship.documents.filter(kind=DocumentKind.FORM_C).exists():
        problems.append('Upload the signed Form C.')
    waiting = [e.title for e in [*internship.progress_reports.all(), *internship.activity_log.all()]
               if e.review_status != ReviewStatus.ACCEPTED]
    if waiting:
        problems.append(f'Accept the {", ".join(waiting)} first.')
    if problems:
        raise ValidationError({'action': problems})


def check_documents_verified(internship):
    """Completed only when every document (Form C included) is there and verified by the Placement Office."""
    documents = {d.kind: d for d in internship.documents.all()}
    problems = [f'{kind.label}: not uploaded.' for kind in DocumentKind if kind not in documents]
    problems += [f'{d.get_kind_display()}: not verified yet.' for d in documents.values()
                 if d.review_status != DocumentReview.VERIFIED]
    if problems:
        raise ValidationError({'action': ['The internship cannot be completed yet.', *problems]})


def check_documents_returnable(internship):
    if not internship.documents.filter(review_status=DocumentReview.NEEDS_CLARIFICATION).exists():
        raise ValidationError({'action': 'Mark at least one document "Needs clarification" first, so the student '
                                         'knows what to fix.'})


def check_documents_fixed(internship):
    if unclear := [d.get_kind_display() for d in internship.documents.all()
                   if d.review_status == DocumentReview.NEEDS_CLARIFICATION]:
        raise ValidationError({'action': f'Replace these documents first: {", ".join(unclear)}.'})


CHECKS = {('submit', S.DRAFT): check_complete, ('resubmit', S.RETURNED): check_complete,
          ('assign_supervisor', S.APPROVED): check_supervisor, ('start', S.SUPERVISOR_ASSIGNED): check_joined,
          ('submit_final', S.IN_PROGRESS): check_final_ready, ('submit_evaluation', S.FACULTY_REVIEW): check_evaluation,
          ('complete', S.PLACEMENT_VERIFICATION): check_documents_verified,
          ('return_documents', S.PLACEMENT_VERIFICATION): check_documents_returnable,
          ('resubmit_documents', S.DOCUMENTS_INCOMPLETE): check_documents_fixed}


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
