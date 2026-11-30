"""Remind students of overdue internship work and Faculty Supervisors of work waiting for their review.

Run once a day (Windows Task Scheduler or cron): python manage.py send_reminders
Each internship is reminded at most once a week, so a daily run does not repeat the same reminder."""
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.internships.alerts import overdue_reminder, review_reminder
from apps.internships.choices import InternshipStatus
from apps.internships.deadlines import REVIEW_WAIT, overdue, waiting_reviews
from apps.internships.models import Internship


class Command(BaseCommand):
    help = 'Remind students of overdue internship work and supervisors of work waiting for review.'

    def handle(self, **options):
        now = timezone.now()
        due = (Internship.objects.filter(status=InternshipStatus.IN_PROGRESS)
               .select_related('student', 'supervisor').prefetch_related('progress_reports', 'activity_log',
                                                                          'documents'))
        students = supervisors = 0
        for internship in due:
            if internship.reminded_at and now - internship.reminded_at < REVIEW_WAIT:
                continue
            late, waiting = overdue(internship), waiting_reviews(internship, now)
            if not (late or waiting):
                continue
            with transaction.atomic():
                if late:
                    overdue_reminder(internship, late)
                    students += 1
                if waiting and internship.supervisor:
                    review_reminder(internship, waiting)
                    supervisors += 1
                internship.reminded_at = now
                internship.save(update_fields=['reminded_at'])
        self.stdout.write(f'Reminded {students} student(s) and {supervisors} supervisor(s).')
