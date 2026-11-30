from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import dashboard, reports, views

router = DefaultRouter()
router.register('internships/requests', views.StudentInternshipViewSet, basename='internship-requests')
router.register('internships/review/requests', views.StaffInternshipViewSet, basename='internship-review')
router.register('internships/companies', views.CompanyViewSet, basename='internship-companies')
router.register('admin/internship-deadlines', views.FinalDeadlineViewSet, basename='admin-internship-deadlines')

urlpatterns = [
    path('internships/supervisors/', views.SupervisorListView.as_view(), name='internship-supervisors'),
    path('internships/letters/<int:internship_id>/', views.LetterDownloadView.as_view(), name='internship-letter'),
    path('internships/documents/<int:doc_id>/', views.DocumentDownloadView.as_view(), name='internship-document'),
    path('internships/summary/<int:internship_id>/', views.SummaryDownloadView.as_view(), name='internship-summary'),
    path('internships/forms/<int:internship_id>/<str:form>/', views.FormDownloadView.as_view(), name='internship-form'),
    path('internships/blank-forms/<str:form>/', views.BlankFormView.as_view(), name='internship-blank-form'),
    path('internships/dashboard/', dashboard.DashboardView.as_view(), name='internship-dashboard'),
    path('reports/internships/', reports.InternshipSummaryView.as_view(), name='internship-summary-report'),
    path('reports/internships.csv', reports.InternshipExportView.as_view(), name='internship-export'),
    path('', include(router.urls)),
]
