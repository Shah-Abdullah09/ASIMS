from django.db import models


class InternshipStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    DIC_REVIEW = 'dic_review', 'Submitted to DIC'
    RETURNED = 'returned', 'Returned to student'
    PLACEMENT_APPROVAL = 'placement_approval', 'Pending Placement approval'
    APPROVED = 'approved', 'Approved, letter issued'
    SUPERVISOR_ASSIGNED = 'supervisor_assigned', 'Supervisor assigned'
    IN_PROGRESS = 'in_progress', 'Internship in progress'
    FACULTY_REVIEW = 'faculty_review', 'Under Faculty Review'
    DIC_VERIFICATION = 'dic_verification', 'Under DIC Verification'
    PLACEMENT_VERIFICATION = 'placement_verification', 'Under Placement Verification'
    DOCUMENTS_INCOMPLETE = 'documents_incomplete', 'Documents Incomplete'
    COMPLETED = 'completed', 'Completed'
    REJECTED = 'rejected', 'Rejected'


# A request that is no longer open: the student may start a new one
CLOSED = (InternshipStatus.REJECTED, InternshipStatus.COMPLETED)


class DocumentKind(models.TextChoices):
    """The internship documents, all needed before the internship is completed. The student uploads the first
    four; the Faculty Supervisor uploads Form C, which the site supervisor sends to them."""
    JOINING_FORM = 'joining_form', 'Joining form'
    ACCEPTANCE_LETTER = 'acceptance_letter', 'Acceptance / confirmation letter'
    FINAL_REPORT = 'final_report', 'Final internship report'
    COMPLETION_CERTIFICATE = 'completion_certificate', 'Completion certificate'
    FORM_C = 'form_c', 'Form C (site supervisor evaluation)'


STUDENT_DOCUMENTS = [kind for kind in DocumentKind if kind != DocumentKind.FORM_C]

# Form C: the site supervisor rates each statement 1 (does not meet expectations) to 5 (far above expectations)
FORM_C_CRITERIA = [
    'Arrives to work on time / available online as per schedule',
    'Demonstrates respect for organizational staff, policies and norms',
    'Shows requisite understanding and ability to learn about organizational work',
    'Exhibits necessary skills required at the workplace',
    'Conducts self professionally in all work-related scenarios',
    'Takes initiative and seeks opportunities to make contributions',
    'Completes tasks and reports to supervisor on time',
    'Demonstrates the ability to work with others in a team',
    'Proves to be reliable and dependable',
]

# Marks out of 100 (decision 9): Forms D and E 20, final report 30, presentation or viva 20, Form C 30
MARKS = {'log_marks': 20, 'final_report_marks': 30, 'viva_marks': 20}
FORM_C_MARKS = 30

# Letter grade from the total (lowest total for each grade). To be confirmed against the university's scale.
GRADE_SCALE = [(85, 'A'), (80, 'A-'), (75, 'B+'), (71, 'B'), (68, 'B-'), (64, 'C+'), (61, 'C'), (58, 'C-'),
               (54, 'D+'), (50, 'D'), (0, 'F')]


class ReviewStatus(models.TextChoices):
    """The Faculty Supervisor's review of a weekly log entry or a progress report."""
    PENDING = 'pending', 'Waiting for review'
    ACCEPTED = 'accepted', 'Accepted'
    NEEDS_REVISION = 'needs_revision', 'Needs revision'


class InternshipMode(models.TextChoices):
    ON_SITE = 'on_site', 'On-site'
    REMOTE = 'remote', 'Remote'
    HYBRID = 'hybrid', 'Hybrid'


class Duration(models.IntegerChoices):
    """Internship policy (Form C): a summer internship of 6 or 8 weeks."""
    SIX = 6, '6 weeks'
    EIGHT = 8, '8 weeks'
