import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAppTranslation, formatDate } from '@/i18n';
import { apiListPortalDocuments, type PortalDocument } from '@/services/portal/api';
import { Button } from '@/components/ui/button';
import { ClientPageHeader } from '@/components/client/ClientPageHeader';
import { fetchAuthenticatedMediaBlob } from '@/lib/authenticatedMedia';

function formatBytes(size: number | null | undefined): string {
  if (size == null || size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

const ClientDocumentsPage = () => {
  const { t, lang } = useAppTranslation();
  const cp = t.clientPortal;
  const [docs, setDocs] = useState<PortalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    apiListPortalDocuments()
      .then((res) => {
        if (!cancelled) setDocs(res.data);
      })
      .catch(() => {
        if (!cancelled) {
          setDocs([]);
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

  const download = async (doc: PortalDocument) => {
    if (!doc.url) return;
    try {
      const blob = await fetchAuthenticatedMediaBlob(doc.url);
      const objectUrl = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = objectUrl;
      a.download = doc.name || 'document';
      window.document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2_000);
    } catch {
      window.open(doc.url, '_blank', 'noopener,noreferrer');
    }
  };

  if (loading) return <div className="h-40 animate-pulse rounded-xl bg-slate-200 dark:bg-zinc-800" />;

  if (error) {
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

  return (
    <div className="space-y-6">
      <ClientPageHeader title={cp.documents.title} subtitle={cp.documents.subtitle} />
      {docs.length === 0 ? (
        <p className="border-t border-[#E2E8F0] pt-4 text-[14px] text-[#64748B] dark:border-zinc-800">
          {cp.empty.noDocuments}
        </p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0] dark:divide-zinc-800 dark:border-zinc-800">
          {docs.map((d) => {
            const meta = [
              d.caseTitle,
              d.type || null,
              formatBytes(d.size) || null,
              d.uploadedBy || null,
              formatDate(d.date, lang, { day: 'numeric', month: 'short', year: 'numeric' }),
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <li
                key={`${d.caseId}-${d.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#0F172A] dark:text-slate-100">
                    {d.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{meta}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Link
                    to={`/client/cases/${d.caseId}`}
                    className="text-sm text-slate-500 hover:text-[#64499D] hover:underline"
                  >
                    {d.caseReference}
                  </Link>
                  {d.url ? (
                    <button
                      type="button"
                      onClick={() => void download(d)}
                      className="text-sm font-medium text-[#64499D] hover:underline"
                    >
                      {cp.common.download}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button asChild variant="outline" size="sm">
        <Link to="/client/cases">{cp.cases.title}</Link>
      </Button>
    </div>
  );
};

export default ClientDocumentsPage;
