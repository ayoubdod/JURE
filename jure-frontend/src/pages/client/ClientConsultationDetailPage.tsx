import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatDateTime, useAppTranslation } from '@/i18n';
import {
  apiAddConsultationComment,
  apiGetConsultation,
  apiUploadConsultationAttachment,
  type ConsultationDetail,
  type ConsultationStatus,
} from '@/services/consultations/api';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ConsultationStatusBadge } from '@/components/client/ConsultationStatusBadge';
import { ClientPageHeader } from '@/components/client/ClientPageHeader';
import { useToast } from '@/hooks/use-toast';
import { fetchAuthenticatedMediaBlob } from '@/lib/authenticatedMedia';

const ClientConsultationDetailPage = () => {
  const { consultationId } = useParams();
  const { t, tf, lang } = useAppTranslation();
  const cp = t.clientPortal;
  const navigate = useNavigate();
  const { toast } = useToast();
  const [data, setData] = useState<ConsultationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);

  const reload = () => {
    if (!consultationId) return;
    return apiGetConsultation(consultationId)
      .then((res) => setData(res.data))
      .catch(() => setError(true));
  };

  useEffect(() => {
    setLoading(true);
    reload()?.finally(() => setLoading(false));
  }, [consultationId]);

  const sendComment = async () => {
    if (!consultationId || !comment.trim()) return;
    setSending(true);
    try {
      await apiAddConsultationComment(consultationId, comment.trim(), 'CLIENT');
      setComment('');
      await reload();
    } catch {
      toast({ title: cp.errors.submitFailed, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const uploadDocument = async (file: File | null) => {
    if (!consultationId || !file) return;
    setUploading(true);
    try {
      await apiUploadConsultationAttachment(consultationId, file);
      await reload();
    } catch {
      toast({ title: cp.errors.submitFailed, variant: 'destructive' });
    } finally {
      setUploading(false);
    }
  };

  const downloadAttachment = async (url: string, name: string) => {
    try {
      const blob = await fetchAuthenticatedMediaBlob(url);
      const objectUrl = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = objectUrl;
      a.download = name || 'attachment';
      window.document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2_000);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  if (loading) return <div className="h-48 animate-pulse rounded-xl bg-slate-200" />;
  if (error || !data) {
    return <p className="text-sm text-rose-600">{cp.errors.loadFailed}</p>;
  }

  const chatReady = Boolean(data.chatAvailable && data.conversationId);
  const appointment = data.appointment;
  const place = [appointment?.address, appointment?.city].filter(Boolean).join(', ');
  const needsInfo = data.status === 'NEEDS_INFORMATION';
  const statusKey = appointment ? 'SCHEDULED' : data.status;
  const statusForBadge = (appointment ? 'CONFIRMED' : data.status) as ConsultationStatus;

  return (
    <div className="space-y-8">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ms-2 mb-2">
          <Link to="/client/consultations">{cp.common.back}</Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <ClientPageHeader
              title={data.subject}
              subtitle={`${data.reference} · ${new Date(data.createdAt).toLocaleString()}`}
            />
          </div>
          <ConsultationStatusBadge
            quiet
            status={statusForBadge}
            label={cp.status[statusKey] || data.status}
          />
        </div>
      </div>

      {needsInfo ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-5 dark:border-amber-900 dark:bg-amber-950/40">
          <p className="font-medium text-amber-950 dark:text-amber-100">{cp.detail.needsInfoTitle}</p>
          <p className="mt-1 text-sm text-amber-900/80 dark:text-amber-200/80">
            {cp.detail.needsInfoBody}
          </p>
          <div className="mt-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#64499D]">
              <input
                type="file"
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void uploadDocument(file);
                }}
              />
              {uploading ? cp.detail.uploading : cp.detail.uploadDocuments}
            </label>
          </div>
        </div>
      ) : null}

      {data.status === 'CONFIRMED' && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-5 dark:border-emerald-900 dark:bg-emerald-950/40">
          <p className="font-medium text-emerald-900 dark:text-emerald-100">
            {cp.detail.confirmedTitle}
          </p>
          <p className="mt-1 text-sm text-emerald-800/80 dark:text-emerald-200/80">
            {cp.detail.confirmedBody}
          </p>
          {chatReady && (
            <Button
              className="mt-4 bg-[#64499D] hover:bg-[#553d86]"
              onClick={() =>
                navigate(`/client/messages?selected=${data.conversationId}`)
              }
            >
              {cp.detail.joinChat}
            </Button>
          )}
        </div>
      )}

      {appointment ? (
        <section className="rounded-xl border border-[#64499D]/20 bg-[#F7F4FF] p-5 dark:border-jure-800 dark:bg-jure-950/40">
          <h2 className="text-lg font-medium text-[#2F2450] dark:text-slate-100">
            {cp.detail.appointmentTitle}
          </h2>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase text-slate-400">{cp.detail.when}</dt>
              <dd className="mt-1 text-sm font-medium">
                {formatDateTime(appointment.consultationDate, lang)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-400">{cp.form.format}</dt>
              <dd className="mt-1 text-sm">
                {cp.formats[appointment.format] || appointment.format || '—'}
              </dd>
            </div>
            {appointment.durationMinutes ? (
              <div>
                <dt className="text-xs uppercase text-slate-400">{cp.detail.duration}</dt>
                <dd className="mt-1 text-sm">
                  {tf(cp.detail.durationMinutes, { count: String(appointment.durationMinutes) })}
                </dd>
              </div>
            ) : null}
            {place ? (
              <div>
                <dt className="text-xs uppercase text-slate-400">{cp.detail.place}</dt>
                <dd className="mt-1 text-sm">{place}</dd>
              </div>
            ) : null}
            {appointment.phoneNumber ? (
              <div>
                <dt className="text-xs uppercase text-slate-400">{cp.profile.phone}</dt>
                <dd className="mt-1 text-sm">{appointment.phoneNumber}</dd>
              </div>
            ) : null}
            {appointment.videoLink ? (
              <div className="sm:col-span-2">
                <dt className="text-xs uppercase text-slate-400">{cp.detail.videoLink}</dt>
                <dd className="mt-1">
                  <a
                    href={appointment.videoLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium text-[#64499D] hover:underline"
                  >
                    {cp.detail.joinVideo}
                  </a>
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-900">
        <div>
          <p className="text-xs uppercase text-slate-400">{cp.form.legalArea}</p>
          <p className="mt-1">{cp.legalAreas[data.legalArea] || data.legalArea}</p>
        </div>
        <div>
          <p className="text-xs uppercase text-slate-400">{cp.form.format}</p>
          <p className="mt-1">{cp.formats[data.preferredFormat] || data.preferredFormat}</p>
        </div>
        <div>
          <p className="text-xs uppercase text-slate-400">{cp.detail.lawyer}</p>
          <p className="mt-1">{data.assignedLawyer?.fullName || '—'}</p>
        </div>
        <div>
          <p className="text-xs uppercase text-slate-400">{cp.form.relatedCase}</p>
          <p className="mt-1">
            {data.relatedCaseTitle
              ? `${data.relatedCaseTitle}`
              : cp.form.noRelatedCase}
          </p>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-medium">{cp.form.description}</h2>
        <p className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed dark:border-zinc-800 dark:bg-zinc-900">
          {data.description}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">{cp.detail.timeline}</h2>
        <ol className="relative space-y-4 border-s border-slate-200 ps-6 dark:border-zinc-700">
          {data.events.map((ev) => (
            <li key={ev.id} className="relative">
              <span className="absolute -start-[1.55rem] top-1.5 h-2.5 w-2.5 rounded-full bg-[#64499D]" />
              <p className="text-sm font-medium">
                {cp.events[ev.event_type] || ev.event_type}
                {ev.actorName ? ` — ${ev.actorName}` : ''}
              </p>
              <p className="text-xs text-slate-400">
                {new Date(ev.created).toLocaleString()}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">{cp.detail.comments}</h2>
        {data.comments.length === 0 ? (
          <p className="text-sm text-slate-500">{cp.empty.noComments}</p>
        ) : (
          <ul className="space-y-3">
            {data.comments.map((c) => (
              <li
                key={c.id}
                className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <blockquote className="text-sm leading-relaxed">“{c.content}”</blockquote>
                <p className="mt-2 text-xs text-slate-400">
                  {c.authorName} · {new Date(c.created).toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-2">
          <Textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={cp.detail.commentPlaceholder}
          />
          <Button
            size="sm"
            disabled={sending || !comment.trim()}
            onClick={sendComment}
            className="bg-[#64499D] hover:bg-[#553d86]"
          >
            {cp.detail.sendComment}
          </Button>
        </div>
      </section>

      {data.attachments?.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-medium">{cp.form.documents}</h2>
          <ul className="divide-y rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {data.attachments.map((att) => (
              <li key={att.id} className="flex justify-between gap-3 px-4 py-3 text-sm">
                <span>{att.name}</span>
                {att.url && (
                  <button
                    type="button"
                    onClick={() => downloadAttachment(att.url, att.name)}
                    className="text-[#64499D] hover:underline"
                  >
                    {cp.common.download}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {chatReady && data.status !== 'CONFIRMED' && (
        <Button
          className="bg-[#64499D] hover:bg-[#553d86]"
          onClick={() => navigate(`/client/messages?selected=${data.conversationId}`)}
        >
          {cp.detail.joinChat}
        </Button>
      )}
    </div>
  );
};

export default ClientConsultationDetailPage;
