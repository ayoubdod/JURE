import React from 'react';
import { AlertTriangle, Pencil, Trash2, FileDown, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatMAD } from '@/utils/formatMAD';
import { getCountdownDays, getCountdownStyle } from '@/utils/caseCardHelpers';
import { formatDate, useAppTranslation } from '@/i18n';
import { invoiceExonerationNote } from '@/components/finance/tva/TVAProgressBar';
import { SendInvoiceButton } from '@/components/finance/SendInvoiceButton';

type Inv = API.FinanceCaseInvoice;

const statusClass: Record<API.FinanceInvoiceStatus, string> = {
  DRAFT: 'bg-slate-500/15 text-slate-700',
  SENT: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  PARTIALLY_PAID: 'bg-amber-500/15 text-amber-800',
  PAID: 'bg-emerald-500/15 text-emerald-700',
  OVERDUE: 'bg-red-500/15 text-red-700',
  CANCELLED: 'bg-slate-500/10 text-slate-500 line-through',
};

type Props = {
  invoice: Inv;
  onPdf?: (inv: Inv) => void;
  onPreviewPdf?: (inv: Inv) => void;
  onEdit?: (inv: Inv) => void;
  onDelete?: (inv: Inv) => void;
  onSent?: () => void;
};

export const InvoiceCard: React.FC<Props> = ({ invoice, onPdf, onPreviewPdf, onEdit, onDelete, onSent }) => {
  const { t, tf, lang, enumLabel } = useAppTranslation();
  const ct = t.finance.caseTab;
  const tvaExempt = invoice.tva_applicable === false;
  const exonerationLine = invoiceExonerationNote(invoice, ct.tvaExemptNote);
  const due = invoice.due_date;
  const days = due ? getCountdownDays(due) : null;
  const style = days != null ? (days < 0 ? 'critical' : getCountdownStyle(days)) : 'normal';
  const dateOpts = { month: 'short' as const, day: 'numeric' as const, year: 'numeric' as const };

  const dueLine = () => {
    if (!due) return '—';
    const label = formatDate(due, lang, dateOpts);
    if (days == null) return label;
    if (days < 0) return <span className="text-red-600 dark:text-red-400 font-semibold">{tf(ct.overdueDue, { date: label })}</span>;
    if (days <= 3)
      return (
        <span className="text-red-600 dark:text-red-400 font-semibold">
          {tf(ct.dueDays, { date: label, n: days })}
        </span>
      );
    if (days <= 14)
      return (
        <span className="text-amber-600 dark:text-amber-400">
          <AlertTriangle className="me-1 inline h-3.5 w-3.5" />
          {tf(ct.dueDays, { date: label, n: days })}
        </span>
      );
    return tf(ct.dueInDays, { date: label, n: days });
  };

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="font-mono text-[13px] text-slate-600 dark:text-slate-400">{invoice.number}</span>
          <span
            className={cn(
              'ms-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase',
              statusClass[invoice.status]
            )}
          >
            {enumLabel('invoiceStatus', invoice.status) || invoice.status}
          </span>
        </div>
        <div className="flex gap-1">
          <SendInvoiceButton
            invoiceId={invoice.id}
            status={invoice.status}
            alreadySent={Boolean(invoice.shared_with_client)}
            onSent={() => onSent?.()}
          />
          {onPdf ? (
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={() => onPdf(invoice)}>
              <FileDown className="h-3.5 w-3.5" />
              PDF
            </Button>
          ) : null}
          {onPreviewPdf ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 px-2 text-xs"
              title={t.finance.previewPdf}
              onClick={() => onPreviewPdf(invoice)}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {onEdit ? (
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => onEdit(invoice)}>
              <Pencil className="h-4 w-4" />
            </Button>
          ) : null}
          {onDelete ? (
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-red-600" onClick={() => onDelete(invoice)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
      <div className="mt-2 space-y-1 text-[13px] text-slate-700 dark:text-slate-300">
        <p>{t.finance.columns.amountHt}: {formatMAD(invoice.amount_ht, lang)}</p>
        <p>
          {tvaExempt ? t.finance.columns.tva : ct.tva20}: {formatMAD(invoice.tva, lang)}
        </p>
        {exonerationLine ? (
          <p className="text-[11px] italic leading-snug text-[#94a3b8]">{exonerationLine}</p>
        ) : null}
        {(invoice.items ?? []).length > 0 ? (
          <ul className="space-y-1 border-t border-slate-100 pt-2 text-[12px] dark:border-slate-800">
            {invoice.items!.map((item) => (
              <li key={item.id} className="flex justify-between gap-2">
                <span className="min-w-0 truncate text-slate-600 dark:text-slate-400">{item.description}</span>
                <span className="shrink-0 tabular-nums">{formatMAD(item.amount, lang)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="font-semibold text-slate-900 dark:text-white">{ct.ttcLabel}: {formatMAD(invoice.amount_ttc, lang)}</p>
        <p
          className={cn(
            'text-[12px]',
            style === 'critical' && 'text-red-600',
            style === 'warning' && 'text-amber-600'
          )}
        >
          {ct.dueLabel}: {dueLine()}
        </p>
      </div>
    </div>
  );
};
