"""Internship requests: the student's form, the shared company list, the request chain, the recommendation letter
and the supervisor."""
from datetime import date, timedelta
from io import BytesIO, StringIO

import pytest
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone
from pypdf import PdfReader
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import Department, Program, Role
from apps.accounts.tests import auth_as, make_user
from apps.audit.models import AuditAction, AuditLog
from apps.notifications.models import Notification
from apps.workflow.engine import WorkflowError

from .deadlines import schedule
from .models import Company, FinalDeadline, Internship
from .workflow import RUNNER

REQUESTS = '/api/v1/internships/requests/'
COMPANIES = '/api/v1/internships/companies/'


@pytest.fixture(autouse=True)
def temp_media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def people(db):
    cs = Department.objects.create(name='Computer Science', code='CS')
    se = Department.objects.create(name='Software Engineering', code='SE')
    bscs = Program.objects.create(department=cs, name='BS Computer Science')
    return {
        'cs': cs, 'bscs': bscs, 'bsse': Program.objects.create(department=se, name='BS Software Engineering'),
        'student': make_user(Role.STUDENT, 'ali@students.au.edu.pk', department=cs, program=bscs),
        'other_student': make_user(Role.STUDENT, 'sara@students.au.edu.pk', department=cs),
        'dic': make_user(Role.DIC, 'dic.cs@au.edu.pk', department=cs),
        'dic_se': make_user(Role.DIC, 'dic.se@au.edu.pk', department=se),
        'placement': make_user(Role.PLACEMENT_OFFICER),
        'admin': make_user(Role.ADMINISTRATOR),
    }


@pytest.fixture
def company(people):
    return Company.objects.create(name='Systems Ltd', address='Lahore', contact_phone='042-111', added_by=people['dic'])


def complete(company, **over):
    return {'semester': 7, 'company': company.pk, 'start_date': '2026-12-01', 'duration_weeks': 8,
            'mode': 'on_site', **over}


def submitted(api, people, company):
    """A complete request submitted to the DIC by the student; returns its id."""
    auth_as(api, people['student'])
    internship_id = api.post(REQUESTS, complete(company), format='json').json()['id']
    assert api.post(f'{REQUESTS}{internship_id}/submit/', format='json').status_code == 200
    return internship_id


def stage(internship_id):
    return Internship.objects.get(pk=internship_id).status


# ---------- the student's request ----------

def test_student_starts_a_request_with_the_program_from_their_profile(api, people, company):
    auth_as(api, people['student'])
    response = api.post(REQUESTS, {'company': company.pk}, format='json')
    assert response.status_code == 201
    data = response.json()
    assert data['program_name'] == 'BS Computer Science' and data['status'] == 'draft'
    assert data['reference'] == f'INT-{timezone.localdate():%Y}-{data["id"]:04d}'
    assert data['company_detail']['name'] == 'Systems Ltd'
    assert AuditLog.objects.filter(action=AuditAction.INTERNSHIP_CREATED).count() == 1


def test_only_one_open_request_at_a_time(api, people, company):
    auth_as(api, people['student'])
    first = api.post(REQUESTS, {}, format='json').json()['id']
    assert api.post(REQUESTS, {}, format='json').status_code == 400
    Internship.objects.filter(pk=first).update(status='rejected')
    assert api.post(REQUESTS, {}, format='json').status_code == 201  # a new one after a rejection


@pytest.mark.parametrize('field, value', [('program', 'bsse'), ('duration_weeks', 5), ('duration_weeks', 7),
                                          ('semester', 13), ('mode', 'abroad')])
def test_request_fields_are_checked(api, people, company, field, value):
    auth_as(api, people['student'])
    value = people[value].pk if field == 'program' else value
    response = api.post(REQUESTS, complete(company, **{field: value}), format='json')
    assert response.status_code == 400 and field in response.json()


def test_an_incomplete_request_cannot_be_submitted(api, people):
    auth_as(api, people['student'])
    internship_id = api.post(REQUESTS, {'semester': 7}, format='json').json()['id']
    response = api.post(f'{REQUESTS}{internship_id}/submit/', format='json')
    assert response.status_code == 400
    assert set(response.json()) == {'company', 'start_date', 'duration_weeks', 'mode'}
    assert stage(internship_id) == 'draft'


def test_submitted_request_is_locked_and_private(api, people, company):
    internship_id = submitted(api, people, company)
    internship = Internship.objects.get(pk=internship_id)
    assert internship.status == 'dic_review' and internship.submitted_at is not None
    assert api.patch(f'{REQUESTS}{internship_id}/', {'semester': 8}, format='json').status_code == 400
    auth_as(api, people['other_student'])
    assert api.get(f'{REQUESTS}{internship_id}/').status_code == 404


# ---------- the chain ----------

def test_dic_forwards_and_placement_approves(api, people, company):
    internship_id = submitted(api, people, company)
    RUNNER.perform(internship_id, 'forward', people['dic'])
    RUNNER.perform(internship_id, 'approve', people['placement'], remarks='Approved.')
    history = Internship.objects.get(pk=internship_id).status_history.all()
    assert [(h.action, h.to_status, h.role) for h in history] == [
        ('submit', 'dic_review', 'student'), ('forward', 'placement_approval', 'dic'),
        ('approve', 'approved', 'placement_officer')]
    assert AuditLog.objects.filter(action=AuditAction.WORKFLOW_ACTION).count() == 3


@pytest.mark.parametrize('who, action', [('dic_se', 'forward'), ('placement', 'forward'), ('student', 'forward'),
                                         ('admin', 'forward')])
def test_only_the_dic_of_the_department_forwards(api, people, company, who, action):
    internship_id = submitted(api, people, company)
    with pytest.raises(WorkflowError) as exc:
        RUNNER.perform(internship_id, action, people[who])
    assert exc.value.code == 'forbidden'


