import { useState } from 'react';
import { ChevronRight, Clock3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { DashboardCrm } from '@/services/dashboard/api';
import { formatNumber, useAppTranslation } from '@/i18n';
import { topByIdle } from './dashboardHelpers';
import { DashboardCard, EmptyState, RowsSkeleton } from './DashboardCard';
import { ROW_BUTTON } from './dashboardStyles';

type Props = {
  crm: DashboardCrm | null | undefined;
  agingCount: number | null;
  loading: boolean;
  onNavigate: (href: string) => void;
};

type Tab = 'matters' | 'clients';

type Row = { id: number; title: string; meta: string; days: number | null; href: string };

export default function StaleMattersCard({ crm, agingCount, loading, onNavigate }: Props) {
  const { t, tf, lang, dir, enumLabel, enumPretty } = useAppTranslation();
  const copy = t.dashboard.crm;
  const s = t.dashboard.home.stale;
  const [tab, setTab] = useState<Tab>('matters');

  const staleDays = crm?.rules?.stale_matter_days ?? 30;
  const followDays = crm?.rules?.client_follow_up_days ?? 45;

  const matters: Row[] = topByIdle(crm?.stale_matters ?? []).map((m) => ({
    id: m.id,
    title: m.title,
    meta: [m.client, m.case_type ? enumLabel('caseType', m.case_type) || enumPretty(m.case_type) : null]
      .filter(Boolean)
      .join(' · '),
    days: m.days_idle ?? null,
    href: m.href_hint || `/dashboard/cases/${m.id}`,
  }));
  const clients: Row[] = topByIdle(crm?.client_follow_ups ?? []).map((c) => ({
    id: c.id,
    title: c.name,
    meta: '',
    days: c.days_idle,
    href: c.href_hint || '/dashboard/clients',
  }));

  const rows = tab === 'matters' ? matters : clients;
  const total = (crm?.stale_matters_count ?? 0) + (crm?.client_follow_ups_count ?? 0);
  const rule = tab === 'matters' ? tf(copy.staleMatters, { days: staleDays }) : tf(copy.clientFollowUps, { days: followDays });

  return (
    <DashboardCard
      title={s.title}
      subtitle={s.subtitle}
      count={crm && total > 0 ? formatNumber(total, lang) : undefined}
      countTone="warning"
      busy={loading}
      action={
        crm ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onNavigate(tab === 'matters' ? '/dashboard/cases' : '/dashboard/clients')}
          >
            {s.reviewAll}
          </Button>
        ) : null
      }
    >
      {loading && !crm ? (
        <RowsSkeleton rows={3} label={copy.loading} />
      ) : !crm ? (
        <EmptyState title={copy.empty} />
      ) : (
        <>
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} dir={dir}>
            <div className="-mx-1 overflow-x-auto px-1">
              <TabsList>
                <TabsTrigger value="matters" className="text-caption">
                  {tf(s.mattersTab, { count: formatNumber(crm.stale_matters_count, lang) })}
                </TabsTrigger>
                <TabsTrigger value="clients" className="text-caption">
                  {tf(s.clientsTab, { count: formatNumber(crm.client_follow_ups_count, lang) })}
                </TabsTrigger>
              </TabsList>
            </div>
          </Tabs>
          <p className="mt-2 flex items-center gap-1.5 text-caption text-muted-foreground">
            <Clock3 className="h-3.5 w-3.5" aria-hidden />
            {rule}
          </p>
          <div className="mt-1">
            {rows.length === 0 ? (
              <EmptyState tone="success" title={tab === 'matters' ? copy.emptyStale : copy.emptyFollowUps} />
            ) : (
              <ul className="space-y-0.5">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => onNavigate(r.href)} className={ROW_BUTTON} aria-label={`${r.title}. ${s.open}`}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-medium text-foreground" title={r.title}>
                          {r.title}
                        </span>
                        {r.meta ? (
                          <span className="block truncate text-caption text-muted-foreground" title={r.meta}>
                            {r.meta}
                          </span>
                        ) : null}
                      </span>
                      {r.days != null ? (
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-caption font-medium tabular-nums text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                          {tf(s.idleBadge, { days: formatNumber(r.days, lang) })}
                        </span>
                      ) : null}
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {agingCount != null && agingCount > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate('/dashboard/cases')}
              className="mt-2 w-full truncate rounded-md px-2 py-1 text-start text-caption text-muted-foreground hover:bg-slate-50 hover:text-foreground dark:hover:bg-white/5"
              title={t.dashboard.kpis.wipAgingGt60Hint}
            >
              {tf(s.agingNote, { count: formatNumber(agingCount, lang) })}
            </button>
          ) : null}
        </>
      )}
    </DashboardCard>
  );
}
