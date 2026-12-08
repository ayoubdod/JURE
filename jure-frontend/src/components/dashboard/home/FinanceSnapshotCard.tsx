import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DashboardFinanceSnapshot } from '@/services/dashboard/api';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { formatMAD } from '@/utils/formatMAD';
import { financeFigures } from './dashboardHelpers';
import { DashboardCard } from './DashboardCard';
import { FOCUS_RING } from './dashboardStyles';

const MASK = '••••••';

type Props = {
  finance: DashboardFinanceSnapshot;
  hideAmounts: boolean;
  onToggleAmounts: () => void;
  onOpenFinance: () => void;
};

export default function FinanceSnapshotCard({ finance, hideAmounts, onToggleAmounts, onOpenFinance }: Props) {
  const { t, tf, lang } = useAppTranslation();
  const copy = t.dashboard.financeSnapshot;
  const h = t.dashboard.home.finance;
  const f = financeFigures(finance);

  const items = [
    { key: 'invoiced', label: copy.invoiced, value: f.invoiced, tone: 'text-foreground' },
    { key: 'collected', label: copy.collected, value: f.collected, tone: 'text-emerald-700 dark:text-emerald-300' },
    { key: 'outstanding', label: copy.outstanding, value: f.outstanding, tone: 'text-foreground' },
    {
      key: 'overdue',
      label: copy.overdue,
      value: f.overdue,
      tone: f.overdue > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-foreground',
    },
  ];

  const toggleLabel = hideAmounts ? h.showAmounts : h.hideAmounts;

  return (
    <DashboardCard
      title={copy.title}
      subtitle={copy.periodNote}
      action={
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={onToggleAmounts}
            aria-pressed={hideAmounts}
            aria-label={toggleLabel}
            title={toggleLabel}
          >
            {hideAmounts ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={onOpenFinance}
            aria-label={copy.openFinance}
            title={copy.openFinance}
          >
            <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {items.map((it) => {
          const amount = hideAmounts ? MASK : formatMAD(it.value, lang);
          return (
            <button
              key={it.key}
              type="button"
              onClick={onOpenFinance}
              aria-label={`${it.label}: ${amount}`}
              className={cn('min-w-0 rounded-lg px-1 py-1 text-start hover:bg-slate-50 dark:hover:bg-white/5', FOCUS_RING)}
            >
              <span className="block truncate text-caption text-muted-foreground">{it.label}</span>
              <span className={cn('block truncate text-lg font-semibold tabular-nums', it.tone)}>{amount}</span>
            </button>
          );
        })}
      </div>
      {f.collectedPct != null ? (
        <div className="mt-3">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={f.collectedPct}
            aria-label={tf(h.collectedPct, { pct: f.collectedPct })}
          >
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${f.collectedPct}%` }} />
          </div>
          <p className="mt-1 text-caption tabular-nums text-muted-foreground">
            {hideAmounts ? '\u00a0' : tf(h.collectedPct, { pct: f.collectedPct })}
          </p>
        </div>
      ) : null}
    </DashboardCard>
  );
}