def test_returned_request_is_corrected_and_submitted_again(api, people, company):
    internship_id = submitted(api, people, company)
    with pytest.raises(ValidationError):
        RUNNER.perform(internship_id, 'return', people['dic'])  # remarks are required
    RUNNER.perform(internship_id, 'return', people['dic'], remarks='The start date is wrong.')
    response = api.get(f'{REQUESTS}{internship_id}/').json()
    assert response['status_label'] == 'Returned to student'
    assert response['status_history'][-1]['remarks'] == 'The start date is wrong.'

    assert api.patch(f'{REQUESTS}{internship_id}/', {'start_date': '2026-12-15'}, format='json').status_code == 200
    resubmitted = api.post(f'{REQUESTS}{internship_id}/submit/', {'remarks': 'Date fixed.'}, format='json')
    assert resubmitted.json()['status'] == 'dic_review'
    assert resubmitted.json()['status_history'][-1]['action'] == 'resubmit'


@pytest.mark.parametrize('who', ['placement', 'admin'])
def test_placement_or_administrator_returns_or_rejects(api, people, company, who):
    internship_id = submitted(api, people, company)
    RUNNER.perform(internship_id, 'forward', people['dic'])
    RUNNER.perform(internship_id, 'reject', people[who], remarks='Not an approved field.')
    assert stage(internship_id) == 'rejected'
    with pytest.raises(WorkflowError):
        RUNNER.perform(internship_id, 'approve', people['placement'])  # a rejection is final


# ---------- companies ----------

def test_students_add_companies_and_names_are_unique(api, people, company):
    auth_as(api, people['student'])
    added = api.post(COMPANIES, {'name': 'Arbisoft', 'address': 'Lahore', 'contact_phone': '042-222',
                                 'contact_person': 'HR Manager'}, format='json')
    assert added.status_code == 201
    duplicate = api.post(COMPANIES, {'name': ' systems ltd ', 'address': 'X', 'contact_phone': '1'}, format='json')
    assert duplicate.status_code == 400 and 'name' in duplicate.json()
    assert [c['name'] for c in api.get(COMPANIES, {'search': 'arbi'}).json()] == ['Arbisoft']
    assert Company.objects.get(name='Arbisoft').added_by == people['student']


def test_only_placement_corrects_a_company(api, people, company):
    auth_as(api, people['student'])
    assert api.patch(f'{COMPANIES}{company.pk}/', {'address': 'Karachi'}, format='json').status_code == 403
    auth_as(api, people['placement'])
    assert api.patch(f'{COMPANIES}{company.pk}/', {'address': 'Karachi'}, format='json').status_code == 200
    assert AuditLog.objects.filter(action=AuditAction.COMPANY_CHANGED, details__change='updated').exists()


def test_other_roles_cannot_use_the_company_list(api, people):
    auth_as(api, make_user(Role.FINANCE_OFFICER))
    assert api.get(COMPANIES).status_code == 403


# ---------- staff queues, actions and the supervisor ----------

REVIEW = '/api/v1/internships/review/requests/'


@pytest.fixture
def approved(api, people, company):
    """A request the Placement Office has approved; returns its id."""
    internship_id = submitted(api, people, company)
    RUNNER.perform(internship_id, 'forward', people['dic'])
    RUNNER.perform(internship_id, 'approve', people['placement'])
    return internship_id


def test_each_role_sees_its_own_queue(api, people, company):
    internship_id = submitted(api, people, company)
    Internship.objects.create(student=people['other_student'])  # a draft: never in a staff queue
    for who, expected in [('dic', [internship_id]), ('dic_se', []), ('placement', [internship_id]),
                          ('admin', [internship_id])]:
        auth_as(api, people[who])
        assert [r['id'] for r in api.get(REVIEW).json()['results']] == expected, who
    auth_as(api, people['student'])
    assert api.get(REVIEW).status_code == 403


def test_dic_forwards_through_the_api_and_sees_the_actions(api, people, company):
    internship_id = submitted(api, people, company)
    auth_as(api, people['dic'])
    detail = api.get(f'{REVIEW}{internship_id}/').json()
    assert [a['action'] for a in detail['available_actions']] == ['forward', 'return']
    assert detail['student_name'] == 'Student' and detail['department_name'] == 'Computer Science'
    moved = api.post(f'{REVIEW}{internship_id}/actions/', {'action': 'forward'}, format='json')
    assert moved.status_code == 200 and moved.json()['status'] == 'placement_approval'
    assert moved.json()['available_actions'] == []
    again = api.post(f'{REVIEW}{internship_id}/actions/', {'action': 'forward'}, format='json')
    assert again.status_code == 409


def test_dic_assigns_a_supervisor_of_the_department_and_can_change_them(api, people, approved):
    first = make_user(Role.FACULTY_SUPERVISOR, 'dr.amna@au.edu.pk', department=people['cs'])
    second = make_user(Role.FACULTY_SUPERVISOR, 'dr.bilal@au.edu.pk', department=people['cs'])
    make_user(Role.FACULTY_SUPERVISOR, 'dr.se@au.edu.pk', department=people['dic_se'].department)
    auth_as(api, people['dic'])
    assert [s['email'] for s in api.get('/api/v1/internships/supervisors/').json()] == [
        'dr.amna@au.edu.pk', 'dr.bilal@au.edu.pk']

    assigned = api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': first.pk}, format='json')
    assert assigned.status_code == 200
    assert assigned.json()['status'] == 'supervisor_assigned'
    assert assigned.json()['supervisor_name'] == 'Faculty_Supervisor'
    changed = api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': second.pk}, format='json')
    assert changed.json()['supervisor'] == second.pk and changed.json()['status'] == 'supervisor_assigned'
    assert AuditLog.objects.filter(action=AuditAction.SUPERVISOR_ASSIGNED).count() == 2
    assert [h.action for h in Internship.objects.get(pk=approved).status_history.all()][-1] == 'assign_supervisor'

    auth_as(api, people['student'])
    mine = api.get(f'{REQUESTS}{approved}/').json()
    assert (mine['supervisor_name'], mine['supervisor_email']) == ('Faculty_Supervisor', 'dr.bilal@au.edu.pk')


def test_supervisor_must_be_of_the_students_department_and_assigned_by_its_dic(api, people, approved):
    outsider = make_user(Role.FACULTY_SUPERVISOR, 'dr.se@au.edu.pk', department=people['dic_se'].department)
    insider = make_user(Role.FACULTY_SUPERVISOR, 'dr.cs@au.edu.pk', department=people['cs'])
    auth_as(api, people['dic'])
    wrong = api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': outsider.pk}, format='json')
    assert wrong.status_code == 400 and 'supervisor' in wrong.json()
    not_supervisor = api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': people['dic'].pk}, format='json')
    assert not_supervisor.status_code == 400
    auth_as(api, people['placement'])
    assert api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': insider.pk}, format='json').status_code == 403


