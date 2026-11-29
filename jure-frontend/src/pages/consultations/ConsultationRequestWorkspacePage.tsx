'use client';

import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LayoutDashboard, Mail, MessageSquare, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import CaseWorkspaceHeader from '@/components/case/workspace/shell/CaseWorkspaceHeader';
import CaseWorkspaceSkeleton from '@/components/case/workspace/shell/CaseWorkspaceSkeleton';
import ScheduleConsultationDialog from '@/components/case/workspace/consultation-request/ScheduleConsultationDialog';
import WorkspaceOriginBadge from '@/components/case/workspace/WorkspaceOriginBadge';
import { ConsultationStatusBadge } from '@/components/client/ConsultationStatusBadge';
import { useToast } from '@/hooks/use-toast';
import { useAppTranslation } from '@/i18n';
import { caseWorkspacePath } from '@/lib/caseRoutes';
import { fetchAuthenticatedMediaBlob } from '@/lib/authenticatedMedia';
import { apiGetCabinetMembers } from '@/services/cabinet-member/api';
import {
  apiAddConsultationComment,
  apiAssignConsultationLawyer,
  apiConfirmConsultation,
  apiDeclineConsultation,
  apiGetConsultation,
  apiSetConsultationStatus,
  apiUpdateConsultationPriority,
  type ConsultationDetail,
  type ConsultationStatus,
} from '@/services/consultations/api';
import { OverviewCard } from '@/components/case/workspace/shell/OverviewCards';

const STATUSES: ConsultationStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'NEEDS_INFORMATION',
  'ASSIGNED',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'DECLINED',
];

