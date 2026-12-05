"""Client portal: invoices explicitly sent by the firm."""

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from consultations.permissions import IsPortalClient
from core.utils import get_user_cabinet
from finance.models import Invoice
from finance.views.case_invoice_views import _invoice_pdf_http_response


def _portal_invoices(user):
    qs = (
        Invoice.objects.filter(case__client=user, shared_with_client=True)
        .exclude(status=Invoice.Status.CANCELLED)
        .select_related('case', 'cabinet', 'client__user')
        .order_by('-sent_to_client_at', '-id')
    )
    cabinet = get_user_cabinet(user)
    if cabinet:
        qs = qs.filter(case__cabinet=cabinet)
    return qs


def _portal_invoice_payload(inv: Invoice) -> dict:
    case = inv.case
    return {
        'id': inv.id,
        'number': inv.invoice_number,
        'status': inv.status,
        'amountHt': float(inv.amount_ht or 0),
        'tva': float(inv.tva_amount or 0),
        'amountTtc': float(inv.amount_ttc or 0),
        'currency': inv.currency or 'MAD',
        'issueDate': inv.issued_date.isoformat() if inv.issued_date else None,
        'dueDate': inv.due_date.isoformat() if inv.due_date else None,
        'sentAt': inv.sent_to_client_at.isoformat() if inv.sent_to_client_at else None,
        'caseId': case.id if case else None,
        'caseReference': case.reference if case else '',
        'caseTitle': case.title if case else '',
        'firmName': inv.cabinet.trade_name if inv.cabinet_id else None,
    }


class PortalInvoiceListView(APIView):
    permission_classes = [IsAuthenticated, IsPortalClient]

    def get(self, request):
        rows = [_portal_invoice_payload(inv) for inv in _portal_invoices(request.user)[:200]]
        return Response(rows)


class PortalInvoicePdfView(APIView):
    permission_classes = [IsAuthenticated, IsPortalClient]

    def get(self, request, pk):
        inv = (
            _portal_invoices(request.user)
            .select_related('cabinet', 'case', 'client__user', 'fee')
            .prefetch_related('items')
            .filter(pk=pk)
            .first()
        )
        if inv is None:
            return Response({'detail': 'Not found.'}, status=404)
        return _invoice_pdf_http_response(inv)