def test_no_supervisor_before_approval(api, people, company):
    internship_id = submitted(api, people, company)
    supervisor = make_user(Role.FACULTY_SUPERVISOR, 'dr.cs@au.edu.pk', department=people['cs'])
    auth_as(api, people['dic'])
    response = api.post(f'{REVIEW}{internship_id}/supervisor/', {'supervisor': supervisor.pk}, format='json')
    assert response.status_code == 409
    assert api.post(f'{REVIEW}{internship_id}/actions/', {'action': 'assign_supervisor'},
                    format='json').status_code == 409


# ---------- recommendation letter ----------

LETTERS = '/api/v1/internships/letters/'
PDF = b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'


def pdf_text(response):
    content = b''.join(response.streaming_content) if response.streaming else response.content
    return PdfReader(BytesIO(content)).pages[0].extract_text()


def test_approval_generates_the_letter_to_the_company(api, people, approved):
    internship = Internship.objects.get(pk=approved)
    assert internship.letter.reference == f'ASIMS/IRL/{internship.reference}'
    assert AuditLog.objects.filter(action=AuditAction.RECOMMENDATION_LETTER_GENERATED).count() == 1

    auth_as(api, people['student'])
    letter = api.get(f'{REQUESTS}{approved}/').json()['letter']
    assert letter['download_url'] == f'{LETTERS}{approved}/' and 'generated_url' not in letter
    text = pdf_text(api.get(letter['download_url']))
    for expected in ['INTERNSHIP RECOMMENDATION LETTER', 'The HR Manager', 'Systems Ltd', 'Lahore',
                     '7th semester of', 'BS Computer Science', '8 weeks', 'on-site', '01 December 2026',
                     internship.reference, 'placement@aumc.edu.pk']:
        assert expected in text, expected


def test_letter_is_private_to_the_student_and_staff_who_see_the_request(api, people, approved):
    for who, code in [('other_student', 404), ('dic_se', 404), ('dic', 200), ('placement', 200)]:
        auth_as(api, people[who])
        assert api.get(f'{LETTERS}{approved}/').status_code == code, who


def test_placement_records_the_signed_copy_with_its_scan(api, people, approved):
    auth_as(api, people['placement'])
    today = timezone.localdate().isoformat()
    scan = SimpleUploadedFile('signed.pdf', PDF, content_type='application/pdf')
    response = api.post(f'{REVIEW}{approved}/letter/signed/', {'signed_issued_on': today, 'file': scan})
    assert response.status_code == 200
    letter = response.json()['letter']
    assert letter['signed_issued_on'] == today and letter['signed_copy'] and letter['signed_scan_name'] == 'signed.pdf'
    signed = api.get(f'{LETTERS}{approved}/')
    assert b''.join(signed.streaming_content) == PDF
    assert 'recommendation-letter-signed-' in signed['Content-Disposition']
    assert api.get(f'{LETTERS}{approved}/?version=generated')['Content-Type'] == 'application/pdf'
    assert AuditLog.objects.filter(action=AuditAction.SIGNED_RECOMMENDATION_ISSUED).count() == 1

    # once signed, the letter is no longer regenerated
    assert api.post(f'{REVIEW}{approved}/letter/regenerate/').status_code == 400


def test_signed_copy_date_and_scan_are_checked(api, people, approved):
    auth_as(api, people['placement'])
    future = (timezone.localdate() + timezone.timedelta(days=1)).isoformat()
    assert 'signed_issued_on' in api.post(f'{REVIEW}{approved}/letter/signed/', {'signed_issued_on': future}).json()
    bad = SimpleUploadedFile('scan.pdf', b'not a pdf', content_type='application/pdf')
    response = api.post(f'{REVIEW}{approved}/letter/signed/',
                        {'signed_issued_on': timezone.localdate().isoformat(), 'file': bad})
    assert response.status_code == 400 and 'file' in response.json()


def test_placement_regenerates_the_letter_after_correcting_the_company(api, people, company, approved):
    auth_as(api, people['placement'])
    api.patch(f'{COMPANIES}{company.pk}/', {'contact_person': 'Ms Hina Ahmed'}, format='json')
    assert api.post(f'{REVIEW}{approved}/letter/regenerate/').status_code == 200
    assert 'Ms Hina Ahmed' in pdf_text(api.get(f'{LETTERS}{approved}/'))


@pytest.mark.parametrize('who', ['dic', 'student'])
def test_only_placement_handles_the_letter(api, people, approved, who):
    auth_as(api, people[who])
    assert api.post(f'{REVIEW}{approved}/letter/regenerate/').status_code == 403


# ---------- notifications ----------

def titles(user):
    return [n.title for n in Notification.objects.filter(recipient=user).order_by('pk')]


def emailed(user):
    return [m.subject for m in mail.outbox if m.to == [user.email]]


