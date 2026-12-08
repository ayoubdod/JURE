import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type {
  DashboardAppointmentItem,
  DashboardDeadlineItem,
  DashboardOverview,
  DashboardTaskItem,
} from '@/services/dashboard/api';
import { formatDate, formatTime, useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { buildAgenda, type AgendaEntry, type AgendaRange } from './dashboardHelpers';
import { DashboardCard, EmptyState, RowsSkeleton } from './DashboardCard';
import { ROW_BUTTON } from './dashboardStyles';

type Props = {
  myDay: DashboardOverview['my_day'] | null | undefined;
  loading: boolean;
  onOpenTask: (task: DashboardTaskItem) => void;
  onOpenAppointment: (appt: DashboardAppointmentItem) => void;
  onOpenDeadline: (deadline: DashboardDeadlineItem) => void;
  onViewCalendar: () => void;
};

const DOT: Record<AgendaEntry['kind'], string> = {
  appointment: 'bg-jure-600 dark:bg-jure-400',
  task: 'bg-amber-500',
  deadline: 'bg-blue-500',
};

const RANGES: AgendaRange[] = ['today', 'tomorrow', 'week'];

export default function AgendaTimeline({
  myDay,
  loading,
  onOpenTask,
  onOpenAppointment,
  onOpenDeadline,
  onViewCalendar,
}: Props) {
  const { t, lang, dir } = useAppTranslation();
  const a = t.dashboard.home.agenda;
  const [range, setRange] = useState<AgendaRange>('today');

  const byRange = useMemo(
    () => Object.fromEntries(RANGES.map((r) => [r, buildAgenda(myDay, r)])) as Record<AgendaRange, AgendaEntry[]>,
    [myDay],
  );
  const entries = byRange[range];

  const open = (e: AgendaEntry) => {
    if (e.task) onOpenTask(e.task);
    else if (e.appointment) onOpenAppointment(e.appointment);
    else if (e.deadline) onOpenDeadline(e.deadline);
  };

  const timeLabel = (e: AgendaEntry) => {
    if (e.timed && e.at) return formatTime(e.at, lang);
    if (range === 'week' && e.at) {
      return formatDate(e.at, lang, { weekday: 'short', day: 'numeric', month: undefined, year: undefined });
    }
    return a.allDay;
  };

  return (
    <DashboardCard
      title={a.title}
      subtitle={a.subtitle}
      busy={loading}
      action={
        <Button type="button" variant="ghost" size="sm" onClick={onViewCalendar} className="gap-1.5">
          <CalendarDays className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">{t.dashboard.myDay.viewCalendar}</span>
        </Button>
      }
    >
      <Tabs value={range} onValueChange={(v) => setRange(v as AgendaRange)} dir={dir}>
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList>
            {RANGES.map((r) => (
              <TabsTrigger key={r} value={r} className="gap-1.5 text-caption">
                {a[r]}
                {!loading ? <span className="tabular-nums text-muted-foreground">{byRange[r].length}</span> : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>

      <div className="mt-3">
        {loading ? (
          <RowsSkeleton rows={3} label={t.dashboard.myDay.loading} />
        ) : entries.length === 0 ? (
          <EmptyState title={a.empty} hint={range === 'today' ? undefined : a.futureHint} icon={CalendarDays} />
        ) : (
          <ol className="relative space-y-0.5" role="list">
            {entries.map((e, idx) => (
              <li key={e.key} className="relative">
                <button type="button" onClick={() => open(e)} className={cn(ROW_BUTTON, 'items-start')}>
                  <span className="w-16 shrink-0 pt-0.5 text-caption font-medium tabular-nums text-muted-foreground">
                    {timeLabel(e)}
                  </span>
                  <span className="relative flex w-3 shrink-0 justify-center self-stretch" aria-hidden>
                    <span className={cn('mt-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-card', DOT[e.kind])} />
                    {idx < entries.length - 1 ? (
                      <span className="absolute top-4 -bottom-3 w-px bg-slate-200 dark:bg-slate-700" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium text-foreground" title={e.title}>
                      {e.title || t.dashboard.myDay.deadlineFallback}
                    </span>
                    <span className="block truncate text-caption text-muted-foreground">
                      {[a.kinds[e.kind], e.caseReference].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </DashboardCard>
  );
}
