from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import dashboard, reports, views

router = DefaultRouter()
router.register('scholarships/applications', views.StudentApplicationViewSet, basename='scholarship-applications')
router.register('scholarships/review/applications', views.StaffApplicationViewSet, basename='scholarship-review')
router.register('admin/cycles', views.CycleAdminViewSet, basename='admin-cycles')

urlpatterns = [
    path('scholarships/dashboard/', dashboard.DashboardView.as_view(), name='scholarship-dashboard'),
    path('scholarships/cycles/open/', views.OpenCycleListView.as_view(), name='open-cycles'),
    path('scholarships/cycles/', views.AllCycleListView.as_view(), name='all-cycles'),
    path('scholarships/documents/<int:doc_id>/download/', views.DocumentDownloadView.as_view(),
         name='scholarship-document-download'),
    path('scholarships/declarations/<int:declaration_id>/scan/', views.DeclarationScanDownloadView.as_view(),
         name='declaration-scan-download'),
    path('scholarships/declarations/<int:declaration_id>/receive/', views.DeclarationReceiveView.as_view(),
         name='declaration-receive'),
    path('scholarships/award-letters/<int:app_id>/', views.AwardLetterDownloadView.as_view(),
         name='award-letter-download'),
    path('reports/scholarships/', reports.ScholarshipSummaryView.as_view(), name='scholarship-summary'),
    path('reports/scholarships.csv', reports.ScholarshipExportView.as_view(), name='scholarship-export'),
    path('', include(router.urls)),
]