def test_each_queue_and_the_student_hear_about_the_request(api, people, company,
                                                           django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        internship_id = submitted(api, people, company)
    reference = Internship.objects.get(pk=internship_id).reference
    assert titles(people['dic']) == [f'Internship request {reference} is waiting for you (Submitted to DIC)']
    assert emailed(people['dic']) == [f'ASIMS: Internship request {reference} is waiting for you (Submitted to DIC)']
    assert titles(people['dic_se']) == []
    assert titles(people['student']) == [f'Your internship request {reference} is with your DIC']
    assert emailed(people['student']) == []  # in the app only until a decision

    with django_capture_on_commit_callbacks(execute=True):
        RUNNER.perform(internship_id, 'forward', people['dic'])
        RUNNER.perform(internship_id, 'approve', people['placement'])
    assert titles(people['placement']) == [
        f'Internship request {reference} is waiting for you (Pending Placement approval)']
    assert titles(people['dic'])[-1] == f'Internship request {reference} is waiting for you (Approved, letter issued)'
    assert emailed(people['student']) == [
        f'ASIMS: Your internship request {reference} was approved: your recommendation letter is ready']


def test_supervisor_and_student_hear_about_the_assignment(api, people, approved,
                                                          django_capture_on_commit_callbacks):
    first = make_user(Role.FACULTY_SUPERVISOR, 'dr.amna@au.edu.pk', department=people['cs'])
    second = make_user(Role.FACULTY_SUPERVISOR, 'dr.bilal@au.edu.pk', department=people['cs'])
    auth_as(api, people['dic'])
    with django_capture_on_commit_callbacks(execute=True):
        api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': first.pk}, format='json')
        api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': second.pk}, format='json')
    assert titles(first) == titles(second) == ['You are the Faculty Supervisor of Student']
    reference = Internship.objects.get(pk=approved).reference
    assert titles(people['student'])[-2:] == [f'Your internship request {reference} has a Faculty Supervisor',
                                              'Your Faculty Supervisor has changed']
    assert 'dr.bilal@au.edu.pk' in Notification.objects.filter(recipient=people['student']).order_by('pk').last().body


def test_student_hears_when_the_signed_letter_is_ready(api, people, approved):
    auth_as(api, people['placement'])
    for _ in range(2):  # recording it again does not repeat the notice
        api.post(f'{REVIEW}{approved}/letter/signed/', {'signed_issued_on': timezone.localdate().isoformat()})
    assert titles(people['student']).count('Your signed recommendation letter is ready') == 1


# ---------- documents, site supervisor and the start of the internship ----------

SITE = {'site_supervisor_name': 'Mr Bilal Ahmed', 'site_supervisor_designation': 'Engineering Manager',
        'site_supervisor_email': 'bilal@systems.example', 'site_supervisor_phone': ''}


def upload(name='joining.pdf', content=PDF):
    return SimpleUploadedFile(name, content, content_type='application/pdf')


@pytest.fixture
def assigned(api, people, approved):
    """A request with its Faculty Supervisor assigned; returns its id."""
    faculty = make_user(Role.FACULTY_SUPERVISOR, 'dr.amna@au.edu.pk', department=people['cs'])
    auth_as(api, people['dic'])
    api.post(f'{REVIEW}{approved}/supervisor/', {'supervisor': faculty.pk}, format='json')
    people['faculty'] = faculty
    return approved


def test_documents_wait_for_the_faculty_supervisor(api, people, approved):
    auth_as(api, people['student'])
    response = api.post(f'{REQUESTS}{approved}/documents/', {'kind': 'joining_form', 'file': upload()})
    assert response.status_code == 400
    assert api.post(f'{REQUESTS}{approved}/site-supervisor/', SITE, format='json').status_code == 400


def test_student_uploads_documents_and_a_new_file_replaces_the_old(api, people, assigned):
    auth_as(api, people['student'])
    url = f'{REQUESTS}{assigned}/documents/'
    assert api.post(url, {'kind': 'joining_form', 'file': upload('first.pdf')}).status_code == 200
    documents = api.post(url, {'kind': 'joining_form', 'file': upload('second.pdf')}).json()['documents']
    assert [(d['kind'], d['original_name']) for d in documents] == [('joining_form', 'second.pdf')]
    bad = api.post(url, {'kind': 'joining_form', 'file': upload('fake.pdf', b'not a pdf')})
    assert bad.status_code == 400 and 'file' in bad.json()
    assert api.post(url, {'kind': 'passport', 'file': upload()}).status_code == 400
    assert AuditLog.objects.filter(action=AuditAction.DOCUMENT_UPLOADED).count() == 2


def test_documents_are_private_to_the_student_and_staff(api, people, assigned):
    auth_as(api, people['student'])
    saved = api.post(f'{REQUESTS}{assigned}/documents/', {'kind': 'joining_form', 'file': upload()})
    doc = saved.json()['documents'][0]
    for who, code in [('other_student', 404), ('dic_se', 404), ('dic', 200), ('placement', 200), ('student', 200)]:
        auth_as(api, people[who])
        assert api.get(doc['download_url']).status_code == code, who


def test_site_supervisor_needs_a_name_and_designation(api, people, assigned):
    auth_as(api, people['student'])
    response = api.post(f'{REQUESTS}{assigned}/site-supervisor/', {**SITE, 'site_supervisor_designation': ''},
                       format='json')
    assert response.status_code == 400 and 'site_supervisor_designation' in response.json()
    saved = api.post(f'{REQUESTS}{assigned}/site-supervisor/', SITE, format='json').json()
    assert saved['site_supervisor_name'] == 'Mr Bilal Ahmed'


def test_internship_starts_after_the_joining_form_and_site_supervisor(api, people, assigned,
                                                                      django_capture_on_commit_callbacks):
    auth_as(api, people['student'])
    early = api.post(f'{REQUESTS}{assigned}/start/')
    assert early.status_code == 400 and set(early.json()) == {'joining_form', 'site_supervisor'}

    api.post(f'{REQUESTS}{assigned}/site-supervisor/', SITE, format='json')
    api.post(f'{REQUESTS}{assigned}/documents/', {'kind': 'joining_form', 'file': upload()})
    with django_capture_on_commit_callbacks(execute=True):
        started = api.post(f'{REQUESTS}{assigned}/start/')
    assert started.status_code == 200 and started.json()['status'] == 'in_progress'
    assert started.json()['status_history'][-1]['action'] == 'start'
    for who in ['faculty', 'dic']:
        assert 'Student has started the internship' in titles(people[who]), who
    assert titles(people['dic_se']) == []
    assert titles(people['student'])[-1].endswith('has started: your internship is in progress')

    # documents can still be added while the internship is in progress
    later = api.post(f'{REQUESTS}{assigned}/documents/', {'kind': 'acceptance_letter', 'file': upload('ok.pdf')})
    assert later.status_code == 200 and len(later.json()['documents']) == 2


# ---------- the weekly log (Form E), the progress reports (Form D) and their review ----------

@pytest.fixture
def started(api, people, assigned):
    """An internship in progress (8 weeks); returns its id."""
    auth_as(api, people['student'])
    api.post(f'{REQUESTS}{assigned}/site-supervisor/', SITE, format='json')
    api.post(f'{REQUESTS}{assigned}/documents/', {'kind': 'joining_form', 'file': upload()})
    api.post(f'{REQUESTS}{assigned}/start/')
    return assigned


REPORT = {'number': 1, 'tasks_performed': 'Built the login API.', 'learning_experience': 'Django REST framework.',
          'challenges': 'Slow test machine.'}


def test_log_and_reports_wait_for_the_start(api, people, assigned):
    auth_as(api, people['student'])
    response = api.post(f'{REQUESTS}{assigned}/activity-log/', {'week': 1, 'tasks': 'Induction.'}, format='json')
    assert response.status_code == 400


def test_student_writes_the_weekly_log_and_progress_reports(api, people, started):
    url = f'{REQUESTS}{started}'
    first = api.post(f'{url}/activity-log/', {'week': 1, 'tasks': 'Induction.'}, format='json').json()
    assert first['progress_weeks'] == [2, 4, 8]
    assert [(e['week'], e['review_status']) for e in first['activity_log']] == [(1, 'pending')]
    changed = api.post(f'{url}/activity-log/', {'week': 1, 'tasks': 'Induction and setup.'}, format='json').json()
    assert [e['tasks'] for e in changed['activity_log']] == ['Induction and setup.']  # the same week, changed
    for bad in [{'week': 9, 'tasks': 'x'}, {'week': 0, 'tasks': 'x'}, {'week': 2, 'tasks': ''}]:
        assert api.post(f'{url}/activity-log/', bad, format='json').status_code == 400, bad

    report = api.post(f'{url}/progress-reports/', REPORT, format='json').json()['progress_reports'][0]
    assert (report['number'], report['learning_experience']) == (1, 'Django REST framework.')
    assert api.post(f'{url}/progress-reports/', {**REPORT, 'number': 4}, format='json').status_code == 400
    assert api.post(f'{url}/progress-reports/', {**REPORT, 'challenges': ''}, format='json').status_code == 400


def test_faculty_supervisor_reviews_and_the_student_revises(api, people, started,
                                                           django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        entry = api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction.'},
                         format='json').json()['activity_log'][0]
    assert titles(people['faculty']) == ['You are the Faculty Supervisor of Student',
                                         'Student has started the internship',
                                         'Student submitted the activity log for week 1']
    review = f'{REVIEW}{started}/activity-log/{entry["id"]}/review/'

    auth_as(api, people['faculty'])
    assert [r['id'] for r in api.get(REVIEW).json()['results']] == [started]  # only their own students
    assert api.post(review, {'status': 'needs_revision'}, format='json').status_code == 400  # remarks needed
    with django_capture_on_commit_callbacks(execute=True):
        returned = api.post(review, {'status': 'needs_revision', 'remarks': 'Add the tools you used.'}, format='json')
    assert returned.json()['activity_log'][0]['review_status'] == 'needs_revision'
    assert 'ASIMS: Your activity log for week 1 was returned for revision' in [m.subject for m in mail.outbox]

    auth_as(api, people['student'])
    api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction; Git and Docker.'}, format='json')
    auth_as(api, people['faculty'])
    accepted = api.post(review, {'status': 'accepted'}, format='json').json()['activity_log'][0]
    assert (accepted['review_status'], accepted['reviewed_by']) == ('accepted', 'Faculty_Supervisor')

    auth_as(api, people['student'])
    locked = api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Changed.'}, format='json')
    assert locked.status_code == 400  # accepted entries stay as they are
    assert AuditLog.objects.filter(action=AuditAction.WORK_REVIEWED).count() == 2


@pytest.mark.parametrize('who', ['dic', 'placement'])
def test_only_the_faculty_supervisor_reviews(api, people, started, who):
    entry = api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction.'},
                     format='json').json()['activity_log'][0]
    auth_as(api, people[who])
    response = api.post(f'{REVIEW}{started}/activity-log/{entry["id"]}/review/', {'status': 'accepted'},
                        format='json')
    assert response.status_code == 403


