import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  FolderOpen,
  FolderX,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { DashboardKpiEntry, DashboardOverview } from '@/services/dashboard/api';
import { formatNumber, useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from './dashboardStyles';

type Kpis = NonNullable<DashboardOverview['kpis']>;

type KpiKey =
  | 'active_cases'
  | 'upcoming_deadlines_7d'
  | 'tasks_overdue'
  | 'active_clients'
  | 'cases_opened_mtd'
  | 'cases_closed_mtd';

type Props = {
  kpis: Kpis | null | undefined;
  loading: boolean;
  personal: boolean;
  onNavigate: (href: string) => void;
};

function asKpi(entry: unknown): DashboardKpiEntry | undefined {
  if (!entry || typeof entry !== 'object' || !('value' in entry)) return undefined;
  return entry as DashboardKpiEntry;
}

type StatTileProps = {
  label: string;
  value: string;
  hint: string;
  delta?: string;
  deltaState?: string;
  icon: LucideIcon;
  danger?: boolean;
  loading?: boolean;
  onClick: () => void;
  ariaLabel: string;
};

export function StatTile({ label, value, hint, delta, deltaState, icon: Icon, danger, loading, onClick, ariaLabel }: StatTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-label={ariaLabel}
      className={cn(
        'group min-w-0 rounded-card border bg-card px-[var(--dash-card-pad)] py-3 text-start transition-[box-shadow,border-color]',
        'hover:shadow-sm motion-reduce:transition-none',
        danger
          ? 'border-rose-300 bg-rose-50/60 hover:border-rose-400 dark:border-rose-500/40 dark:bg-rose-500/10'
          : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700',
        FOCUS_RING,
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-caption font-medium text-muted-foreground">{label}</span>
        <Icon
          className={cn('h-4 w-4 shrink-0', danger ? 'text-rose-700 dark:text-rose-300' : 'text-muted-foreground')}
          aria-hidden
        />
      </span>
      {loading ? (
        <span className="mt-2 block h-7 w-12 animate-pulse rounded bg-slate-100 motion-reduce:animate-none dark:bg-white/10" />
      ) : (
        <span
          className={cn(
            'mt-1 block text-4xl font-semibold leading-tight tabular-nums',
            danger ? 'text-rose-700 dark:text-rose-300' : 'text-foreground',
          )}
        >
          {value}
        </span>
      )}
      <span
        className={cn(
          'mt-0.5 block truncate text-caption',
          deltaState === 'up' && 'text-emerald-700 dark:text-emerald-300',
          deltaState === 'down' && 'text-rose-700 dark:text-rose-300',
          (!deltaState || deltaState === 'flat' || deltaState === 'no_previous_data') && 'text-muted-foreground',
        )}
      >
        {loading ? '\u00a0' : delta || '\u00a0'}
      </span>
    </button>
  );
}

export default function KpiRow({ kpis, loading, personal, onNavigate }: Props) {
  const { t, tf, lang } = useAppTranslation();
  const d = t.dashboard;
  const l = d.kpis;
  const casesTab = personal ? 'my' : 'all';

  const defs: { key: KpiKey; label: string; hint: string; icon: LucideIcon; href: string; dangerWhenPositive?: boolean }[] = [
    { key: 'active_cases', label: l.activeCases, hint: l.activeCasesHint, icon: Briefcase, href: `/dashboard/cases?tab=${casesTab}` },
    { key: 'upcoming_deadlines_7d', label: l.upcomingDeadlines7d, hint: l.upcomingDeadlines7dHint, icon: CalendarDays, href: '/dashboard/calendar' },
    { key: 'tasks_overdue', label: l.tasksOverdue, hint: l.tasksOverdueHint, icon: AlertTriangle, href: '/dashboard/tasks?overdue=1', dangerWhenPositive: true },
    { key: 'active_clients', label: l.activeClients, hint: l.activeClientsHint, icon: Users, href: '/dashboard/clients' },
    { key: 'cases_opened_mtd', label: l.casesOpenedMtd, hint: l.casesOpenedMtdHint, icon: FolderOpen, href: `/dashboard/cases?tab=${casesTab}` },
    { key: 'cases_closed_mtd', label: l.casesClosedMtd, hint: l.casesClosedMtdHint, icon: FolderX, href: `/dashboard/cases?tab=${casesTab}&status=CLOSED` },
  ];

  const deltaFor = (key: KpiKey, entry: DashboardKpiEntry | undefined): string => {
    if (!entry || entry.change == null || entry.change_state === 'no_previous_data') return '';
    const arrow = entry.change_state === 'down' ? '↓ ' : entry.change_state === 'up' ? '↑ ' : '';
    if (key === 'active_cases') return tf(l.activeCasesChange, { change: `${arrow}${entry.change}` });
    return tf(d.fromLastMonth, { change: `${arrow}${entry.change}` });
  };

  return (
    <section
      aria-label={l.regionAria}
      className="grid grid-cols-2 gap-[var(--dash-gap)] sm:grid-cols-3 xl:grid-cols-6"
    >
      {defs.map((def) => {
        const entry = asKpi(kpis?.[def.key]);
        const num = entry ? Number(entry.value) : null;
        const value = num != null && Number.isFinite(num) ? formatNumber(num, lang) : '—';
        return (
          <StatTile
            key={def.key}
            label={def.label}
            hint={def.hint}
            value={value}
            delta={deltaFor(def.key, entry)}
            deltaState={entry?.change_state}
            icon={def.icon}
            danger={Boolean(def.dangerWhenPositive && num && num > 0)}
            loading={loading}
            onClick={() => onNavigate(def.href)}
            ariaLabel={`${def.label}: ${value}. ${tf(d.home.openAria, { label: def.label })}`}
          />
        );
      })}
    </section>
  );
}
