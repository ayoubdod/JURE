"""Publish an invoice on the client portal and email the PDF in one action."""

from __future__ import annotations

import logging

from django.core.mail import EmailMultiAlternatives
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from core.email_context import absolute_frontend_url, company_name, email_brand_context
from finance.models import Invoice
from finance.services.invoice_pdf import build_invoice_pdf
from notifications.constants import NotificationPriority, NotificationType
from notifications.services.notification_service import create_notification

logger = logging.getLogger(__name__)

PORTAL_INVOICES_PATH = '/client/invoices'


class InvoiceDeliveryError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def _client_user(invoice: Invoice):
    case = invoice.case
    if case is not None and getattr(case, 'client_id', None):
        return case.client
    profile = getattr(invoice, 'client', None)
    if profile is not None and getattr(profile, 'user_id', None):
        return profile.user
    return None


def _load_invoice(invoice_id: int) -> Invoice:
    return (
        Invoice.objects.select_related('cabinet', 'case', 'case__client', 'client__user', 'fee')
        .prefetch_related('items')
        .get(pk=invoice_id)
    )


def _safe_filename(invoice_number: str) -> str:
    safe = ''.join(c if c.isalnum() or c in '-_' else '_' for c in (invoice_number or 'facture'))
    return f'facture-{safe}.pdf'


def _send_invoice_email(invoice: Invoice, recipient) -> None:
    firm = (getattr(invoice.cabinet, 'trade_name', None) or company_name() or 'Jure').strip()
    number = invoice.invoice_number
    amount = f'{invoice.amount_ttc:.2f} MAD'
    case = invoice.case
    matter = f'{case.reference} — {case.title}' if case is not None else ''
    first_name = (getattr(recipient, 'first_name', '') or '').strip()
    greeting = first_name or 'Bonjour'
    due = invoice.due_date.isoformat() if invoice.due_date else '—'
    portal_url = absolute_frontend_url(PORTAL_INVOICES_PATH)
    subject = f'[{firm}] Facture {number}'
    intro = (
        f'{greeting}, {firm} vous adresse la facture {number} '
        f'({amount} TTC) pour le dossier {matter}.'
    )
    ctx = email_brand_context(
        email_lang='fr',
        email_title=f'Facture {number}',
        preheader=f'{firm} vous a envoyé la facture {number}.',
        firm_name=firm,
        intro=intro,
        invoice_number=number,
        amount_ttc=amount,
        matter=matter,
        due_date=due,
        cta_url=portal_url,
        cta_label='Voir la facture sur le portail',
    )
    from django.template.loader import render_to_string

    html = render_to_string('emails/finance/invoice_sent.html', ctx)
    text = render_to_string('emails/finance/invoice_sent.txt', ctx)
    pdf = build_invoice_pdf(invoice)
    from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', 'webmaster@localhost')
    msg = EmailMultiAlternatives(
        subject=subject,
        body=text,
        from_email=from_email,
        to=[recipient.email],
    )
    msg.attach_alternative(html, 'text/html')
    msg.attach(_safe_filename(number), pdf, 'application/pdf')
    msg.send(fail_silently=False)


@transaction.atomic
def _publish_invoice(invoice: Invoice, actor) -> Invoice:
    from finance.services.audit_service import log_finance_action
    from finance.services.case_finance_service import sync_invoice_status_from_payments

    previous_status = invoice.status
    if invoice.status == Invoice.Status.DRAFT:
        invoice.status = Invoice.Status.SENT
    invoice.shared_with_client = True
    invoice.sent_to_client_at = timezone.now()
    invoice.save()
    if previous_status == Invoice.Status.DRAFT:
        sync_invoice_status_from_payments(invoice)
    invoice = _load_invoice(invoice.pk)
    recipient = _client_user(invoice)
    firm = (getattr(invoice.cabinet, 'trade_name', None) or 'Votre cabinet').strip()
    create_notification(
        recipient_id=recipient.id,
        notification_type=NotificationType.INVOICE_SHARED,
        title=f'Facture {invoice.invoice_number}',
        message=(
            f'{firm} vous a envoyé la facture {invoice.invoice_number} '
            f'({invoice.amount_ttc:.2f} MAD TTC) pour le dossier {invoice.case.reference}.'
        ),
        priority=NotificationPriority.HIGH,
        related_case_id=invoice.case_id,
        related_user_id=getattr(actor, 'id', None),
        action_url=PORTAL_INVOICES_PATH,
        send_email=False,
    )
    log_finance_action(
        cabinet=invoice.cabinet,
        kind='finance_invoice_sent_to_client',
        message=f'Invoice {invoice.invoice_number} sent to client',
        user=actor if getattr(actor, 'is_authenticated', False) else None,
        entity_type='Invoice',
        entity_id=invoice.id,
        previous_value={'status': previous_status, 'shared_with_client': False},
        new_value={
            'status': invoice.status,
            'shared_with_client': True,
            'sent_to': recipient.email,
        },
    )
    return invoice


def send_invoice_to_client(invoice: Invoice, actor) -> tuple[Invoice, bool]:
    """
    Share the invoice on the client portal and email the PDF.

    Returns (invoice, email_sent). Portal publication is kept even if SMTP fails.
    """
    if invoice.status == Invoice.Status.CANCELLED:
        raise InvoiceDeliveryError('Cannot send a cancelled invoice.')
    recipient = _client_user(invoice)
    if recipient is None:
        raise InvoiceDeliveryError('This matter has no client to notify.')
    email = (getattr(recipient, 'email', None) or '').strip()
    if not email:
        raise InvoiceDeliveryError('Client has no email address.')

    published = _publish_invoice(invoice, actor)
    try:
        _send_invoice_email(published, recipient)
    except Exception:
        logger.exception('Invoice %s email failed', published.pk)
        return published, False
    return published, True