def test_other_faculty_supervisors_cannot_see_the_internship(api, people, started):
    auth_as(api, make_user(Role.FACULTY_SUPERVISOR, 'dr.other@au.edu.pk', department=people['cs']))
    assert api.get(f'{REVIEW}{started}/').status_code == 404



def test_the_queue_counts_work_waiting_for_the_supervisor(api, people, started):
    api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction.'}, format='json')
    report = api.post(f'{REQUESTS}{started}/progress-reports/', REPORT, format='json').json()['progress_reports'][0]
    auth_as(api, people['faculty'])
    assert api.get(REVIEW).json()['results'][0]['to_review'] == 2
    api.post(f'{REVIEW}{started}/progress-reports/{report["id"]}/review/', {'status': 'accepted'}, format='json')
    assert api.get(REVIEW).json()['results'][0]['to_review'] == 1


# ---------- deadlines and reminders ----------

def schedule_of(internship_id, today):
    return {item['key']: item for item in schedule(Internship.objects.get(pk=internship_id), today)}


def test_due_dates_of_the_log_reports_and_final_documents(api, people, started):
    items = schedule_of(started, date(2026, 12, 20))  # started 1 December 2026, 8 weeks
    assert items['report-1']['due_on'] == date(2026, 12, 14)  # end of week 2
    assert items['report-3']['due_on'] == date(2027, 1, 25)  # end of week 8
    assert items['week-1']['due_on'] == date(2026, 12, 14)  # 7 days after week 1 ends
    assert items['final_report']['due_on'] == date(2026, 9, 10)  # 10 September of the start year by default
    assert [k for k, item in items.items() if item['overdue']] == ['report-1', 'week-1', 'final_report',
                                                                    'completion_certificate']
    api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction.'}, format='json')
    assert schedule_of(started, date(2026, 12, 20))['week-1']['done'] is True


def test_administrator_sets_the_final_deadline_of_a_year(api, people, started):
    auth_as(api, people['admin'])
    url = '/api/v1/admin/internship-deadlines/'
    assert api.post(url, {'year': 2026, 'due_on': '2025-09-10'}, format='json').status_code == 400
    assert api.post(url, {'year': 2026, 'due_on': '2027-02-15'}, format='json').status_code == 201
    assert schedule_of(started, date(2027, 1, 1))['final_report']['due_on'] == date(2027, 2, 15)
    assert AuditLog.objects.filter(action=AuditAction.DEADLINE_CHANGED).count() == 1
    auth_as(api, people['placement'])
    assert api.get(url).status_code == 403


