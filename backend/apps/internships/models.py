"""Internship requests and the shared list of companies.

Fields are optional at the database level so a student can save a draft; they are required when the request is
submitted (see workflow.check_complete)."""
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower
from django.utils import timezone

from apps.accounts.models import Program
from apps.documents.models import IssuedLetter, ReviewedFile
from apps.documents.paths import internship_document_path, recommendation_letter_path
from apps.workflow.models import StatusChangeBase

from .choices import (CLOSED, FORM_C_CRITERIA, FORM_C_MARKS, GRADE_SCALE, MARKS, DocumentKind, Duration,
                      InternshipMode, InternshipStatus, ReviewStatus)


class Company(models.Model):
    """An organisation that takes interns. One shared list: students choose a company or add a new one, and the
    Placement Office corrects the details."""
    name = models.CharField(max_length=200)
    address = models.TextField()
    contact_person = models.CharField(max_length=150, blank=True, help_text='Addressee of the recommendation letter')
    contact_email = models.EmailField(blank=True)
    contact_phone = models.CharField(max_length=30)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='added_companies')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        verbose_name_plural = 'companies'
        constraints = [models.UniqueConstraint(Lower('name'), name='unique_company_name')]

    def __str__(self):
        return self.name


class FinalDeadline(models.Model):
    """The date the final internship documents are due, set by the Administrator for each year (10 September
    when none is set, as printed on Form E)."""
    year = models.PositiveSmallIntegerField(unique=True)
    due_on = models.DateField()

    class Meta:
        ordering = ['-year']

    def __str__(self):
        return f'{self.year}: {self.due_on}'


class Internship(models.Model):
    student = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='internships')
    status = models.CharField('stage', max_length=30, choices=InternshipStatus.choices,
                              default=InternshipStatus.DRAFT)
    program = models.ForeignKey(Program, null=True, blank=True, on_delete=models.PROTECT, related_name='internships')
    semester = models.PositiveSmallIntegerField(null=True, blank=True,
                                                validators=[MinValueValidator(1), MaxValueValidator(12)])
    company = models.ForeignKey(Company, null=True, blank=True, on_delete=models.PROTECT, related_name='internships')
    start_date = models.DateField(null=True, blank=True)
    duration_weeks = models.PositiveSmallIntegerField(choices=Duration.choices, null=True, blank=True)
    mode = models.CharField(max_length=10, choices=InternshipMode.choices, blank=True)
    # The Faculty Supervisor (a teacher of the student's department) assigned by the DIC
    supervisor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                   related_name='supervised_internships')
    # The site supervisor at the company (no account), named on Forms C, D and E
    site_supervisor_name = models.CharField(max_length=150, blank=True)
    site_supervisor_designation = models.CharField(max_length=150, blank=True)
    site_supervisor_email = models.EmailField(blank=True)
    site_supervisor_phone = models.CharField(max_length=30, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    # When the student or Faculty Supervisor was last reminded of overdue work (send_reminders)
    reminded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        # A student may have several internships over the degree, but only one open at a time
        constraints = [models.UniqueConstraint(fields=['student'], condition=~Q(status__in=CLOSED),
                                               name='one_open_internship_per_student')]

    def __str__(self):
        return self.reference

    @property
    def reference(self):
        """The Internship ID shown to everyone, e.g. INT-2026-0007."""
        return f'INT-{timezone.localtime(self.created_at):%Y}-{self.pk:04d}'

    @property
    def progress_weeks(self):
        """The weeks the three Form D progress reports are due: 2, 4 and the last week (6 or 8)."""
        return [2, 4, self.duration_weeks] if self.duration_weeks else []

    @property
    def end_date(self):
        if self.start_date and self.duration_weeks:
            return self.start_date + timedelta(weeks=self.duration_weeks)
        return None


class RecommendationLetter(IssuedLetter):
    """The Internship Recommendation Letter to the company, generated when the Placement Office approves."""
    internship = models.OneToOneField(Internship, on_delete=models.CASCADE, related_name='letter')
    pdf = models.FileField(upload_to=recommendation_letter_path, max_length=255)
    signed_marked_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                         related_name='marked_signed_recommendation_letters')
    signed_scan = models.FileField(upload_to=recommendation_letter_path, max_length=255, blank=True)

    @staticmethod
    def reference_for(internship):
        return f'ASIMS/IRL/{internship.reference}'


