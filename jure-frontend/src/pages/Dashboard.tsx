import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BookOpenCheck,
  CalendarPlus,
  ClipboardList,
  FileArchive,
  Flag,
  FolderPlus,
  FilePlus,
  Scale,
  ShieldAlert,
  Sparkles,
  StickyNote,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import AddClientDialog from '../components/client/AddClientDialog';
import useUserStore from '@/stores/userStore';
import TaskUpdateModal, { TaskUpdateModalRef } from '@/components/task/TaskUpdateModal';
import { TaskDetailPanel } from '@/components/calendar/EmbeddedDetailPanels';
import { navigateToCaseById } from '@/lib/caseRoutes';
import { apiUpdateTask } from '@/services/task/api';
import { TaskStatus } from '@/utils/constants';
import { useShortcuts } from '@/context/ShortcutsContext';
import type { ShortcutActionId } from '@/shortcuts/types';
import { hasPermission } from '@/utils/permissions';
import { JURIA_ENABLED } from '@/config/features';
import {
  apiDismissAnnouncement,
  apiGetCabinetStats,
  type DashboardAppointmentItem,
  type DashboardAttentionItem,
  type DashboardCaseItem,
  type DashboardDeadlineItem,
  type DashboardOverview,
  type DashboardTaskItem,
} from '@/services/dashboard/api';
import { devError } from '@/utils/devLog';
import { eventBus } from '@/utils/eventBus';
import { dismissAnnouncementLocally, isAnnouncementDismissed } from '@/utils/announcementDismiss';
import { useAuthenticatedObjectUrl } from '@/lib/authenticatedMedia';
import { BACKEND_BASE_URL } from '@/utils/constants';
import { formatDate, formatRelativeTime, intlLocale, useAppTranslation, type Lang } from '@/i18n';
import { cn } from '@/lib/utils';

import DashboardHeader, { type HeaderAction } from '@/components/dashboard/home/DashboardHeader';
import AnnouncementBar from '@/components/dashboard/home/AnnouncementBar';
import AttentionList from '@/components/dashboard/home/AttentionList';
import KpiRow from '@/components/dashboard/home/KpiRow';
import AgendaTimeline from '@/components/dashboard/home/AgendaTimeline';
import PortfolioCard from '@/components/dashboard/home/PortfolioCard';
import RecentCard from '@/components/dashboard/home/RecentCard';
import FinanceSnapshotCard from '@/components/dashboard/home/FinanceSnapshotCard';
import StaleMattersCard from '@/components/dashboard/home/StaleMattersCard';
import CompactCountCard from '@/components/dashboard/home/CompactCountCard';
import AssistantPanel from '@/components/dashboard/home/AssistantPanel';
import ToolsGrid, { type ToolItem } from '@/components/dashboard/home/ToolsGrid';
import { useResearchNoteCount } from '@/components/dashboard/home/useResearchNoteCount';
import { InlineError, WidgetBoundary } from '@/components/dashboard/home/DashboardCard';
import { ROW_BUTTON } from '@/components/dashboard/home/dashboardStyles';
import { buildAttentionRows, type AttentionRow } from '@/components/dashboard/home/dashboardHelpers';
import { useDashboardPrefs, type DashboardWidgetId } from '@/components/dashboard/home/useDashboardPrefs';

function resolveAnnouncementMediaUrl(url: string | null | undefined): string | null {
  if (!url?.trim()) return null;
  const u = url.trim();
  if (u.startsWith('http://') || u.startsWith('https://')) return u;
  const base = BACKEND_BASE_URL.replace(/\/$/, '');
  return `${base}${u.startsWith('/') ? '' : '/'}${u}`;
}