def test_the_student_sees_the_schedule_once_the_internship_has_started(api, people, started):
    items = api.get(f'{REQUESTS}{started}/').json()['schedule']
    assert len(items) == 3 + 8 + 2 and {'key', 'title', 'due_on', 'done', 'overdue'} <= set(items[0])


def test_reminders_go_out_once_a_week(api, people, started, django_capture_on_commit_callbacks):
    api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction.'}, format='json')
    Internship.objects.filter(pk=started).update(start_date=timezone.localdate() - timedelta(days=30))
    Internship.objects.get(pk=started).activity_log.update(updated_at=timezone.now() - timedelta(days=8))

    def run():
        out = StringIO()
        with django_capture_on_commit_callbacks(execute=True):
            call_command('send_reminders', stdout=out)
        return out.getvalue().strip()

    assert run() == 'Reminded 1 student(s) and 1 supervisor(s).'
    student_notice = Notification.objects.filter(recipient=people['student'], title__startswith='Reminder').get()
    assert 'Progress report 1' in student_notice.body and 'Activity log, week 1' not in student_notice.body
    assert titles(people['faculty'])[-1] == 'Reminder: 1 item(s) of Student waiting for your review'
    assert any(m.subject.startswith('ASIMS: Reminder') and m.to == [people['student'].email] for m in mail.outbox)
    assert run() == 'Reminded 0 student(s) and 0 supervisor(s).'  # not again within the week


# ---------- final work, evaluation and DIC verification ----------

def write_all(api, internship_id, weeks=8):
    """The student writes every log week and the three progress reports."""
    for week in range(1, weeks + 1):
        api.post(f'{REQUESTS}{internship_id}/activity-log/', {'week': week, 'tasks': f'Week {week} tasks.'},
                 format='json')
    for number in (1, 2, 3):
        api.post(f'{REQUESTS}{internship_id}/progress-reports/', {**REPORT, 'number': number}, format='json')


def accept_all(api, internship_id):
    """The Faculty Supervisor accepts every entry (api is logged in as the supervisor)."""
    detail = api.get(f'{REVIEW}{internship_id}/').json()
    for kind, key in (('activity-log', 'activity_log'), ('progress-reports', 'progress_reports')):
        for entry in detail[key]:
            api.post(f'{REVIEW}{internship_id}/{kind}/{entry["id"]}/review/', {'status': 'accepted'}, format='json')


EVALUATION = {'form_c_ratings': [4] * 9, 'log_marks': '18', 'final_report_marks': '25', 'viva_marks': '17'}


@pytest.fixture
def submitted_final(api, people, started):
    """The student has written everything, uploaded the final documents and submitted the final work."""
    write_all(api, started)
    for kind in ('acceptance_letter', 'final_report', 'completion_certificate'):
        api.post(f'{REQUESTS}{started}/documents/', {'kind': kind, 'file': upload(f'{kind}.pdf')})
    response = api.post(f'{REQUESTS}{started}/submit-final/', format='json')
    assert response.json()['status'] == 'faculty_review'
    return started


def test_final_work_needs_the_final_documents_and_every_entry(api, people, started):
    with pytest.raises(ValidationError) as exc:
        RUNNER.perform(started, 'submit_final', people['student'])
    problems = ' '.join(exc.value.detail['action'])
    assert 'final internship report' in problems and 'week(s) 1, 2, 3' in problems and 'progress reports' in problems


def test_supervisor_evaluates_and_the_grade_is_worked_out(api, people, submitted_final):
    auth_as(api, people['faculty'])
    url = f'{REVIEW}{submitted_final}/evaluation/'
    assert api.post(url, {'form_c_ratings': [4] * 8}, format='json').status_code == 400
    assert api.post(url, {'form_c_ratings': [6] * 9}, format='json').status_code == 400
    assert api.post(url, {'viva_marks': '21'}, format='json').status_code == 400
    evaluation = api.post(url, EVALUATION, format='json').json()['evaluation']
    assert (evaluation['form_c_total'], evaluation['form_c_marks']) == (36, '24.0')  # 36 / 45 x 30
    assert (evaluation['total'], evaluation['grade'], evaluation['complete']) == ('84.0', 'A-', True)

    auth_as(api, people['student'])
    assert api.get(f'{REQUESTS}{submitted_final}/').json()['evaluation'] is None  # only once completed
    auth_as(api, people['dic'])
    assert api.post(url, EVALUATION, format='json').status_code == 403


def test_evaluation_is_submitted_only_on_accepted_work_with_form_c(api, people, submitted_final,
                                                                  django_capture_on_commit_callbacks):
    auth_as(api, people['faculty'])
    api.post(f'{REVIEW}{submitted_final}/evaluation/', EVALUATION, format='json')
    early = api.post(f'{REVIEW}{submitted_final}/actions/', {'action': 'submit_evaluation'}, format='json')
    assert early.status_code == 400
    assert any('Form C' in p for p in early.json()['action']) and any('Accept' in p for p in early.json()['action'])

    accept_all(api, submitted_final)
    api.post(f'{REVIEW}{submitted_final}/form-c/', {'file': upload('form-c.pdf')})
    with django_capture_on_commit_callbacks(execute=True):
        done = api.post(f'{REVIEW}{submitted_final}/actions/', {'action': 'submit_evaluation'}, format='json')
    assert done.json()['status'] == 'dic_verification'
    assert 'form_c' in [d['kind'] for d in done.json()['documents']]
    reference = Internship.objects.get(pk=submitted_final).reference
    assert titles(people['dic'])[-1] == f'Internship request {reference} is waiting for you (Under DIC Verification)'


def test_supervisor_returns_the_final_work_to_the_student(api, people, submitted_final):
    auth_as(api, people['faculty'])
    returned = api.post(f'{REVIEW}{submitted_final}/actions/', {'action': 'return_final',
                                                               'remarks': 'Expand the final report.'}, format='json')
    assert returned.json()['status'] == 'in_progress'
    assert titles(people['student'])[-1].endswith('was returned to you by your Faculty Supervisor')


