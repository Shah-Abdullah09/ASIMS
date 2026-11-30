from django.db import models


class InternshipStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    DIC_REVIEW = 'dic_review', 'Submitted to DIC'
    RETURNED = 'returned', 'Returned to student'
    PLACEMENT_APPROVAL = 'placement_approval', 'Pending Placement approval'
    APPROVED = 'approved', 'Approved, letter issued'
    SUPERVISOR_ASSIGNED = 'supervisor_assigned', 'Supervisor assigned'
    IN_PROGRESS = 'in_progress', 'Internship in progress'
    REJECTED = 'rejected', 'Rejected'


class DocumentKind(models.TextChoices):
    """The documents the student uploads; all four are needed before the internship is completed."""
    JOINING_FORM = 'joining_form', 'Joining form'
    ACCEPTANCE_LETTER = 'acceptance_letter', 'Acceptance / confirmation letter'
    FINAL_REPORT = 'final_report', 'Final internship report'
    COMPLETION_CERTIFICATE = 'completion_certificate', 'Completion certificate'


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