function hijriDate(lang: Lang, date: Date): string | null {
  if (lang !== 'ar') return null;
  try {
    return new Intl.DateTimeFormat(`${intlLocale(lang)}-u-ca-islamic-umalqura`, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return null;
  }
}

type CreateAction = {
  id: ShortcutActionId;
  title: string;
  icon: LucideIcon;
  keys: string[];
  permission?: API.Permission;
};

const Dashboard = () => {
  const { t, tf, lang } = useAppTranslation();
  const d = t.dashboard;
  const h = d.home;
  const { runAction } = useShortcuts();
  const [openDialogs, setOpenDialogs] = useState({ client: false, case: false });

  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState(false);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [announcementHidden, setAnnouncementHidden] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<number | null>(null);

  const { toast } = useToast();
  const { user } = useUserStore();
  const userRole = user?.role;
  const { prefs, isVisible, toggleWidget, setDensity, toggleAmounts, reset } = useDashboardPrefs();
  const noteCount = useResearchNoteCount();

  const taskUpdateModalRef = useRef<TaskUpdateModalRef>(null);
  const navigate = useNavigate();

  const loadOverview = useCallback(
    async (opts?: { silent?: boolean; isMounted?: () => boolean }) => {
      const alive = opts?.isMounted ?? (() => true);
      try {
        if (!opts?.silent) setLoading(true);
        setLoadError(false);
        const response = await apiGetCabinetStats();
        if (!alive()) return;
        setOverview(response.data);
      } catch (err) {
        if (!alive()) return;
        devError('Dashboard API error:', err);
        setLoadError(true);
        setOverview(null);
        toast({ title: d.loadErrorTitle, description: d.loadErrorDescription, variant: 'destructive' });
      } finally {
        if (alive()) setLoading(false);
      }
    },
    [toast, d.loadErrorTitle, d.loadErrorDescription],
  );

  const refreshOverview = useCallback(() => loadOverview({ silent: true }), [loadOverview]);

  useEffect(() => {
    let mounted = true;
    void loadOverview({ isMounted: () => mounted });
    return () => {
      mounted = false;
    };
  }, [loadOverview]);

  useEffect(() => {
    const onCaseUpdated = () => {
      void refreshOverview();
    };
    eventBus.on('case-updated', onCaseUpdated);
    return () => eventBus.off('case-updated', onCaseUpdated);
  }, [refreshOverview]);

  const initialLoading = loading && !overview;
  const metaRole = overview?.meta?.role;
  const metaScope = overview?.meta?.scope;
  const effectiveRole = metaRole || userRole;

  const roleLabel = useMemo(() => {
    const role = (effectiveRole || '').toUpperCase();
    if (!role) return '';
    const labels = t.team.roles as Record<string, string>;
    return labels[role] || role;
  }, [effectiveRole, t.team.roles]);

  const firmName = (user?.firm_name || user?.trade_name || user?.cabinet_name || user?.cabinet?.name || '').trim();

  const dateLine = useMemo(() => {
    const now = new Date();
    const gregorian = formatDate(now, lang, { weekday: 'long' });
    const hijri = hijriDate(lang, now);
    return tf(d.todayDate, { date: hijri ? `${gregorian} · ${hijri}` : gregorian });
  }, [d.todayDate, lang, tf]);

  const headerContext = useMemo(() => {
    const scope = metaScope === 'personal' ? d.subtitlePersonal : metaScope ? d.subtitleCabinet : d.subtitle;
    const roleScope = roleLabel && metaScope ? tf(d.roleContext, { role: roleLabel, scope }) : scope;
    return [firmName, roleScope].filter(Boolean).join(' · ');
  }, [d, firmName, metaScope, roleLabel, tf]);

  const displayAnnouncement = useMemo(() => {
    const ann = overview?.announcement ?? null;
    if (!ann) return null;
    if (announcementHidden || isAnnouncementDismissed(ann.id)) return null;
    return ann;
  }, [overview, announcementHidden]);

  const announcementMediaUrl = useAuthenticatedObjectUrl(resolveAnnouncementMediaUrl(displayAnnouncement?.media_url));

  const handleHideAnnouncement = async () => {
    const ann = overview?.announcement;
    if (!ann) return;
    dismissAnnouncementLocally(ann.id);
    setAnnouncementHidden(true);
    try {
      await apiDismissAnnouncement(ann.id);
    } catch (err) {
      devError('Announcement dismiss API error:', err);
    }
  };

  const can = useCallback(
    (permission?: API.Permission) =>
      !permission || !effectiveRole || hasPermission(permission, effectiveRole as API.Role),
    [effectiveRole],
  );

  const createActions = useMemo<CreateAction[]>(
    () =>
      [
        { id: 'create-case', title: d.quickActions.createCaseTitle, icon: FolderPlus, keys: ['C', 'M'], permission: 'cases.create' },
        { id: 'create-client', title: d.quickActions.addClientTitle, icon: UserPlus, keys: ['C', 'C'], permission: 'clients.create' },
        { id: 'create-task', title: d.quickActions.addTaskTitle, icon: ClipboardList, keys: ['C', 'T'], permission: 'tasks.create' },
        { id: 'create-appointment', title: d.quickActions.scheduleAppointmentTitle, icon: CalendarPlus, keys: ['C', 'A'], permission: 'tasks.create' },
      ].filter((a) => can(a.permission as API.Permission)) as CreateAction[],
    [can, d.quickActions],
  );

  const headerActions: HeaderAction[] = createActions.map((a) => ({
    id: a.id,
    title: a.title,
    icon: a.icon,
    keys: a.keys,
    onClick: () => runAction(a.id),
  }));
  const primaryAction = headerActions.find((a) => a.id === 'create-case');
  const secondaryActions = headerActions.filter((a) => a.id !== 'create-case');

  const showJuria = Boolean(overview?.tools?.juria_enabled) || JURIA_ENABLED;
  const showJuriaAssist =
    showJuria && (Boolean(overview?.tools?.juria_briefing) || Boolean(overview?.tools?.juria_ask) || JURIA_ENABLED);

  const notesCountLabel =
    noteCount == null
      ? d.notebook.loading
      : noteCount === 0
        ? d.notebook.countZero
        : noteCount === 1
          ? t.notes.countOne
          : tf(t.notes.count, { count: noteCount });

  const tools = useMemo<ToolItem[]>(() => {
    const items: (ToolItem & { permission?: API.Permission })[] = [];
    if (showJuria) {
      items.push({
        id: 'juria',
        title: d.tools.juriaTitle,
        description: d.tools.juriaDescription,
        icon: Sparkles,
        keys: ['G', 'J'],
        onClick: () => navigate(overview?.tools?.juria_path || '/dashboard/juria'),
      });
    }
    items.push(
      {
        id: 'deadline-calculator',
        title: d.tools.deadlineCalculatorTitle,
        description: d.tools.deadlineCalculatorDescription,
        icon: Scale,
        keys: ['C', 'Y'],
        permission: 'cases.view',
        onClick: () => runAction('deadline-calculator'),
      },
      {
        id: 'conflict-check',
        title: d.tools.conflictCheckTitle,
        description: d.tools.conflictCheckDescription,
        icon: ShieldAlert,
        keys: ['C', 'F'],
        permission: 'cases.view',
        onClick: () => runAction('conflict-check'),
      },
      {
        id: 'clause-library',
        title: d.quickActions.clauseLibraryTitle,
        description: d.quickActions.clauseLibraryDescription,
        icon: BookOpenCheck,
        keys: ['C', 'L'],
        permission: 'cases.view',
        onClick: () => runAction('clause-library'),
      },
      {
        id: 'close-matter',
        title: d.quickActions.closeMatterTitle,
        description: d.quickActions.closeMatterDescription,
        icon: Flag,
        keys: ['C', 'X'],
        permission: 'cases.edit',
        onClick: () => runAction('close-matter'),
      },
      {
        id: 'research-notes',
        title: d.tools.researchNotesTitle,
        description: notesCountLabel,
        icon: StickyNote,
        onClick: () => navigate(overview?.tools?.research_notes_path || '/dashboard/notes'),
      },
      {
        id: 'new-note',
        title: d.notebook.newNote,
        description: d.notebook.description,
        icon: FilePlus,
        onClick: () => navigate('/dashboard/notes?new=1'),
      },
      {
        id: 'evidence',
        title: d.evidence.title,
        description: d.evidence.openMatterHint,
        icon: FileArchive,
        onClick: () => navigate('/dashboard/cases'),
      },
    );
    return items.filter((it) => can(it.permission));
  }, [can, d, navigate, notesCountLabel, overview?.tools, runAction, showJuria]);

  const attentionRows = useMemo(() => buildAttentionRows(overview), [overview]);

  const handleCloseDialog = (dialogType: keyof typeof openDialogs) => {
    setOpenDialogs((s) => ({ ...s, [dialogType]: false }));
  };

  const handleViewCase = (caseItem: DashboardCaseItem) => {
    if (!caseItem?.id) return;
    void navigateToCaseById(navigate, caseItem.id);
  };

  const canCreateCase = can('cases.create');

  const handleOpenCaseFromTask = (caseId: number) => {
    setDetailTaskId(null);
    void navigateToCaseById(navigate, caseId);
  };

  const handleOpenAttention = (item: DashboardAttentionItem) => {
    const type = item.entity?.type;
    const id = item.entity?.id;
    if (type === 'task' && id != null) {
      setDetailTaskId(Number(id));
      return;
    }
    if (type === 'appointment') {
      navigate('/dashboard/appointments');
      return;
    }
    if (type === 'deadline') {
      navigate(item.href_hint || '/dashboard/calendar');
      return;
    }
    navigate(item.href_hint || '/dashboard/tasks');
  };

  const handleOpenDeadline = (deadline: DashboardDeadlineItem) => {
    if (deadline.case_id) {
      void navigateToCaseById(navigate, deadline.case_id);
      return;
    }
    navigate('/dashboard/calendar');
  };

  const handleOpenAppointment = (_appt: DashboardAppointmentItem) => {
    navigate('/dashboard/appointments');
  };

  const handleOpenConflict = (matterId: number | null | undefined, hrefHint?: string) => {
    if (matterId) {
      navigate(`/dashboard/cases/${matterId}`);
      return;
    }
    navigate(hrefHint || '/dashboard/cases');
  };

  const handleOpenAttentionRow = (row: AttentionRow) => {
    if (row.task) setDetailTaskId(row.task.id);
    else if (row.appointment) handleOpenAppointment(row.appointment);
    else if (row.deadline) handleOpenDeadline(row.deadline);
    else if (row.conflict) handleOpenConflict(row.conflict.matter_id, row.conflict.href_hint);
    else if (row.attention) handleOpenAttention(row.attention);
  };

  const handleCompleteTask = async (task: API.Task) => {
    try {
      const assignedId =
        typeof task.assigned_to === 'object' && task.assigned_to
          ? task.assigned_to.id
          : typeof task.assigned_to === 'number'
            ? task.assigned_to
            : task.assigned_to_details?.id ?? null;
      const clientId =
        typeof task.client === 'object' && task.client
          ? task.client.id
          : typeof task.client === 'number'
            ? task.client
            : null;

      await apiUpdateTask({
        id: task.id,
        title: task.title,
        description: task.description,
        priority: task.priority,
        status: TaskStatus.DONE,
        due_date: task.due_date,
        estimated_hours: task.estimated_hours,
        assigned_to: assignedId,
        assignee_ids:
          Array.isArray(task.assignees) && task.assignees.length
            ? task.assignees.map((u) => u.id).filter(Boolean)
            : Array.isArray(task.assignee_ids) && task.assignee_ids.length
              ? task.assignee_ids
              : assignedId != null
                ? [assignedId]
                : [],
        client: clientId,
      });

      toast({
        title: t.tasks.toasts.completedTitle,
        description: tf(t.tasks.toasts.completedDescription, { title: task.title }),
      });
      await refreshOverview();
      setDetailTaskId(null);
    } catch (error) {
      devError('Failed to mark task as done', error);
      toast({ title: t.common.error, description: t.tasks.toasts.updateFailed, variant: 'destructive' });
      throw error;
    }
  };

  const finance = overview?.finance ?? null;
  const team = overview?.team;
  const conflicts = overview?.conflict_review_queue;
  const showTeam = initialLoading || team != null;
  const showConflicts = initialLoading || conflicts != null;
  const kpiAging = Number(overview?.kpis?.wip_aging_gt_60?.value);
  const agingCount = Number.isFinite(kpiAging) ? kpiAging : overview?.crm?.aging_gt_60_count ?? null;

  const availableWidgets: { id: DashboardWidgetId; label: string }[] = [
    { id: 'attention', label: h.attention.title },
    { id: 'kpis', label: d.kpis.regionAria },
    { id: 'agenda', label: h.agenda.title },
    { id: 'portfolio', label: d.portfolio.title },
    { id: 'recent', label: h.recent.title },
    ...(showJuriaAssist ? [{ id: 'assistant' as const, label: h.assistant.panelTitle }] : []),
    ...(finance ? [{ id: 'finance' as const, label: d.financeSnapshot.title }] : []),
    { id: 'stale', label: h.stale.title },
    ...(team != null ? [{ id: 'team' as const, label: d.team.title }] : []),
    ...(conflicts != null ? [{ id: 'conflicts' as const, label: d.conflictReview.title }] : []),
    ...(tools.length > 0 ? [{ id: 'tools' as const, label: d.tools.title }] : []),
  ];

  const boundary = (id: string, node: ReactNode) => (
    <WidgetBoundary key={id} fallbackMessage={h.widgetError} retryLabel={t.common.retry}>
      {node}
    </WidgetBoundary>
  );

  const showAttention = isVisible('attention');
  const showAssistant = showJuriaAssist && isVisible('assistant');

  const sideWidgets = [
    finance && isVisible('finance')
      ? boundary(
          'finance',
          <FinanceSnapshotCard
            finance={finance}
            hideAmounts={prefs.hideAmounts}
            onToggleAmounts={toggleAmounts}
            onOpenFinance={() => navigate('/dashboard/finance')}
          />,
        )
      : null,
    isVisible('stale')
      ? boundary(
          'stale',
          <StaleMattersCard crm={overview?.crm} agingCount={agingCount} loading={initialLoading} onNavigate={navigate} />,
        )
      : null,
    showTeam && isVisible('team')
      ? boundary(
          'team',
          <CompactCountCard
            title={d.team.title}
            description={d.team.description}
            icon={Users}
            count={team?.total ?? 0}
            countLabel={tf(d.team.totalOverdue, { count: team?.total ?? 0 })}
            tone="danger"
            loading={initialLoading}
          >
            <ul className="space-y-0.5">
              {(team?.by_assignee ?? []).map((row) => (
                <li key={row.user_id}>
                  <button type="button" onClick={() => navigate(row.href_hint || '/dashboard/tasks')} className={ROW_BUTTON}>
                    <span className="min-w-0 flex-1 truncate text-base text-foreground">{row.name}</span>
                    <span className="text-base font-semibold tabular-nums text-rose-700 dark:text-rose-300">{row.count}</span>
                  </button>
                </li>
              ))}
              {team && team.unassigned > 0 ? (
                <li>
                  <button type="button" onClick={() => navigate('/dashboard/tasks?overdue=1')} className={ROW_BUTTON}>
                    <span className="min-w-0 flex-1 truncate text-base text-muted-foreground">{d.team.unassigned}</span>
                    <span className="text-base tabular-nums text-muted-foreground">{team.unassigned}</span>
                  </button>
                </li>
              ) : null}
            </ul>
          </CompactCountCard>,
        )
      : null,
    showConflicts && isVisible('conflicts')
      ? boundary(
          'conflicts',
          <CompactCountCard
            title={d.conflictReview.title}
            description={d.conflictReview.description}
            icon={ShieldAlert}
            count={conflicts?.length ?? 0}
            countLabel={tf(d.conflictReview.pendingCount, { count: conflicts?.length ?? 0 })}
            tone="warning"
            loading={initialLoading}
          >
            <ul className="space-y-0.5">
              {(conflicts ?? []).map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => handleOpenConflict(row.matter_id, row.href_hint)} className={ROW_BUTTON}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-medium text-foreground">{row.search_query}</span>
                      <span className="block truncate text-caption text-muted-foreground">
                        {row.matter_reference ? tf(d.conflictReview.matterRef, { reference: row.matter_reference }) : d.conflictReview.noMatter}
                        {row.created ? ` · ${formatRelativeTime(row.created, lang) || ''}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                      {tf(d.conflictReview.matches, { count: row.result_count })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </CompactCountCard>,
        )
      : null,
  ].filter(Boolean);

  const mainWidgets = [
    isVisible('agenda')
      ? boundary(
          'agenda',
          <AgendaTimeline
            myDay={overview?.my_day}
            loading={initialLoading}
            onOpenTask={(task: DashboardTaskItem) => setDetailTaskId(task.id)}
            onOpenAppointment={handleOpenAppointment}
            onOpenDeadline={handleOpenDeadline}
            onViewCalendar={() => navigate('/dashboard/calendar')}
          />,
        )
      : null,
    isVisible('portfolio')
      ? boundary('portfolio', <PortfolioCard portfolio={overview?.portfolio} loading={initialLoading} onNavigate={navigate} />)
      : null,
    isVisible('recent')
      ? boundary(
          'recent',
          <RecentCard
            cases={(overview?.recent_cases ?? []).slice(0, 3)}
            activity={overview?.recent_activity ?? []}
            loading={initialLoading}
            error={loadError}
            onRetry={() => void loadOverview()}
            onOpenCase={handleViewCase}
            onViewAllCases={() => navigate('/dashboard/cases')}
            canCreateCase={canCreateCase}
            onCreateCase={() => canCreateCase && runAction('create-case')}
            onNavigate={navigate}
          />,
        )
      : null,
  ].filter(Boolean);

  return (
    <>
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-transparent" data-dash-density={prefs.density}>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="space-y-[var(--dash-gap)] px-3 pb-24 pt-2 sm:px-5 md:pb-8 lg:px-6">
            <DashboardHeader
              title={tf(d.greeting, { name: user?.first_name ?? '' })}
              dateLine={dateLine}
              context={headerContext}
              primary={primaryAction}
              secondary={secondaryActions}
              widgets={availableWidgets.map((w) => ({ ...w, visible: isVisible(w.id) }))}
              density={prefs.density}
              onToggleWidget={toggleWidget}
              onDensityChange={setDensity}
              onReset={reset}
            />

            {loadError && !overview ? (
              <InlineError message={d.loadErrorDescription} retryLabel={t.common.retry} onRetry={() => void loadOverview()} />
            ) : null}

            {displayAnnouncement || showAttention || showAssistant ? (
              <div className="grid grid-cols-1 items-stretch gap-[var(--dash-gap)] md:grid-cols-2 xl:grid-cols-12 xl:items-start">
                {displayAnnouncement ? (
                  <div
                    className={cn(
                      'min-w-0',
                      showAttention && showAssistant
                        ? 'xl:col-span-3'
                        : showAttention || showAssistant
                          ? 'xl:col-span-4'
                          : 'md:col-span-2 xl:col-span-12',
                    )}
                  >
                    {boundary(
                      'announcement',
                      <AnnouncementBar
                        announcement={displayAnnouncement}
                        mediaUrl={announcementMediaUrl}
                        onDismiss={() => void handleHideAnnouncement()}
                      />,
                    )}
                  </div>
                ) : null}
                {showAttention ? (
                  <div
                    className={cn(
                      'min-w-0',
                      displayAnnouncement && showAssistant
                        ? 'xl:col-span-5'
                        : displayAnnouncement
                          ? 'xl:col-span-8'
                          : showAssistant
                            ? 'xl:col-span-8'
                            : 'md:col-span-2 xl:col-span-12',
                    )}
                  >
                    {boundary(
                      'attention',
                      <AttentionList
                        rows={attentionRows}
                        loading={initialLoading}
                        error={loadError && !overview}
                        onRetry={() => void loadOverview()}
                        onOpenRow={handleOpenAttentionRow}
                      />,
                    )}
                  </div>
                ) : null}
                {showAssistant ? (
                  <div
                    className={cn(
                      'min-w-0',
                      displayAnnouncement && showAttention
                        ? 'md:col-span-2 xl:col-span-4'
                        : displayAnnouncement || showAttention
                          ? 'xl:col-span-4'
                          : 'md:col-span-2 xl:col-span-12',
                    )}
                  >
                    {boundary('assistant', <AssistantPanel enabled />)}
                  </div>
                ) : null}
              </div>
            ) : null}

            {isVisible('kpis')
              ? boundary(
                  'kpis',
                  <KpiRow kpis={overview?.kpis} loading={initialLoading} personal={metaScope === 'personal'} onNavigate={navigate} />,
                )
              : null}

            {mainWidgets.length > 0 || sideWidgets.length > 0 ? (
              <div className="grid grid-cols-1 gap-[var(--dash-gap)] xl:grid-cols-12">
                {mainWidgets.length > 0 ? (
                  <div className={cn('min-w-0 space-y-[var(--dash-gap)]', sideWidgets.length > 0 ? 'xl:col-span-8' : 'xl:col-span-12')}>
                    {mainWidgets}
                  </div>
                ) : null}
                {sideWidgets.length > 0 ? (
                  <aside
                    className={cn(
                      'grid min-w-0 content-start gap-[var(--dash-gap)] md:grid-cols-2 xl:grid-cols-1',
                      mainWidgets.length > 0 ? 'xl:col-span-4' : 'xl:col-span-12',
                    )}
                  >
                    {sideWidgets}
                  </aside>
                ) : null}
              </div>
            ) : null}

            {isVisible('tools') ? boundary('tools', <ToolsGrid items={tools} />) : null}
          </div>
        </div>

        {primaryAction ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center border-t border-border bg-background/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:hidden">
            <Button type="button" className="pointer-events-auto w-full max-w-sm gap-1.5" onClick={primaryAction.onClick}>
              <FolderPlus className="h-4 w-4" aria-hidden />
              {primaryAction.title}
            </Button>
          </div>
        ) : null}
      </div>

      <AddClientDialog open={openDialogs.client} onOpenChange={() => handleCloseDialog('client')} />
      <TaskUpdateModal ref={taskUpdateModalRef} onSuccess={refreshOverview} />
      <TaskDetailPanel
        taskId={detailTaskId}
        open={detailTaskId != null}
        onOpenChange={(v) => {
          if (!v) setDetailTaskId(null);
        }}
        onEdit={(task) => taskUpdateModalRef.current?.show(task)}
        portalContainer={null}
        onOpenCase={handleOpenCaseFromTask}
        onComplete={handleCompleteTask}
      />
    </>
  );
};

export default Dashboard;
