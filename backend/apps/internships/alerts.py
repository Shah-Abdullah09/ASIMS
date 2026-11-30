"""Who hears about an internship request when it moves: the student (in the app at every stage, and by email at
the decisions), the staff whose queue it has just entered, and the Faculty Supervisor once assigned."""
from apps.accounts.models import Role
from apps.notifications.service import notify, staff_with_role

from .choices import InternshipStatus as S
from .choices import ReviewStatus

# The role that has work to do when a request reaches each stage (the DIC only of the student's department)
QUEUE_ROLE = {S.DIC_REVIEW: Role.DIC, S.PLACEMENT_APPROVAL: Role.PLACEMENT_OFFICER, S.APPROVED: Role.DIC,
              S.DIC_VERIFICATION: Role.DIC, S.PLACEMENT_VERIFICATION: Role.PLACEMENT_OFFICER}

# How each stage reads in the student's notification: "Your internship request INT-2026-0007 ..."
STUDENT_PHRASE = {
    S.DIC_REVIEW: 'is with your DIC',
    S.RETURNED: 'was returned to you for corrections',
    S.PLACEMENT_APPROVAL: 'is with the Placement Office for approval',
    S.APPROVED: 'was approved: your recommendation letter is ready',
    S.SUPERVISOR_ASSIGNED: 'has a Faculty Supervisor',
    S.IN_PROGRESS: 'has started: your internship is in progress',
    S.FACULTY_REVIEW: 'was submitted to your Faculty Supervisor for evaluation',
    S.DIC_VERIFICATION: 'was evaluated and is with your DIC for verification',
    S.PLACEMENT_VERIFICATION: 'is with the Placement Office for final verification',
    S.DOCUMENTS_INCOMPLETE: 'needs some documents corrected',
    S.COMPLETED: 'is completed: your grade and completion summary are ready',
    S.REJECTED: 'was not approved',
}
# Returns phrased by who returned the work (the stage alone would read "has started")
ACTION_PHRASE = {'return_final': 'was returned to you by your Faculty Supervisor',
                 'return_to_student': 'was returned to you by your DIC'}
# Stages and actions the student is also emailed about
STUDENT_EMAIL = {S.RETURNED, S.REJECTED, S.APPROVED, S.SUPERVISOR_ASSIGNED, S.DOCUMENTS_INCOMPLETE, S.COMPLETED,
                 *ACTION_PHRASE}


def student_link(internship):
    return f'/internships/{internship.pk}'


def request_moved(internship, change, actor):
    student = internship.student
    label = change.get_to_status_display()
    phrase = ACTION_PHRASE.get(change.action) or STUDENT_PHRASE.get(change.to_status, f'is now at {label}')
    body = change.remarks if change.action not in ('submit', 'resubmit') else ''
    notify([student], f'Your internship request {internship.reference} {phrase}', body, student_link(internship),
           email=bool({change.to_status, change.action} & STUDENT_EMAIL))
    if change.action == 'start':
        internship_started(internship)
    if change.to_status == S.FACULTY_REVIEW:
        notify([internship.supervisor], f'{student.full_name} is waiting for your evaluation',
               f'{internship.reference}: {"returned by the DIC. " if change.action == "return_to_supervisor" else ""}'
               f'{change.remarks}'.strip(), f'/internships/review/{internship.pk}')
    role = QUEUE_ROLE.get(change.to_status)
    if role is None:
        return
    department = student.department_id if role == Role.DIC else None
    staff = staff_with_role(role, department).exclude(pk=actor.pk)
    where = student.department.name if student.department else 'no department'
    notify(staff, f'Internship request {internship.reference} is waiting for you ({label})',
           f'{student.full_name} ({where}) at {internship.company.name} has reached {label} and is in your ASIMS '
           'queue.', f'/internships/review/{internship.pk}')


def internship_started(internship):
    """The Faculty Supervisor and the DIC of the department hear that the student has joined the company."""
    student = internship.student
    people = [internship.supervisor, *staff_with_role(Role.DIC, student.department_id)]
    notify(people, f'{student.full_name} has started the internship',
           f'{student.full_name} ({internship.reference}) joined {internship.company.name} for '
           f'{internship.duration_weeks} weeks from {internship.start_date:%d %B %Y}. Site supervisor: '
           f'{internship.site_supervisor_name}, {internship.site_supervisor_designation}.')


def supervisor_assigned(internship, supervisor, replaced):
    """Tell the Faculty Supervisor; when the DIC changes the supervisor later, tell the student too (the first
    assignment reaches the student through request_moved)."""
    student = internship.student
    notify([supervisor], f'You are the Faculty Supervisor of {student.full_name}',
           f'{student.full_name} ({internship.reference}) will intern at {internship.company.name} for '
           f'{internship.duration_weeks} weeks from {internship.start_date:%d %B %Y}. The student will contact you.')
    if replaced:
        notify([student], 'Your Faculty Supervisor has changed',
               f'Your Faculty Supervisor is now {supervisor.full_name} ({supervisor.email}).', student_link(internship))


def work_saved(internship, entry, revised):
    """The Faculty Supervisor hears (in the app only: a log is written every week) that there is work to review."""
    if internship.supervisor is None:
        return
    student = internship.student
    notify([internship.supervisor], f'{student.full_name} {"revised" if revised else "submitted"} the {entry.title}',
           f'{internship.reference}: waiting for your review.', f'/internships/review/{internship.pk}', email=False)


def work_reviewed(internship, entry):
    """The student hears the review; a request for revision is also emailed."""
    accepted = entry.review_status == ReviewStatus.ACCEPTED
    notify([internship.student], f'Your {entry.title} was {"accepted" if accepted else "returned for revision"}',
           entry.review_remarks, student_link(internship), email=not accepted)


def overdue_reminder(internship, items):
    """The student is reminded of overdue work (in the app and by email)."""
    lines = '\n'.join(f'- {item["title"]} (due {item["due_on"]:%d %B %Y})' for item in items)
    notify([internship.student], f'Reminder: {len(items)} internship item(s) overdue',
           f'These are past their due date:\n{lines}', student_link(internship))


def review_reminder(internship, entries):
    """The Faculty Supervisor is reminded of work waiting for review for more than a week."""
    notify([internship.supervisor], f'Reminder: {len(entries)} item(s) of {internship.student.full_name} '
           'waiting for your review', f'{internship.reference}: ' + ', '.join(e.title for e in entries) + '.',
           f'/internships/review/{internship.pk}')


def signed_letter_ready(internship):
    notify([internship.student], 'Your signed recommendation letter is ready',
           'The Placement Office has signed your recommendation letter. Collect it from the Placement Office; the '
           'scan, if uploaded, can be downloaded from your internship page.', student_link(internship))
