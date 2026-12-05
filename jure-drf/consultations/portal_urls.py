from django.urls import include, path
from rest_framework.routers import DefaultRouter

from consultations.views import (
    PortalCaseViewSet,
    PortalDashboardView,
    PortalDocumentsView,
)
from finance.views.portal_invoice_views import PortalInvoiceListView, PortalInvoicePdfView

router = DefaultRouter()
router.register("cases", PortalCaseViewSet, basename="portal-case")

urlpatterns = [
    path("dashboard/", PortalDashboardView.as_view(), name="portal-dashboard"),
    path("documents/", PortalDocumentsView.as_view(), name="portal-documents"),
    path("invoices/", PortalInvoiceListView.as_view(), name="portal-invoices"),
    path("invoices/<int:pk>/pdf/", PortalInvoicePdfView.as_view(), name="portal-invoice-pdf"),
    path("", include(router.urls)),
]
