import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAppTranslation, formatDate } from '@/i18n';
import { apiDownloadPortalInvoicePdf, apiListPortalInvoices, type PortalInvoice } from '@/services/portal/api';
import { Button } from '@/components/ui/button';
import { ClientPageHeader } from '@/components/client/ClientPageHeader';
import { formatMAD } from '@/utils/formatMAD';
import { filenameFromContentDisposition, triggerBlobDownload } from '@/utils/invoicePdf';

const ClientInvoicesPage = () => {
  const { t, tf, lang, enumLabel } = useAppTranslation();
  const cp = t.clientPortal;
  const [rows, setRows] = useState<PortalInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    apiListPortalInvoices()
      .then((res) => {
        if (!cancelled) setRows(res.data);
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const download = async (invoice: PortalInvoice) => {
    setDownloadingId(invoice.id);
    try {
      const res = await apiDownloadPortalInvoicePdf(invoice.id);
      const name = filenameFromContentDisposition(
        res.headers['content-disposition'] as string | undefined,
        `facture-${invoice.number}.pdf`,
      );
      triggerBlobDownload(res.data, name);
    } catch {
      setError(true);
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading) return <div className="h-40 animate-pulse rounded-xl bg-slate-200 dark:bg-zinc-800" />;

  if (error && rows.length === 0) {
    return (
      <div role="alert" className="py-6">
        <p className="text-sm text-[#2F2450] dark:text-slate-100">{cp.errors.loadFailed}</p>
        <Button
          type="button"
          className="mt-4 bg-[#64499D] text-white hover:bg-[#4D3680]"
          onClick={() => setAttempt((value) => value + 1)}
        >
          {cp.errors.retry}
        </Button>
      </div>
    );
  }

  const dateOpts = { day: 'numeric' as const, month: 'short' as const, year: 'numeric' as const };

  return (
    <div className="space-y-6">
      <ClientPageHeader title={cp.invoices.title} subtitle={cp.invoices.subtitle} />
      {rows.length === 0 ? (
        <p className="border-t border-[#E2E8F0] pt-4 text-[14px] text-[#64748B] dark:border-zinc-800">
          {cp.empty.noInvoices}
        </p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0] dark:divide-zinc-800 dark:border-zinc-800">
          {rows.map((invoice) => {
            const status = enumLabel('invoiceStatus', invoice.status) || invoice.status;
            const meta = [
              invoice.caseTitle,
              status,
              invoice.dueDate ? tf(cp.invoices.due, { date: formatDate(invoice.dueDate, lang, dateOpts) }) : null,
              invoice.sentAt ? tf(cp.invoices.sentOn, { date: formatDate(invoice.sentAt, lang, dateOpts) }) : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#0F172A] dark:text-slate-100">
                    {invoice.number}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{meta}</p>
                  <p className="mt-1 text-sm font-semibold tabular-nums text-[#0F172A] dark:text-slate-100">
                    {formatMAD(invoice.amountTtc, lang)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {invoice.caseId ? (
                    <Link
                      to={`/client/cases/${invoice.caseId}`}
                      className="text-sm text-slate-500 hover:text-[#64499D] hover:underline"
                    >
                      {invoice.caseReference}
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="text-sm font-medium text-[#64499D] hover:underline disabled:opacity-60"
                    disabled={downloadingId === invoice.id}
                    onClick={() => void download(invoice)}
                  >
                    {cp.common.download}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default ClientInvoicesPage;
