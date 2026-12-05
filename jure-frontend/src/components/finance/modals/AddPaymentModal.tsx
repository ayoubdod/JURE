import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Loader2, X, Wallet, Banknote, Landmark, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMAD } from '@/utils/formatMAD';
import { addPayment, getCaseFinance, patchInvoiceStatus } from '@/services/finance/api';
import { normalizeCaseFinancePayload } from '@/utils/normalizeCaseFinance';
import { useToast } from '@/hooks/use-toast';
import { isAxiosError } from 'axios';
import { devError } from '@/utils/devLog';
import { useAppTranslation, localizeApiMessage } from '@/i18n';

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  caseId: number;
  invoices: API.FinanceCaseInvoice[];
  onSuccess?: () => void;
};

const LINKABLE = new Set(['DRAFT', 'SENT', 'PARTIALLY_PAID', 'OVERDUE']);

function linkableInvoices(invoices: API.FinanceCaseInvoice[]) {
  return invoices.filter((i) => LINKABLE.has(i.status));
}

export const AddPaymentModal: React.FC<Props> = ({ open, onOpenChange, caseId, invoices, onSuccess }) => {
  const { t, tf, lang, enumLabel } = useAppTranslation();
  const m = t.finance.modals.addPayment;
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [invoiceRows, setInvoiceRows] = useState<API.FinanceCaseInvoice[]>(() => linkableInvoices(invoices));
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<API.FinancePaymentMethod>('VIREMENT_BANCAIRE');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [invoiceId, setInvoiceId] = useState<string>('');
  const [notes, setNotes] = useState('');

  const invoiceRowLabel = (inv: API.FinanceCaseInvoice) => {
    const n = inv.number || inv.invoice_number || tf(m.invoiceFallback, { id: inv.id });
    const status = enumLabel('invoiceStatus', inv.status) || inv.status;
    return `${n} · ${status} · ${formatMAD(inv.amount_ttc, lang)}`;
  };

  const selectedInvoice = invoiceRows.find((inv) => String(inv.id) === invoiceId);

  useEffect(() => {
    setInvoiceRows(linkableInvoices(invoices));
  }, [invoices]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setInvoicesLoading(true);
    getCaseFinance(caseId)
      .then((res) => {
        if (cancelled) return;
        const normalized = normalizeCaseFinancePayload(res.data);
        setInvoiceRows(linkableInvoices(normalized.invoices ?? []));
      })
      .catch(() => {
        /* keep invoiceRows from parent sync */
      })
      .finally(() => {
        if (!cancelled) setInvoicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, caseId]);

  const refPlaceholder = useMemo(() => {
    if (method === 'CASH') return m.refCash;
    if (method === 'VIREMENT_BANCAIRE') return m.refTransfer;
    return m.refCheque;
  }, [method, m.refCash, m.refTransfer, m.refCheque]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amount.replace(',', '.'));
    if (Number.isNaN(amt) || amt <= 0) {
      toast({ title: m.invalidAmount, variant: 'destructive' });
      return;
    }
    setLoading(true);
    try {
      if (selectedInvoice?.status === 'DRAFT') {
        await patchInvoiceStatus(selectedInvoice.id, { status: 'SENT' });
      }
      await addPayment(caseId, {
        amount: amt,
        method,
        payment_date: paymentDate,
        reference: reference.trim() || undefined,
        invoice_id: invoiceId ? parseInt(invoiceId, 10) : undefined,
        notes: notes.trim() || undefined,
      });
      toast({ title: m.success });
      onSuccess?.();
      setAmount('');
      setReference('');
      setInvoiceId('');
      setNotes('');
      onOpenChange(false);
    } catch (err) {
      devError('addPayment', err);
      let msg = m.saveFailed;
      if (isAxiosError(err)) {
        const d = err.response?.data as Record<string, unknown> | undefined;
        if (d && typeof d === 'object' && !Array.isArray(d)) {
          const detail = d.detail;
          if (typeof detail === 'string') msg = detail;
          else if (Array.isArray(detail) && detail.length > 0) {
            const first = detail[0];
            msg = typeof first === 'string' ? first : String(first);
          } else {
            const first = Object.entries(d).find(([, v]) => v != null);
            if (first) {
              const v = first[1];
              msg = `${first[0]}: ${Array.isArray(v) ? String(v[0]) : String(v)}`;
            }
          }
        }
      }
      toast({ title: t.common.error, description: localizeApiMessage(msg, msg), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'sm:max-w-lg max-h-[85vh] overflow-hidden p-0 [&>button]:hidden',
          'border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950'
        )}
      >
        <div className="relative h-[100px] shrink-0 overflow-hidden bg-gradient-to-br from-[#5B3FA8] via-[#6D54B5] to-[#4B7BA8]">
          <div className="absolute inset-0 bg-gradient-to-t from-black/15 to-transparent" />
          <Button
            variant="ghost"
            size="icon"
            className="absolute end-3 top-3 z-10 h-9 w-9 rounded-full bg-white/15 text-white hover:bg-white/25"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            aria-label={t.common.close}
          >
            <X className="h-4 w-4" />
          </Button>
          <div className="relative flex items-center gap-3 px-6 pt-6 pb-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <Wallet className="h-5 w-5 text-white" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold tracking-tight text-white">{m.title}</DialogTitle>
              <DialogDescription className="text-sm text-white/90 mt-1">
                {m.description}
              </DialogDescription>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex max-h-[calc(85vh-100px)] flex-col overflow-y-auto px-6 py-5">
          <div className="mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-400">
              {m.amount}
            </p>
            <div className="mt-2 h-px w-full bg-slate-200 dark:bg-zinc-800" />
          </div>
          <div className="relative mb-4">
            <Input
              className="h-10 pe-14"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
            />
            <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px] text-slate-500">
              MAD
            </span>
          </div>

          <div className="mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-400">
              {m.method}
            </p>
            <div className="mt-2 h-px w-full bg-slate-200 dark:bg-zinc-800" />
          </div>
          <ToggleGroup
            type="single"
            value={method}
            onValueChange={(v) => v && setMethod(v as API.FinancePaymentMethod)}
            className="mb-4 grid w-full grid-cols-3 gap-2"
          >
            <ToggleGroupItem value="CASH" className="h-10 gap-1.5 text-xs">
              <Banknote className="h-3.5 w-3.5" aria-hidden />
              {t.finance.paymentMethods.CASH}
            </ToggleGroupItem>
            <ToggleGroupItem value="VIREMENT_BANCAIRE" className="h-10 gap-1.5 text-xs">
              <Landmark className="h-3.5 w-3.5" aria-hidden />
              {t.finance.paymentMethods.VIREMENT_BANCAIRE}
            </ToggleGroupItem>
            <ToggleGroupItem value="CHEQUE" className="h-10 gap-1.5 text-xs">
              <FileText className="h-3.5 w-3.5" aria-hidden />
              {t.finance.paymentMethods.CHEQUE}
            </ToggleGroupItem>
          </ToggleGroup>

          <div className="mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-400">
              {m.paymentDate}
            </p>
            <div className="mt-2 h-px w-full bg-slate-200 dark:bg-zinc-800" />
          </div>
          <Input
            className="mb-4 h-10"
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
          />

          <div className="mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-400">
              {m.reference}
            </p>
            <div className="mt-2 h-px w-full bg-slate-200 dark:bg-zinc-800" />
          </div>
          <Input
            className="mb-4 h-10"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={refPlaceholder}
          />

          <div className="mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-400">
              {m.linkedInvoice}
            </p>
            <div className="mt-2 h-px w-full bg-slate-200 dark:bg-zinc-800" />
          </div>
          <select
            className="mb-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white"
            value={invoiceId}
            disabled={invoicesLoading || loading}
            onChange={(e) => setInvoiceId(e.target.value)}
          >
            <option value="">
              {invoicesLoading
                ? m.loadingInvoices
                : invoiceRows.length === 0
                  ? m.noInvoices
                  : t.common.optional}
            </option>
            {invoiceRows.map((inv) => (
              <option key={inv.id} value={String(inv.id)}>
                {invoiceRowLabel(inv)}
              </option>
            ))}
          </select>
          {selectedInvoice?.status === 'DRAFT' ? (
            <p className="mb-4 text-[12px] leading-snug text-slate-500">{m.draftWillBeSent}</p>
          ) : (
            <div className="mb-4" />
          )}

          <div className="mb-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-zinc-400">
              {m.notes}
            </p>
            <div className="mt-2 h-px w-full bg-slate-200 dark:bg-zinc-800" />
          </div>
          <Textarea
            className="min-h-[72px] resize-none"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t.common.optional}
          />

          <DialogFooter className="mt-6 gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
              {t.common.cancel}
            </Button>
            <Button type="submit" className="bg-jure-600 hover:bg-jure-700" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