class InternshipDocument(ReviewedFile):
    """One of the internship documents; a new upload of the same kind replaces it. The Placement Office checks each
    one at the final verification."""
    internship = models.ForeignKey(Internship, on_delete=models.CASCADE, related_name='documents')
    kind = models.CharField(max_length=30, choices=DocumentKind.choices)
    file = models.FileField(upload_to=internship_document_path, max_length=255)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                                    related_name='uploaded_internship_documents')

    class Meta:
        ordering = ['uploaded_at']
        constraints = [models.UniqueConstraint(fields=['internship', 'kind'], name='one_document_per_kind')]

    def __str__(self):
        return f'{self.get_kind_display()} - {self.original_name}'


class SupervisedEntry(models.Model):
    """Something the student writes during the internship and the Faculty Supervisor reviews (Forms D and E).
    Changing it sends it back for review; once accepted it can no longer be changed."""
    review_status = models.CharField(max_length=20, choices=ReviewStatus.choices, default=ReviewStatus.PENDING)
    review_remarks = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                    related_name='+')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class ActivityLogEntry(SupervisedEntry):
    """Form E: the tasks the student performed in one week of the internship."""
    internship = models.ForeignKey(Internship, on_delete=models.CASCADE, related_name='activity_log')
    week = models.PositiveSmallIntegerField()
    tasks = models.TextField()

    class Meta:
        ordering = ['week']
        constraints = [models.UniqueConstraint(fields=['internship', 'week'], name='one_log_entry_per_week')]

    @property
    def title(self):
        return f'activity log for week {self.week}'


class ProgressReport(SupervisedEntry):
    """Form D: one of the three progress reports (number 1, 2 or 3, due at Internship.progress_weeks)."""
    internship = models.ForeignKey(Internship, on_delete=models.CASCADE, related_name='progress_reports')
    number = models.PositiveSmallIntegerField()
    tasks_performed = models.TextField()
    learning_experience = models.TextField()
    challenges = models.TextField()

    class Meta:
        ordering = ['number']
        constraints = [models.UniqueConstraint(fields=['internship', 'number'], name='one_progress_report_per_number')]

    @property
    def title(self):
        return f'progress report {self.number}'


class InternshipEvaluation(models.Model):
    """The Faculty Supervisor's evaluation: the site supervisor's Form C ratings and the marks, which give the total
    out of 100 and the letter grade."""
    internship = models.OneToOneField(Internship, on_delete=models.CASCADE, related_name='evaluation')
    form_c_ratings = models.JSONField(default=list, help_text='Nine ratings, 1 to 5, in the order of Form C')
    log_marks = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True,
                                    help_text='Forms D and E, out of 20')
    final_report_marks = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True,
                                             help_text='Out of 30')
    viva_marks = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True,
                                     help_text='Presentation or viva, out of 20')
    remarks = models.TextField(blank=True)
    evaluated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.internship.reference}: {self.total} ({self.grade})'

    @property
    def complete(self):
        return len(self.form_c_ratings) == len(FORM_C_CRITERIA) and all(
            getattr(self, field) is not None for field in MARKS)

    @property
    def form_c_total(self):
        return sum(self.form_c_ratings)

    @property
    def form_c_marks(self):
        """Form C out of 30: (ratings total / 45) x 30, to one decimal."""
        if len(self.form_c_ratings) != len(FORM_C_CRITERIA):
            return None
        return Decimal(self.form_c_total * FORM_C_MARKS) / (5 * len(FORM_C_CRITERIA))

    @property
    def total(self):
        if not self.complete:
            return None
        total = self.form_c_marks + sum(getattr(self, field) for field in MARKS)
        return total.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)

    @property
    def grade(self):
        total = self.total
        return None if total is None else next(letter for lowest, letter in GRADE_SCALE if total >= lowest)


class InternshipStatusChange(StatusChangeBase):
    """Every move along the internship chain."""
    internship = models.ForeignKey(Internship, on_delete=models.CASCADE, related_name='status_history')
    from_status = models.CharField(max_length=30, choices=InternshipStatus.choices)
    to_status = models.CharField(max_length=30, choices=InternshipStatus.choices)
    changed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                                   related_name='internship_status_changes')

    def __str__(self):
        return f'#{self.internship_id}: {self.from_status} -> {self.to_status}'