@pytest.fixture
def evaluated(api, people, submitted_final):
    auth_as(api, people['faculty'])
    api.post(f'{REVIEW}{submitted_final}/evaluation/', EVALUATION, format='json')
    accept_all(api, submitted_final)
    api.post(f'{REVIEW}{submitted_final}/form-c/', {'file': upload('form-c.pdf')})
    api.post(f'{REVIEW}{submitted_final}/actions/', {'action': 'submit_evaluation'}, format='json')
    return submitted_final


@pytest.mark.parametrize('action, stage', [('verify', 'placement_verification'),
                                           ('return_to_supervisor', 'faculty_review'),
                                           ('return_to_student', 'in_progress')])
def test_dic_verifies_or_returns(api, people, evaluated, action, stage):
    auth_as(api, people['dic'])
    detail = api.get(f'{REVIEW}{evaluated}/').json()
    assert [a['action'] for a in detail['available_actions']] == ['verify', 'return_to_supervisor',
                                                                  'return_to_student']
    assert detail['evaluation']['grade'] == 'A-'  # the DIC sees the grade it verifies
    moved = api.post(f'{REVIEW}{evaluated}/actions/', {'action': action, 'remarks': 'Checked.'}, format='json')
    assert moved.json()['status'] == stage



# ---------- Placement final verification and completion ----------

@pytest.fixture
def at_placement(api, people, evaluated):
    """The DIC has verified the record; the api is logged in as the Placement Officer."""
    auth_as(api, people['dic'])
    api.post(f'{REVIEW}{evaluated}/actions/', {'action': 'verify'}, format='json')
    auth_as(api, people['placement'])
    return evaluated


def documents(api, internship_id):
    return {d['kind']: d for d in api.get(f'{REVIEW}{internship_id}/').json()['documents']}


def review(api, internship_id, doc, status='verified', note=''):
    return api.post(f'{REVIEW}{internship_id}/documents/{doc["id"]}/review/', {'review_status': status, 'note': note},
                    format='json')


def test_placement_completes_only_with_every_document_verified(api, people, at_placement):
    docs = documents(api, at_placement)
    assert sorted(docs) == ['acceptance_letter', 'completion_certificate', 'final_report', 'form_c', 'joining_form']
    assert review(api, at_placement, docs['form_c'], 'needs_clarification').status_code == 400  # needs a note
    for doc in list(docs.values())[:-1]:
        review(api, at_placement, doc)
    early = api.post(f'{REVIEW}{at_placement}/actions/', {'action': 'complete'}, format='json')
    assert early.status_code == 400 and early.json()['action'][1].endswith('not verified yet.')
    auth_as(api, people['dic'])
    assert review(api, at_placement, docs['form_c']).status_code == 403


def test_a_document_to_fix_goes_to_the_student_and_comes_straight_back(api, people, at_placement,
                                                                      django_capture_on_commit_callbacks):
    docs = documents(api, at_placement)
    review(api, at_placement, docs['completion_certificate'], 'needs_clarification', 'The stamp is not readable.')
    with django_capture_on_commit_callbacks(execute=True):
        returned = api.post(f'{REVIEW}{at_placement}/actions/', {'action': 'return_documents',
                                                                 'remarks': 'Upload a clear certificate.'},
                            format='json')
    assert returned.json()['status'] == 'documents_incomplete'
    assert any(m.subject.endswith('needs some documents corrected') for m in mail.outbox)

    auth_as(api, people['student'])
    assert api.post(f'{REQUESTS}{at_placement}/resubmit-documents/', format='json').status_code == 400
    api.post(f'{REQUESTS}{at_placement}/documents/', {'kind': 'completion_certificate', 'file': upload('clear.pdf')})
    back = api.post(f'{REQUESTS}{at_placement}/resubmit-documents/', format='json').json()
    assert back['status'] == 'placement_verification'  # straight back to Placement, not through the supervisor
    assert next(d for d in back['documents'] if d['kind'] == 'completion_certificate')['review_status'] == ''


def test_completed_internship_shows_the_grade_and_the_summary(api, people, at_placement):
    for doc in documents(api, at_placement).values():
        review(api, at_placement, doc)
    completed = api.post(f'{REVIEW}{at_placement}/actions/', {'action': 'complete'}, format='json')
    assert completed.json()['status'] == 'completed'

    auth_as(api, people['student'])
    mine = api.get(f'{REQUESTS}{at_placement}/').json()
    assert (mine['evaluation']['total'], mine['evaluation']['grade']) == ('84.0', 'A-')
    text = pdf_text(api.get(mine['summary_url']))
    for expected in ['INTERNSHIP COMPLETION SUMMARY', 'Systems Ltd', 'Mr Bilal Ahmed', '84.0 / 100', 'A-',
                     '24.0 / 30 (ratings 36 / 45)', 'Evaluated by Faculty_Supervisor']:
        assert expected in text, expected
    auth_as(api, people['other_student'])
    assert api.get(mine['summary_url']).status_code == 404
    auth_as(api, people['student'])
    assert api.post(REQUESTS, {}, format='json').status_code == 201  # a new internship after completing one



# ---------- printed Forms D and E ----------

def all_pages(response):
    return '\n'.join(page.extract_text() for page in PdfReader(BytesIO(response.content)).pages)


def test_forms_d_and_e_are_filled_in_with_the_students_work(api, people, started):
    assert api.get(f'{REQUESTS}{started}/').json()['forms'] == []
    write_all(api, started)
    forms = api.get(f'{REQUESTS}{started}/').json()['forms']
    assert [f['title'] for f in forms] == ['Form D, progress report 1', 'Form D, progress report 2',
                                           'Form D, progress report 3', 'Form E, activity log']

    form_d = all_pages(api.get(forms[1]['url']))  # report 2: weeks 3-4 of an internship from 1 December 2026
    for expected in ['FORM D - STUDENT INTERNSHIP - PROGRESS FORM', '15 December 2026 to 28 December 2026',
                     'Number 2 (4th week)', 'Built the login API.', 'Django REST framework.', 'Slow test machine.',
                     'Mr Bilal Ahmed, Engineering Manager', 'Student intern signature']:
        assert expected in form_d, expected

    form_e = all_pages(api.get(forms[3]['url']))
    for expected in ['FORM E - STUDENT INTERNSHIP - ACTIVITY LOG', 'Week 1', 'Week 8 tasks.', 'Completion date',
                     'Site supervisor signature', 'Faculty supervisor signature']:
        assert expected in form_e, expected


