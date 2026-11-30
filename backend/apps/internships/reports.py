"""Internship reports for the Placement Office and the Administrator: a summary and a CSV export, for one year (of
the internship's start, ?year=) or all. Drafts are left out."""
from collections import Counter
from decimal import Decimal

from django.db.models import Count, Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import PLACEMENT_ROLES
from apps.accounts.permissions import has_role
from apps.documents.views import csv_response

from .choices import CLOSED, GRADE_SCALE
from .choices import InternshipStatus as S
from .models import Internship


def submitted(year=None):
    qs = Internship.objects.exclude(status=S.DRAFT)
    return qs.filter(start_date__year=year) if year else qs


def year_param(request):
    value = request.query_params.get('year', '')
    return int(value) if value.isdigit() else None


def summary(year=None):
    internships = submitted(year)
    counts = dict(internships.values_list('status').annotate(n=Count('pk')))
    by_department = (internships.values('student__department__name')
                     .annotate(submitted=Count('pk'), completed=Count('pk', filter=Q(status=S.COMPLETED)),
                               rejected=Count('pk', filter=Q(status=S.REJECTED)))
                     .order_by('student__department__name'))
    by_company = (internships.exclude(company=None).values('company__name').annotate(count=Count('pk'))
                  .order_by('-count', 'company__name')[:10])
    totals = [i.evaluation.total for i in internships.filter(status=S.COMPLETED).select_related('evaluation')]
    grades = Counter(next(letter for lowest, letter in GRADE_SCALE if total >= lowest) for total in totals)
    years = sorted({d.year for d in Internship.objects.exclude(start_date=None).dates('start_date', 'year')},
                   reverse=True)
    return {
        'year': year,
        'years': years,
        'generated_at': timezone.now(),
        'submitted': internships.count(),
        'in_progress': internships.exclude(status__in=CLOSED).count(),
        'completed': counts.get(S.COMPLETED, 0),
        'rejected': counts.get(S.REJECTED, 0),
        'average_total': f'{sum(totals, Decimal(0)) / len(totals):.1f}' if totals else None,  # like the marks
        'by_stage': [{'stage': value, 'label': label, 'count': counts.get(value, 0)}
                     for value, label in S.choices if value != S.DRAFT],
        'by_department': [{'department': row['student__department__name'] or 'No department',
                           'submitted': row['submitted'], 'completed': row['completed'], 'rejected': row['rejected']}
                          for row in by_department],
        'by_company': [{'company': row['company__name'], 'count': row['count']} for row in by_company],
        'grades': [{'grade': letter, 'count': grades[letter]} for _, letter in GRADE_SCALE if grades[letter]],
    }


class InternshipSummaryView(APIView):
    permission_classes = [has_role(*PLACEMENT_ROLES)]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(summary(year_param(request)))


COLUMNS = ['Internship ID', 'Student', 'Registration ID', 'Email', 'Department', 'Program', 'Company', 'Mode',
           'Start date', 'Weeks', 'Stage', 'Faculty Supervisor', 'Total (/100)', 'Grade']


class InternshipExportView(APIView):
    """The submitted internships as a CSV file (opens in Excel); it holds personal data, so Placement only."""

    permission_classes = [has_role(*PLACEMENT_ROLES)]

    @extend_schema(responses={(200, 'text/csv'): OpenApiTypes.STR})
    def get(self, request):
        year = year_param(request)
        internships = (submitted(year).select_related('student__department', 'program', 'company', 'supervisor',
                                                       'evaluation').order_by('start_date', 'pk'))
        rows = []
        for i in internships:
            evaluation = getattr(i, 'evaluation', None) if i.status == S.COMPLETED else None
            rows.append([i.reference, i.student.full_name, i.student.registration_id, i.student.email,
                         i.student.department.name if i.student.department else '',
                         i.program.name if i.program else '', i.company.name if i.company else '',
                         i.get_mode_display(), i.start_date or '', i.duration_weeks or '', i.get_status_display(),
                         i.supervisor.full_name if i.supervisor else '', evaluation.total if evaluation else '',
                         evaluation.grade if evaluation else ''])
        return csv_response(f'asims-internships-{year or "all"}.csv', COLUMNS, rows)
