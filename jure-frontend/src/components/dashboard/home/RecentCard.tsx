import { useState } from 'react';
import { Briefcase, CheckSquare, ChevronRight, ClipboardList, FolderPlus, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { DashboardActivityItem, DashboardCaseItem } from '@/services/dashboard/api';
import { formatRelativeTime, useAppTranslation, type Lang } from '@/i18n';
import { cn } from '@/lib/utils';
import { DashboardCard, EmptyState, InlineError, RowsSkeleton } from './DashboardCard';
import { ROW_BUTTON } from './dashboardStyles';

type Props = {
  cases: DashboardCaseItem[];
  activity: DashboardActivityItem[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenCase: (c: DashboardCaseItem) => void;
  onViewAllCases: () => void;
  canCreateCase: boolean;
  onCreateCase: () => void;
  onNavigate: (href: string) => void;
};

type Tab = 'cases' | 'activity';

const ACTIVITY_ICONS: Record<string, LucideIcon> = { Users, Briefcase, CheckSquare, ClipboardList };

function caseStatusTone(status: string) {
  const s = status.toUpperCase();
  if (s === 'CLOSED' || s === 'ARCHIVED' || s === 'CANCELLED') return 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200';
  if (s === 'IN_PROGRESS') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200';
  if (s === 'PENDING') return 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';
  return 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200';
}

function caseClientLabel(client: string | null | undefined, noClient: string): string {
  const name = (client ?? '').trim();
  if (!name || name === 'No Client') return noClient;
  return name;
}

function activityWhen(a: DashboardActivityItem, lang: Lang, todayLabel: string): string {
  if (a.at) {
    const formatted = formatRelativeTime(a.at, lang);
    if (formatted) return formatted;
  }
  if (a.ago === 'today') return todayLabel;
  return a.ago;
}

export default function RecentCard({
  cases,
  activity,
  loading,
  error,
  onRetry,
  onOpenCase,
  onViewAllCases,
  canCreateCase,
  onCreateCase,
  onNavigate,
}: Props) {
  const { t, tf, lang, dir, enumLabel, enumPretty } = useAppTranslation();
  const d = t.dashboard;
  const [tab, setTab] = useState<Tab>('cases');

  const activityLabel = (a: DashboardActivityItem): string => {
    if (a.kind === 'notification') return (a.title ?? '').trim() || a.message;
    const title = (a.title ?? '').trim() || d.recentActivity.clientFallback;
    if (a.kind === 'task_completed') return tf(d.recentActivity.taskCompleted, { title });
    if (a.kind === 'client_added') return tf(d.recentActivity.clientAdded, { title });
    if (a.kind === 'document_uploaded') return tf(d.recentActivity.documentUploaded, { title });
    return a.message;
  };

  return (
    <DashboardCard
      title={d.home.recent.title}
      subtitle={d.home.recent.subtitle}
      busy={loading}
      action={
        tab === 'cases' ? (
          <Button type="button" variant="ghost" size="sm" onClick={onViewAllCases}>
            {t.common.viewAll}
          </Button>
        ) : null
      }
    >
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} dir={dir}>
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList>
            <TabsTrigger value="cases" className="text-caption">{d.recentCases.title}</TabsTrigger>
            <TabsTrigger value="activity" className="text-caption">{d.recentActivity.title}</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>

      <div className="mt-3">
        {tab === 'cases' ? (
          loading ? (
            <RowsSkeleton rows={3} label={d.recentCases.loading} />
          ) : error ? (
            <InlineError message={d.recentCases.loadError} retryLabel={t.common.retry} onRetry={onRetry} />
          ) : cases.length === 0 ? (
            <EmptyState
              title={d.recentCases.empty}
              hint={d.recentCases.emptyHint}
              icon={Briefcase}
              action={
                canCreateCase ? (
                  <Button type="button" variant="outline" size="sm" onClick={onCreateCase} className="gap-1.5">
                    <FolderPlus className="h-4 w-4" aria-hidden />
                    {d.recentCases.createCta}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="space-y-0.5">
              {cases.map((c) => {
                const client = caseClientLabel(c.client, d.recentCases.noClient);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onOpenCase(c)}
                      className={ROW_BUTTON}
                      aria-label={tf(d.recentCases.openAria, { title: c.title })}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-medium text-foreground" title={c.title}>
                          {c.title}
                        </span>
                        <span className="block truncate text-caption text-muted-foreground" title={client}>
                          {client}
                        </span>
                      </span>
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-caption font-medium', caseStatusTone(c.status))}>
                        {enumLabel('caseStatus', c.status) || enumPretty(c.status) || c.status}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : loading ? (
          <RowsSkeleton rows={3} label={d.recentActivity.loading} />
        ) : error ? (
          <InlineError message={d.recentActivity.loadError} retryLabel={t.common.retry} onRetry={onRetry} />
        ) : activity.length === 0 ? (
          <EmptyState title={d.recentActivity.empty} icon={ClipboardList} />
        ) : (
          <ul className="space-y-0.5">
            {activity.map((a, idx) => {
              const Icon = ACTIVITY_ICONS[a.icon] ?? ClipboardList;
              const body = (
                <>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-white/5">
                    <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base text-foreground" title={activityLabel(a)}>
                      {activityLabel(a)}
                    </span>
                    <span className="block text-caption text-muted-foreground">
                      {activityWhen(a, lang, d.recentActivity.today)}
                    </span>
                  </span>
                </>
              );
              return (
                <li key={`${a.kind ?? 'log'}-${a.at ?? ''}-${idx}`}>
                  {a.kind === 'notification' && a.action_url ? (
                    <button type="button" onClick={() => onNavigate(a.action_url!)} className={ROW_BUTTON}>
                      {body}
                    </button>
                  ) : (
                    <div className="flex min-h-[var(--dash-row-min-h)] items-center gap-3 px-2 py-[var(--dash-row-py)]">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </DashboardCard>
  );
}