def test_forms_are_private_and_only_for_written_work(api, people, started):
    api.post(f'{REQUESTS}{started}/progress-reports/', REPORT, format='json')
    base = f'/api/v1/internships/forms/{started}'
    assert api.get(f'{base}/form-d-2/').status_code == 404  # not written yet
    assert api.get(f'{base}/form-e/').status_code == 404
    auth_as(api, people['other_student'])
    assert api.get(f'{base}/form-d-1/').status_code == 404
    auth_as(api, people['faculty'])
    assert api.get(f'{base}/form-d-1/').status_code == 200


def test_long_text_continues_on_a_new_page(api, people, started):
    for week in range(1, 9):
        api.post(f'{REQUESTS}{started}/activity-log/', {'week': week, 'tasks': 'Worked on the API. ' * 60},
                 format='json')
    response = api.get(f'/api/v1/internships/forms/{started}/form-e/')
    assert len(PdfReader(BytesIO(response.content)).pages) > 1
    assert 'Faculty supervisor signature' in all_pages(response)


# ---------- reports ----------

def test_internship_report_counts_stages_departments_companies_and_grades(api, people, at_placement):
    for doc in documents(api, at_placement).values():
        review(api, at_placement, doc)
    api.post(f'{REVIEW}{at_placement}/actions/', {'action': 'complete'}, format='json')
    Internship.objects.create(student=people['other_student'])  # a draft: not counted

    report = api.get('/api/v1/reports/internships/').json()
    assert (report['submitted'], report['completed'], report['in_progress'], report['rejected']) == (1, 1, 0, 0)
    assert report['average_total'] == '84.0' and report['grades'] == [{'grade': 'A-', 'count': 1}]
    assert report['by_company'] == [{'company': 'Systems Ltd', 'count': 1}]
    assert report['by_department'] == [{'department': 'Computer Science', 'submitted': 1, 'completed': 1,
                                        'rejected': 0}]
    assert report['years'] == [2026]
    assert api.get('/api/v1/reports/internships/', {'year': 2025}).json()['submitted'] == 0

    csv_text = api.get('/api/v1/reports/internships.csv').content.decode('utf-8-sig')
    header, row = csv_text.splitlines()[:2]
    assert header.startswith('Internship ID,Student,Registration ID')
    assert 'Systems Ltd' in row and row.endswith('84.0,A-')


@pytest.mark.parametrize('who', ['dic', 'student', 'faculty'])
def test_only_placement_sees_the_internship_reports(api, people, assigned, who):
    auth_as(api, people[who])
    assert api.get('/api/v1/reports/internships/').status_code == 403
    assert api.get('/api/v1/reports/internships.csv').status_code == 403


# ---------- dashboards ----------

DASHBOARD = '/api/v1/internships/dashboard/'


def tiles(api):
    return {t['label']: t['count'] for t in api.get(DASHBOARD).json()['tiles']}


def test_student_dashboard_shows_the_current_internship(api, people, started):
    start = timezone.localdate() - timedelta(days=30)
    Internship.objects.filter(pk=started).update(start_date=start)
    FinalDeadline.objects.create(year=start.year, due_on=date(start.year + 1, 12, 31))  # final documents not due
    mine = api.get(DASHBOARD).json()['internship']
    # 30 days in: progress reports 1 and 2 (due day 13 and 27) and the logs of weeks 1-3 (due day 13, 20, 27)
    assert (mine['status'], mine['overdue']) == ('in_progress', 2 + 3)
    auth_as(api, people['other_student'])
    assert api.get(DASHBOARD).json() == {'internship': None}


def test_staff_dashboards_count_the_work_waiting(api, people, started):
    api.post(f'{REQUESTS}{started}/activity-log/', {'week': 1, 'tasks': 'Induction.'}, format='json')
    auth_as(api, people['faculty'])
    assert tiles(api) == {'Current students': 1, 'Log entries and reports to review': 1, 'Final work to evaluate': 0}
    auth_as(api, people['dic'])
    assert tiles(api)['Internships in progress'] == 1
    auth_as(api, people['placement'])
    counts = tiles(api)
    assert counts['Documents not checked yet'] == 1  # the joining form
    assert counts['Letters waiting for the signed copy'] == 1


# ---------- company merge and blank forms ----------

def test_placement_merges_a_duplicate_company(api, people, company, started):
    auth_as(api, people['student'])
    duplicate_id = api.post(COMPANIES, {'name': 'Systems Limited', 'address': 'Lahore', 'contact_phone': '1'},
                            format='json').json()['id']
    Internship.objects.filter(pk=started).update(company_id=duplicate_id)
    assert api.post(f'{COMPANIES}{duplicate_id}/merge/', {'into': company.pk}, format='json').status_code == 403

    auth_as(api, people['placement'])
    listed = {c['name']: c['internship_count'] for c in api.get(COMPANIES).json()}
    assert listed == {'Systems Limited': 1, 'Systems Ltd': 0}
    assert api.post(f'{COMPANIES}{company.pk}/merge/', {'into': company.pk}, format='json').status_code == 400
    merged = api.post(f'{COMPANIES}{duplicate_id}/merge/', {'into': company.pk}, format='json').json()
    assert (merged['name'], merged['internship_count']) == ('Systems Ltd', 1)
    assert Internship.objects.get(pk=started).company_id == company.pk
    assert not Company.objects.filter(pk=duplicate_id).exists()
    assert AuditLog.objects.filter(action=AuditAction.COMPANY_CHANGED, details__change='merged').exists()


@pytest.mark.parametrize('form, expected', [('form-c', 'Proves to be reliable and dependable: 1 2 3 4 5'),
                                            ('form-d', 'c) Limitations and challenges'),
                                            ('form-e', 'Week 8 - tasks performed')])
def test_blank_forms_download(api, people, form, expected):
    auth_as(api, people['student'])
    response = api.get(f'/api/v1/internships/blank-forms/{form}/')
    assert response.status_code == 200 and expected in all_pages(response)
    assert api.get('/api/v1/internships/blank-forms/form-x/').status_code == 404
