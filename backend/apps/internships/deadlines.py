"""When the student's internship work is due, and what is overdue. Deadlines only remind: nothing is blocked.

- Form D progress report: by the end of its week (2, 4 and 6/8).
- Form E weekly log entry: 7 days after its week ends.
- Final report and completion certificate: by the final deadline the Administrator sets for the year of the
  internship (10 September by default, as printed on Form E)."""
from datetime import date, timedelta

from django.utils import timezone

from .choices import DocumentKind, ReviewStatus
from .models import FinalDeadline

DEFAULT_FINAL = (9, 10)  # 10 September
LOG_GRACE = timedelta(days=7)
REVIEW_WAIT = timedelta(days=7)  # a Faculty Supervisor is reminded of work waiting longer than this
FINAL_DOCUMENTS = (DocumentKind.FINAL_REPORT, DocumentKind.COMPLETION_CERTIFICATE)


def final_deadline(internship):
    year = internship.start_date.year
    deadline = FinalDeadline.objects.filter(year=year).first()
    return deadline.due_on if deadline else date(year, *DEFAULT_FINAL)


def week_end(internship, week):
    return internship.start_date + timedelta(days=7 * week - 1)


def schedule(internship, today=None):
    """Every dated item of the internship: {key, title, due_on, done, overdue}. `key` is how the screens find it:
    report-<number>, week-<number> or the document kind."""
    today = today or timezone.localdate()
    reports = {r.number for r in internship.progress_reports.all()}
    weeks = {e.week for e in internship.activity_log.all()}
    documents = {d.kind for d in internship.documents.all()}
    items = [(f'report-{n}', f'Progress report {n}', week_end(internship, week), n in reports)
             for n, week in enumerate(internship.progress_weeks, 1)]
    items += [(f'week-{w}', f'Activity log, week {w}', week_end(internship, w) + LOG_GRACE, w in weeks)
              for w in range(1, internship.duration_weeks + 1)]
    final = final_deadline(internship)
    items += [(kind.value, kind.label, final, kind in documents) for kind in FINAL_DOCUMENTS]
    return [{'key': key, 'title': title, 'due_on': due_on, 'done': done, 'overdue': not done and due_on < today}
            for key, title, due_on, done in items]


def overdue(internship, today=None):
    return [item for item in schedule(internship, today) if item['overdue']]


def waiting_reviews(internship, now=None):
    """Entries the Faculty Supervisor has left waiting for review longer than REVIEW_WAIT."""
    before = (now or timezone.now()) - REVIEW_WAIT
    entries = [*internship.progress_reports.all(), *internship.activity_log.all()]
    return [e for e in entries if e.review_status == ReviewStatus.PENDING and e.updated_at < before]
