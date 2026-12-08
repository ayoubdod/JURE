import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { CountBadge } from './DashboardCard';
import { FOCUS_RING, type CountTone } from './dashboardStyles';

type Props = {
  title: string;
  description: string;
  icon: LucideIcon;
  count: number;
  countLabel: string;
  tone: CountTone;
  loading?: boolean;
  children: ReactNode;
};

/** One-line card with a count badge; the list expands on demand. */
export default function CompactCountCard({ title, description, icon: Icon, count, countLabel, tone, loading, children }: Props) {
  const { t } = useAppTranslation();
  const h = t.dashboard.home.countCard;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const expandable = count > 0 && !loading;

  return (
    <section className="min-w-0 rounded-card border border-slate-200 bg-card dark:border-slate-800" aria-busy={loading || undefined}>
      <button
        type="button"
        onClick={() => expandable && setOpen((v) => !v)}
        aria-expanded={expandable ? open : undefined}
        aria-controls={expandable ? panelId : undefined}
        disabled={!expandable}
        className={cn(
          'flex w-full items-center gap-3 rounded-card px-[var(--dash-card-pad)] py-3 text-start disabled:cursor-default',
          expandable && 'hover:bg-slate-50 dark:hover:bg-white/5',
          FOCUS_RING,
        )}
      >
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-foreground">{title}</span>
          <span className="block truncate text-caption text-muted-foreground">
            {loading ? description : count === 0 ? h.allGood : open ? h.collapse : h.expand}
          </span>
        </span>
        {loading ? (
          <span className="h-5 w-8 animate-pulse rounded-full bg-slate-100 motion-reduce:animate-none dark:bg-white/10" />
        ) : (
          <CountBadge value={count} tone={count > 0 ? tone : 'neutral'} label={countLabel} />
        )}
        {expandable ? (
          <ChevronDown
            className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')}
            aria-hidden
          />
        ) : null}
      </button>
      {expandable && open ? (
        <div id={panelId} className="border-t border-slate-200 px-[var(--dash-card-pad)] py-2 dark:border-slate-800">
          {children}
        </div>
      ) : null}
    </section>
  );
}
