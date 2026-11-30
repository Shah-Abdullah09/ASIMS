"""The official Forms D and E, filled in with what the student wrote online, as PDFs to print and sign (there are no
e-signatures). The wording follows the university's forms."""
from datetime import timedelta

from django.utils import timezone
from reportlab.lib.units import mm

from apps.documents.pdf import Letter

from .choices import FORM_C_CRITERIA
from .deadlines import week_end
from .models import ProgressReport

REPORT_WEEKS = {1: '2nd week', 2: '4th week', 3: '6th/8th week'}


def _header(internship, title):
    student = internship.student
    letter = Letter(f'{title} {internship.reference}')
    letter.letterhead(internship.reference, timezone.localdate())
    letter.space(12 * mm)
    letter.title(title)
    letter.space(10 * mm)
    return letter, [('Student intern', student.full_name),
                    ('Student ID and dept.', f'{student.registration_id or "-"}, '
                                             f'{student.department.name if student.department else "-"}'),
                    ('Host institution', internship.company.name),
                    ('Site supervisor', f'{internship.site_supervisor_name}, {internship.site_supervisor_designation}'),
                    ('Faculty supervisor', internship.supervisor.full_name)]


def _review(letter, entry):
    if entry.reviewed_by:
        letter.paragraph(f'{entry.get_review_status_display()} by {entry.reviewed_by.full_name} on '
                         f'{timezone.localtime(entry.reviewed_at):%d %B %Y}.', size=9, leading=12)


def render_form_d(internship, report: ProgressReport):
    """Form D, one of the three progress reports."""
    weeks = internship.progress_weeks
    first_week = weeks[report.number - 2] + 1 if report.number > 1 else 1
    period_start = internship.start_date + timedelta(weeks=first_week - 1)
    period_end = week_end(internship, weeks[report.number - 1])
    letter, rows = _header(internship, 'FORM D - STUDENT INTERNSHIP - PROGRESS FORM')
    letter.details([*rows, ('Reporting period', f'{period_start:%d %B %Y} to {period_end:%d %B %Y}'),
                    ('Progress report', f'Number {report.number} ({REPORT_WEEKS[report.number]})')])
    for heading, text in [('a) Tasks assigned and performed', report.tasks_performed),
                          ('b) Learning experience', report.learning_experience),
                          ('c) Limitations and challenges', report.challenges)]:
        letter.space(6 * mm)
        letter.heading(heading)
        letter.space(6 * mm)
        letter.paragraph(text)
    letter.space(4)
    _review(letter, report)
    letter.space(6 * mm)
    letter.signature_lines(['Student intern signature'])
    return letter.finish('Return the signed form to your Faculty Supervisor.')


def render_form_e(internship):
    """Form E, the activity log of every week."""
    log = {entry.week: entry for entry in internship.activity_log.select_related('reviewed_by')}
    letter, rows = _header(internship, 'FORM E - STUDENT INTERNSHIP - ACTIVITY LOG')
    letter.details([*rows, ('Completion date', f'{internship.end_date:%d %B %Y}')])
    for week in range(1, internship.duration_weeks + 1):
        letter.space(6 * mm)
        letter.heading(f'Week {week}')
        letter.space(6 * mm)
        entry = log.get(week)
        letter.paragraph(entry.tasks if entry else 'Not written.')
        if entry:
            _review(letter, entry)
    letter.space(6 * mm)
    letter.signature_lines(['Student intern signature', 'Site supervisor signature', 'Faculty supervisor signature'])
    return letter.finish('Submit the signed form to your Faculty Supervisor.')


# ---------- blank forms, to fill in by hand ----------

LINE = '_' * 78


def _blank(title, rows):
    letter = Letter(f'{title} (blank)')
    letter.letterhead('Blank form', timezone.localdate())
    letter.space(12 * mm)
    letter.title(title)
    letter.space(10 * mm)
    letter.details([(label, '_' * 40) for label in rows])
    return letter


def _lines(letter, heading, count):
    letter.space(6 * mm)
    letter.heading(heading)
    letter.space(8 * mm)
    for _ in range(count):
        letter.paragraph(LINE, leading=20)


def blank_form_c():
    letter = _blank('FORM C - SITE SUPERVISOR - INTERNSHIP EVALUATION FORM',
                    ['Date', 'Site supervisor', 'Designation', 'Host institution', 'Student intern name',
                     'Student program', 'Semester', 'Starting date', 'Ending date', 'Duration (6 / 8 weeks)'])
    letter.space(4 * mm)
    letter.paragraph('The site supervisor completes the form and returns the signed copy to the Faculty Supervisor '
                     'through the official email placement@aumc.edu.pk or by post in a sealed and stamped envelope.')
    letter.space(4 * mm)
    letter.paragraph('Key: 1 = does not meet expectations, 2 = inconsistently meets expectations, 3 = consistently '
                     'meets expectations, 4 = above expectations, 5 = far above expectations. Circle one number.',
                     size=10, leading=13)
    letter.space(4 * mm)
    letter.numbered(f'{criterion}:   1   2   3   4   5' for criterion in FORM_C_CRITERIA)
    letter.signature_lines(['Supervisor signature', 'Official stamp', 'Date', 'Contact number', 'Official email'])
    return letter.finish('Return to the Faculty Supervisor.')


def blank_form_d():
    letter = _blank('FORM D - STUDENT INTERNSHIP - PROGRESS FORM',
                    ['Date', 'Student intern', 'Student ID and dept.', 'Host institution', 'Site supervisor',
                     'Faculty supervisor', 'Reporting period', 'Report (2nd / 4th / 6th-8th week)'])
    _lines(letter, 'a) Tasks assigned and performed', 6)
    _lines(letter, 'b) Learning experience', 6)
    _lines(letter, 'c) Limitations and challenges', 6)
    letter.signature_lines(['Student intern signature', 'Roll number', 'Section and degree program', 'Department'])
    return letter.finish('Return the signed form to your Faculty Supervisor in weeks 2, 4 and 6/8.')


def blank_form_e():
    letter = _blank('FORM E - STUDENT INTERNSHIP - ACTIVITY LOG',
                    ['Date', 'Student intern', 'Section, dept. and roll number', 'Host institution', 'Site supervisor',
                     'Faculty supervisor', 'Completion date'])
    for week in range(1, 9):
        _lines(letter, f'Week {week} - tasks performed', 2)
    letter.signature_lines(['Student intern signature', 'Site supervisor signature', 'Faculty supervisor signature'])
    return letter.finish('Submit to your Faculty Supervisor by the end of the internship.')


BLANK_FORMS = {'form-c': blank_form_c, 'form-d': blank_form_d, 'form-e': blank_form_e}

