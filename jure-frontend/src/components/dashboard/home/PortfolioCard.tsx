import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { DashboardPortfolio } from '@/services/dashboard/api';
import { formatNumber, formatPercent, useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { withShares } from './dashboardHelpers';
import { DashboardCard, EmptyState, RowsSkeleton } from './DashboardCard';
import { ROW_BUTTON } from './dashboardStyles';

type Props = {
  portfolio: DashboardPortfolio | null | undefined;
  loading: boolean;
  onNavigate: (href: string) => void;
};

type View = 'status' | 'type' | 'lawyer';
type Row = { key: string; label: string; count: number; href?: string };

export default function PortfolioCard({ portfolio, loading, onNavigate }: Props) {
  const { t, tf, lang, dir, enumLabel, enumPretty } = useAppTranslation();
  const copy = t.dashboard.portfolio;
  const h = t.dashboard.home;
  const [view, setView] = useState<View>('status');

  const rows = useMemo(() => {
    const byView: Record<View, Row[]> = {
      status: (portfolio?.by_status ?? []).map((b) => ({
        key: b.key,
        label: enumLabel('caseStatus', b.key) || enumPretty(b.key) || b.key,
        count: b.count,
        href: b.href_hint,
      })),
      type: (portfolio?.by_type ?? []).map((b) => ({
        key: b.key,
        label: enumLabel('caseType', b.key) || enumPretty(b.key) || b.key,
        count: b.count,
        href: b.href_hint,
      })),
      lawyer: (portfolio?.by_lawyer ?? []).map((b) => ({
        key: String(b.user_id),
        label: b.name,
        count: b.count,
        href: b.href_hint,
      })),
    };
    return withShares(byView[view]);
  }, [portfolio, view, enumLabel, enumPretty]);

  const subtitle = portfolio
    ? tf(h.portfolio.activeOfTotal, {
        active: formatNumber(portfolio.active_total, lang),
        total: formatNumber(portfolio.total, lang),
      })
    : copy.description;

  return (
    <DashboardCard title={copy.title} subtitle={subtitle} busy={loading}>
      <Tabs value={view} onValueChange={(v) => setView(v as View)} dir={dir}>
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList>
            <TabsTrigger value="status" className="text-caption">{copy.byStatus}</TabsTrigger>
            <TabsTrigger value="type" className="text-caption">{copy.byType}</TabsTrigger>
            <TabsTrigger value="lawyer" className="text-caption">{copy.byLawyer}</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>

      <div className="mt-3">
        {loading && !portfolio ? (
          <RowsSkeleton rows={4} label={copy.loading} />
        ) : !portfolio ? (
          <EmptyState title={copy.empty} />
        ) : rows.length === 0 ? (
          <EmptyState title={copy.emptyBucket} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((row) => (
              <li key={row.key}>
                <button
                  type="button"
                  onClick={() => onNavigate(row.href || '/dashboard/cases')}
                  className={cn(ROW_BUTTON, 'group')}
                  aria-label={tf(h.portfolio.openFiltered, { label: row.label, count: row.count })}
                >
                  <span className="w-28 shrink-0 truncate text-base text-foreground sm:w-36" title={row.label}>
                    {row.label}
                  </span>
                  <span className="relative h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10" aria-hidden>
                    <span
                      className="absolute inset-y-0 start-0 rounded-full bg-jure-400 dark:bg-jure-500"
                      style={{ width: `${row.share}%` }}
                    />
                  </span>
                  <span className="w-10 shrink-0 text-end text-base font-semibold tabular-nums text-foreground">
                    {formatNumber(row.count, lang)}
                  </span>
                  <span className="hidden w-12 shrink-0 text-end text-caption tabular-nums text-muted-foreground sm:inline">
                    {formatPercent(row.share / 100, lang, { maximumFractionDigits: 0 })}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </DashboardCard>
  );
}
