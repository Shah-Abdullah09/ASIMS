"""Which submitted internship requests each staff role can see: one rule for the list, the request page and its
files, so a role never reaches a file of a request it cannot open."""
from apps.accounts.models import PLACEMENT_ROLES, Role

from .choices import InternshipStatus
from .models import Internship

STAFF_ROLES = (*PLACEMENT_ROLES, Role.DIC, Role.FACULTY_SUPERVISOR)


def visible_internships(user):
    """Placement Office and Administrator: every submitted request. DIC: those of its own department. Faculty
    Supervisor: the internships assigned to them."""
    requests = Internship.objects.exclude(status=InternshipStatus.DRAFT)
    if user.role in PLACEMENT_ROLES:
        return requests
    if user.role == Role.DIC and user.department_id:
        return requests.filter(student__department_id=user.department_id)
    if user.role == Role.FACULTY_SUPERVISOR:
        return requests.filter(supervisor=user)
    return requests.none()


def can_open(user, internship):
    """The student who made the request, or staff who can see it."""
    return internship.student_id == user.pk or visible_internships(user).filter(pk=internship.pk).exists()