export default function ConsultationRequestWorkspacePage() {
  const { requestId = '' } = useParams<{ requestId: string }>();
  const navigate = useNavigate();
  const { t } = useAppTranslation();
  const cp = t.clientPortal;
  const admin = cp.admin;
  const copy = t.cases.workspaces.consultation;
  const unified = copy.unified;
  const { toast } = useToast();

  const [data, setData] = useState<ConsultationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lawyers, setLawyers] = useState<API.CabinetMember[]>([]);
  const [lawyerId, setLawyerId] = useState('');
  const [status, setStatus] = useState('');
  const [clientComment, setClientComment] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const reload = useCallback(async () => {
    if (!requestId) return;
    const res = await apiGetConsultation(requestId);
    setData(res.data);
    setStatus(res.data.status);
    if (res.data.assignedLawyer?.id) setLawyerId(String(res.data.assignedLawyer.id));
  }, [requestId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    Promise.all([
      reload(),
      apiGetCabinetMembers().then((res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        setLawyers(
          list.filter((m) =>
            ['OWNER', 'ADMIN', 'MANAGER', 'LAWYER'].includes(String(m.role || '')),
          ),
        );
      }),
    ])
      .catch(() => {
        if (!cancelled) setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch {
      toast({ title: cp.errors.submitFailed, variant: 'destructive' });
    } finally {
      setBusy(false);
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

  if (loading) return <CaseWorkspaceSkeleton />;
  if (notFound || !data) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-destructive">{cp.errors.loadFailed}</p>
        <Button asChild variant="outline">
          <Link to="/dashboard/cases/consultations">{copy.detail.back}</Link>
        </Button>
      </div>
    );
  }

  const caseLinked = Boolean(data.consultationCaseId);
  const canConfirm = Boolean(data.assignedLawyer) &&
    !['DECLINED', 'COMPLETED'].includes(data.status);
  const canSchedule = data.status === 'CONFIRMED' && !caseLinked;
  const canUpdateAppointment = data.status === 'CONFIRMED' && caseLinked;
  const chatReady = Boolean(data.chatAvailable && data.conversationId);

  const openLinkedCase = () => {
    if (!data.consultationCaseId) return;
    navigate(
      caseWorkspacePath({
        id: data.consultationCaseId,
        title: data.subject,
        reference: data.consultationCaseReference || data.reference,
        caseType: 'CONSULTATION',
      }),
    );
  };

  const primaryCta = canUpdateAppointment
    ? {
        label: unified.openScheduledCase,
        onClick: openLinkedCase,
      }
    : canSchedule
      ? {
          label: unified.scheduleAppointment,
          onClick: () => setScheduleOpen(true),
        }
      : canConfirm && data.status !== 'CONFIRMED'
        ? {
            label: unified.confirmRequest,
            onClick: () =>
              void run(async () => {
                await apiConfirmConsultation(data.id);
                toast({ title: cp.status.CONFIRMED });
              }),
          }
        : chatReady
          ? {
              label: admin.openChat,
              onClick: () =>
                navigate(`/dashboard/conversations?selected=${data.conversationId}`),
            }
          : null;

  const moreItems = [
    ...(chatReady
      ? [
          {
            key: 'chat',
            label: admin.openChat,
            icon: <MessageSquare className="h-4 w-4" />,
            onClick: () =>
              navigate(`/dashboard/conversations?selected=${data.conversationId}`),
          },
        ]
      : []),
    ...(canUpdateAppointment
      ? [
          {
            key: 'update-appointment',
            label: unified.updateAppointment,
            onClick: () => setScheduleOpen(true),
          },
        ]
      : []),
    {
      key: 'decline',
      label: admin.decline,
      destructive: true,
      onClick: () => void run(() => apiDeclineConsultation(data.id)),
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-transparent">
      <CaseWorkspaceHeader
        listPath="/dashboard/cases/consultations"
        backLabel={copy.detail.back}
        status={data.status}
        priorityLabel={data.priority}
        title={data.subject}
        reference={data.reference}
        metaItems={[
          {
            id: 'client',
            label: copy.detail.clientLabel,
            icon: User,
            value: data.client.fullName,
          },
          ...(data.assignedLawyer
            ? [
                {
                  id: 'lawyer',
                  label: copy.detail.primaryAttorney,
                  icon: User,
                  value: data.assignedLawyer.fullName,
                },
              ]
            : []),
          {
            id: 'origin',
            label: unified.originLabel,
            icon: Mail,
            value: (
              <WorkspaceOriginBadge origin="portal" label={unified.originPortal} />
            ),
          },
        ]}
        primaryCta={primaryCta}
        newItems={[]}
        moreItems={moreItems}
        newMenuLabel={t.cases.workspaces.shell.newMenu}
      />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="shrink-0 border-b border-slate-200/80 px-3 py-3 lg:w-56 lg:border-b-0 lg:border-e dark:border-zinc-800">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            {unified.requestDetailNav}
          </p>
          <div className="inline-flex items-center gap-2 rounded-md bg-[#F7F4FF] px-2.5 py-2 text-[13px] font-medium text-[#64499D]">
            <LayoutDashboard className="h-4 w-4" />
            {t.cases.workspaces.shell.groups.overview}
          </div>
          <p className="mt-4 text-[12px] leading-relaxed text-slate-500">
            {unified.scheduleHint}
          </p>
        </aside>

        <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5 lg:px-6">
          <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
            <div className="space-y-4">
              {data.status === 'CONFIRMED' ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
                  <p className="font-medium text-emerald-900 dark:text-emerald-100">
                    {cp.status.CONFIRMED}
                  </p>
                  <p className="mt-1 text-sm text-emerald-800/80 dark:text-emerald-200/80">
                    {unified.confirmChatHint}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {chatReady ? (
                      <Button
                        className="bg-[#64499D] hover:bg-[#553d86]"
                        onClick={() =>
                          navigate(`/dashboard/conversations?selected=${data.conversationId}`)
                        }
                      >
                        {admin.openChat}
                      </Button>
                    ) : null}
                    {canSchedule ? (
                      <Button variant="outline" onClick={() => setScheduleOpen(true)}>
                        {unified.scheduleAppointment}
                      </Button>
                    ) : null}
                    {canUpdateAppointment ? (
                      <>
                        <Button variant="outline" onClick={openLinkedCase}>
                          {unified.openScheduledCase}
                        </Button>
                        <Button variant="outline" onClick={() => setScheduleOpen(true)}>
                          {unified.updateAppointment}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <OverviewCard title={admin.clientSection}>
                <p className="font-medium">{data.client.fullName}</p>
                <p className="text-sm text-muted-foreground">{data.client.email}</p>
              </OverviewCard>

              <OverviewCard title={admin.requestSection}>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                      {cp.form.legalArea}
                    </dt>
                    <dd className="mt-0.5">
                      {cp.legalAreas[data.legalArea] || data.legalArea}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                      {cp.form.format}
                    </dt>
                    <dd className="mt-0.5">
                      {cp.formats[data.preferredFormat] || data.preferredFormat}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                      {unified.preferredDatetime}
                    </dt>
                    <dd className="mt-0.5">{data.preferredDatetime || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                      {admin.priority}
                    </dt>
                    <dd className="mt-0.5">{data.priority}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                      {cp.form.description}
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap leading-relaxed">
                      {data.description}
                    </dd>
                  </div>
                </dl>
              </OverviewCard>

              <section className="space-y-3">
                <h2 className="text-lg font-medium">{cp.detail.timeline}</h2>
                <ol className="relative space-y-3 border-s ps-6">
                  {data.events.map((ev) => (
                    <li key={ev.id}>
                      <span className="absolute -start-[1.55rem] mt-1.5 h-2.5 w-2.5 rounded-full bg-[#64499D]" />
                      <p className="text-sm font-medium">
                        {cp.events[ev.event_type] || ev.event_type}
                        {ev.actorName ? ` — ${ev.actorName}` : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(ev.created).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-medium">{cp.detail.comments}</h2>
                <ul className="space-y-2">
                  {data.comments.map((c) => (
                    <li key={c.id} className="rounded-lg border bg-card p-3 text-sm">
                      <div className="mb-1 text-xs text-muted-foreground">
                        {c.visibility === 'INTERNAL' ? admin.internalNote : admin.clientComment}
                        {' · '}
                        {c.authorName}
                      </div>
                      {c.content}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-medium">{unified.attachments}</h2>
                {data.attachments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{unified.noAttachments}</p>
                ) : (
                  <ul className="space-y-2">
                    {data.attachments.map((att) => (
                      <li key={att.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                        <span>{att.name || att.original_name}</span>
                        {att.url ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void downloadAttachment(att.url!, att.name || att.original_name)}
                          >
                            {cp.common.download}
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <aside className="space-y-4 rounded-xl border bg-card p-4 h-fit sticky top-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{admin.actionPanel}</h2>
                <ConsultationStatusBadge
                  status={data.status}
                  label={cp.status[data.status] || data.status}
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs uppercase text-muted-foreground">{admin.columns.status}</p>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {cp.status[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || status === data.status}
                  onClick={() =>
                    void run(() =>
                      apiSetConsultationStatus(data.id, status as ConsultationStatus),
                    )
                  }
                >
                  {admin.setStatus}
                </Button>
              </div>

              <div className="space-y-2">
                <p className="text-xs uppercase text-muted-foreground">{admin.assignLawyer}</p>
                <Select value={lawyerId} onValueChange={setLawyerId}>
                  <SelectTrigger>
                    <SelectValue placeholder={admin.selectLawyer} />
                  </SelectTrigger>
                  <SelectContent>
                    {lawyers.map((m) => {
                      const name =
                        m.full_name ||
                        `${m.first_name || ''} ${m.last_name || ''}`.trim() ||
                        m.email;
                      return (
                        <SelectItem key={m.id} value={String(m.id)}>
                          {name}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  disabled={busy || !lawyerId}
                  onClick={() =>
                    void run(() => apiAssignConsultationLawyer(data.id, Number(lawyerId)))
                  }
                >
                  {admin.assign}
                </Button>
              </div>

              <div className="flex flex-col gap-2">
                {data.status !== 'CONFIRMED' ? (
                  <Button
                    disabled={busy || !canConfirm}
                    className="bg-[#64499D] hover:bg-[#553d86]"
                    onClick={() =>
                      void run(async () => {
                        await apiConfirmConsultation(data.id);
                        toast({ title: cp.status.CONFIRMED });
                      })
                    }
                  >
                    {admin.confirmChatOnly}
                  </Button>
                ) : (
                  <Button
                    className="bg-[#64499D] hover:bg-[#553d86]"
                    onClick={() => setScheduleOpen(true)}
                  >
                    {admin.schedule}
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run(() => apiDeclineConsultation(data.id))}
                >
                  {admin.decline}
                </Button>
              </div>

              <div className="space-y-2 border-t pt-4">
                <p className="text-xs uppercase text-muted-foreground">{admin.clientComment}</p>
                <Textarea
                  rows={3}
                  value={clientComment}
                  onChange={(e) => setClientComment(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={busy || !clientComment.trim()}
                  onClick={() =>
                    void run(async () => {
                      await apiAddConsultationComment(data.id, clientComment.trim(), 'CLIENT');
                      setClientComment('');
                    })
                  }
                >
                  {admin.addComment}
                </Button>
              </div>

              <div className="space-y-2 border-t pt-4">
                <p className="text-xs uppercase text-muted-foreground">{admin.internalNote}</p>
                <Textarea
                  rows={3}
                  value={internalNote}
                  onChange={(e) => setInternalNote(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !internalNote.trim()}
                  onClick={() =>
                    void run(async () => {
                      await apiAddConsultationComment(data.id, internalNote.trim(), 'INTERNAL');
                      setInternalNote('');
                    })
                  }
                >
                  {admin.addComment}
                </Button>
              </div>

              <div className="space-y-2 border-t pt-4">
                <p className="text-xs uppercase text-muted-foreground">{admin.priority}</p>
                <Select
                  value={data.priority}
                  onValueChange={(v) =>
                    void run(() => apiUpdateConsultationPriority(data.id, v))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">LOW</SelectItem>
                    <SelectItem value="NORMAL">NORMAL</SelectItem>
                    <SelectItem value="HIGH">HIGH</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </aside>
          </div>
        </main>
      </div>

      <ScheduleConsultationDialog
        open={scheduleOpen}
        requestId={data.id}
        isUpdate={canUpdateAppointment}
        initialAppointment={data.appointment}
        onOpenChange={setScheduleOpen}
        onScheduled={(result) => {
          toast({
            title: result.created
              ? unified.schedulingSaved
              : result.updated
                ? unified.appointmentUpdated
                : unified.alreadyScheduled,
          });
          navigate(
            caseWorkspacePath({
              id: result.consultationCase.id,
              title: result.consultation.subject,
              reference: result.consultationCase.reference,
              caseType: 'CONSULTATION',
            }),
          );
        }}
      />
    </div>
  );
}
