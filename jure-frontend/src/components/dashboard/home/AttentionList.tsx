import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  Clock,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDate, formatTime, useAppTranslation, type AppMessages, type Lang } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  ATTENTION_PREVIEW_LIMIT,
  countByGroup,
  countdownText,
  groupAttentionRows,
  type AttentionRow,
  type Urgency,
} from './dashboardHelpers';
import { DashboardCard, EmptyState, InlineError, RowsSkeleton } from './DashboardCard';
import { ROW_BUTTON } from './dashboardStyles';

type Props = {
  rows: AttentionRow[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenRow: (row: AttentionRow) => void;
};

type HomeCopy = AppMessages['dashboard']['home'];

const URGENCY_STYLE: Record<Urgency, { stripe: string; icon: string; text: string }> = {
  overdue: {
    stripe: 'bg-rose-600 dark:bg-rose-400',
    icon: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
    text: 'text-rose-700 dark:text-rose-300',
  },
  urgent: {
    stripe: 'bg-amber-500 dark:bg-amber-400',
    icon: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
    text: 'text-amber-800 dark:text-amber-200',
  },
  upcoming: {
    stripe: 'bg-blue-500 dark:bg-blue-400',
    icon: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200',
    text: 'text-blue-700 dark:text-blue-200',
  },
};

function iconFor(row: AttentionRow): LucideIcon {
  if (row.kind === 'conflict_review') return ShieldAlert;
  if (row.urgency === 'overdue') return AlertTriangle;
  if (row.kind === 'appointment_today') return CalendarClock;
  return Clock;
}

function kindLabel(row: AttentionRow, t: AppMessages): string {
  const k = t.dashboard.attention.kinds;
  if (row.kind === 'task_overdue') return k.taskOverdue;
  if (row.kind === 'task_due_today') return k.taskDueToday;
  if (row.kind === 'appointment_today') return k.appointmentToday;
  if (row.kind === 'deadline_upcoming') return k.deadlineUpcoming;
  if (row.kind === 'conflict_review') return t.dashboard.home.attention.conflictKind;
  return k.other;
}

function actionLabel(row: AttentionRow, a: HomeCopy['attention']['actions']): string {
  if (row.kind === 'conflict_review') return a.review;
  if (row.task || row.attention?.entity?.type === 'task') return a.openTask;
  if (row.kind === 'appointment_today') return a.openAppointment;
  if (row.caseId) return a.openCase;
  return a.openCalendar;
}

function whenText(row: AttentionRow, lang: Lang): string {
  if (!row.date) return '';
  if (row.kind === 'appointment_today' && row.date.length > 10) return formatTime(row.date, lang);
  if (row.kind === 'conflict_review') return '';
  return formatDate(row.date, lang, { weekday: 'short', day: 'numeric', month: 'short', year: undefined });
}

function AttentionRowItem({ row, onOpen }: { row: AttentionRow; onOpen: () => void }) {
  const { t, tf, lang } = useAppTranslation();
  const h = t.dashboard.home;
  const style = URGENCY_STYLE[row.urgency];
  const Icon = iconFor(row);
  const when = whenText(row, lang);
  const countdown = row.kind === 'conflict_review' ? '' : countdownText(row.daysUntil, h.attention.countdown, tf);
  const reference =
    row.caseReference ||
    (row.conflict ? tf(t.dashboard.conflictReview.matches, { count: row.conflict.result_count }) : '');
  const action = actionLabel(row, h.attention.actions);
  const title = row.title || t.dashboard.myDay.deadlineFallback;

  const meta = [kindLabel(row, t), reference, when].filter(Boolean).join(' · ');

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(ROW_BUTTON, 'group relative min-h-0 gap-2 py-1.5 ps-2.5')}
        aria-label={`${title}. ${meta}. ${countdown}. ${action}`}
      >
        <span aria-hidden className={cn('absolute inset-y-1 start-0 w-0.5 rounded-full', style.stripe)} />
        <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', style.icon)}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            {row.urgency === 'overdue' ? (
              <span className="shrink-0 rounded bg-rose-600 px-1 py-px text-caption font-semibold text-white dark:bg-rose-500">
                {h.attention.overdueBadge}
              </span>
            ) : null}
            <span className="truncate text-base font-medium leading-snug text-foreground" title={title}>
              {title}
            </span>
          </span>
          <span className="block truncate text-caption leading-snug text-muted-foreground" title={meta}>
            {meta}
          </span>
        </span>
        {countdown ? (
          <span className={cn('hidden shrink-0 text-caption font-semibold tabular-nums sm:inline', style.text)}>
            {countdown}
          </span>
        ) : null}
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-jure-700 rtl:rotate-180 dark:group-hover:text-jure-200"
          aria-hidden
        />
      </button>
    </li>
  );
}

export default function AttentionList({ rows, loading, error, onRetry, onOpenRow }: Props) {
  const { t, tf } = useAppTranslation();
  const h = t.dashboard.home;
  const [expanded, setExpanded] = useState(false);

  const counts = useMemo(() => countByGroup(rows), [rows]);
  const grouped = useMemo(
    () => groupAttentionRows(rows, expanded ? undefined : ATTENTION_PREVIEW_LIMIT),
    [rows, expanded],
  );
  const hasMore = rows.length > ATTENTION_PREVIEW_LIMIT;
  const tone = counts.overdue > 0 ? 'danger' : rows.length > 0 ? 'warning' : 'neutral';

  return (
    <DashboardCard
      title={h.attention.title}
      count={loading ? undefined : rows.length}
      countTone={tone}
      busy={loading}
      bodyClassName="pt-2"
      action={
        hasMore ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? h.attention.showLess : tf(h.attention.viewAll, { count: rows.length })}
          </Button>
        ) : null
      }
    >
      {loading ? (
        <RowsSkeleton rows={2} label={t.dashboard.attention.loading} />
      ) : error ? (
        <InlineError message={t.dashboard.loadErrorDescription} retryLabel={t.common.retry} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <EmptyState tone="success" title={h.attention.allClear} />
      ) : (
        <div className="space-y-2">
          {grouped.map(({ group, rows: groupRows }) => (
            <div key={group}>
              <h3 className="mb-0.5 flex items-center gap-1.5 text-caption font-semibold text-muted-foreground">
                {h.attention.groups[group]}
                <span className="tabular-nums">({counts[group]})</span>
              </h3>
              <ul className="space-y-0">
                {groupRows.map((row) => (
                  <AttentionRowItem key={row.key} row={row} onOpen={() => onOpenRow(row)} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}
