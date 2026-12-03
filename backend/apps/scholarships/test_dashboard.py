"""The scholarship dashboard: the student's latest application, and each staff role's counts."""
import pytest

from apps.accounts.models import Role

from .models import Application
from .test_review import cs, cycle, client_for, make_user, officer, submitted_application, temp_media  # noqa: F401

DASHBOARD = '/api/v1/scholarships/dashboard/'


def tiles(client):
    return {t['label']: t['count'] for t in client.get(DASHBOARD).json()['tiles']}


def test_student_sees_the_latest_application(cycle, cs):
    student_api, app_id = submitted_application(cycle, cs, 'ali@students.au.edu.pk')
    mine = student_api.get(DASHBOARD).json()['application']
    assert mine == {'id': app_id, 'cycle': 'Fall-26', 'status': 'placement_verification',
                    'status_label': 'Placement verification'}
    other = client_for(make_user('sara@students.au.edu.pk', dept=cs, name='Sara'))
    assert other.get(DASHBOARD).json() == {'application': None}


def test_placement_counts_the_cases_at_each_stage(cycle, cs, officer):
    submitted_application(cycle, cs, 'ali@students.au.edu.pk')
    _, returned = submitted_application(cycle, cs, 'sara@students.au.edu.pk', name='Sara', registration_id='233586',
                                        cnic='36302-1234567-2')
    Application.objects.filter(pk=returned).update(status='returned')
    counts = tiles(officer)
    assert (counts['Applications to verify'], counts['Returned to students'], counts['Completed']) == (1, 1, 0)
    statuses = {t['label']: t['status'] for t in officer.get(DASHBOARD).json()['tiles']}
    assert statuses['Applications to verify'] == 'placement_verification'
    assert statuses['With the approvers'] == ''  # several stages: no single queue filter


@pytest.mark.parametrize('role, label', [(Role.DIRECTOR, 'Cases waiting for your approval'),
                                         (Role.FINANCE_OFFICER, 'Fee adjustments to record'),
                                         (Role.DAC_MEMBER, 'Cases to interview and decide')])
def test_each_role_counts_only_its_own_stage(cycle, cs, role, label):
    _, app_id = submitted_application(cycle, cs, 'ali@students.au.edu.pk')
    staff = client_for(make_user('staff@au.edu.pk', role=role, dept=cs, name='Staff'))
    assert tiles(staff)[label] == 0
    stage = {Role.DIRECTOR: 'director_review', Role.FINANCE_OFFICER: 'awaiting_fee_adjustment',
             Role.DAC_MEMBER: 'dac_review'}[role]
    Application.objects.filter(pk=app_id).update(status=stage)
    assert tiles(staff)[label] == 1


def test_roles_without_scholarship_work_get_no_tiles(db, cs):
    dic = client_for(make_user('dic@au.edu.pk', role=Role.DIC, dept=cs, name='Dic'))
    assert dic.get(DASHBOARD).json() == {'tiles': []}
