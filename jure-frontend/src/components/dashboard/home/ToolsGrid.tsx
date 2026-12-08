import type { LucideIcon } from 'lucide-react';
import { HintKbd } from '@/components/shortcuts/Kbd';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { DashboardCard } from './DashboardCard';
import { FOCUS_RING } from './dashboardStyles';

export type ToolItem = {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  keys?: string[];
  onClick: () => void;
};

export default function ToolsGrid({ items }: { items: ToolItem[] }) {
  const { t } = useAppTranslation();
  if (items.length === 0) return null;

  return (
    <DashboardCard title={t.dashboard.tools.title} subtitle={t.dashboard.home.tools.subtitle}>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
        {items.map((it) => {
          const isJuria = it.id === 'juria';
          return (
            <li key={it.id} className="min-w-0">
              <button
                type="button"
                onClick={it.onClick}
                title={it.description}
                className={cn(
                  'group relative flex h-full w-full min-w-0 items-start gap-2.5 overflow-hidden rounded-lg border p-2.5 text-start',
                  'transition-colors motion-reduce:transition-none',
                  FOCUS_RING,
                  isJuria
                    ? 'juria-aura-tile border-emerald-300/60 hover:border-violet-400/70 dark:border-emerald-500/30 dark:hover:border-violet-400/40'
                    : cn(
                        'border-slate-200 hover:border-jure-300 hover:bg-jure-50/60',
                        'dark:border-slate-800 dark:hover:border-jure-500/40 dark:hover:bg-jure-500/10',
                      ),
                )}
              >
                {isJuria ? (
                  <span
                    aria-hidden
                    className="juria-aura-orb-a pointer-events-none absolute -end-4 -top-4 h-16 w-16 rounded-full bg-gradient-to-br from-emerald-400/40 to-violet-500/40 blur-xl"
                  />
                ) : null}
                <span
                  className={cn(
                    'relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    isJuria
                      ? 'bg-white/80 shadow-sm shadow-violet-500/20 ring-1 ring-violet-400/25 dark:bg-slate-950/60'
                      : 'bg-slate-100 text-muted-foreground group-hover:text-jure-700 dark:bg-white/5 dark:group-hover:text-jure-200',
                  )}
                >
                  {isJuria ? (
                    <img src="/images/juria-icon.png" alt="" className="h-5 w-5 rounded object-contain" />
                  ) : (
                    <it.icon className="h-4 w-4" aria-hidden />
                  )}
                </span>
                <span className="relative min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={cn(
                        'truncate text-base font-medium',
                        isJuria ? 'juria-aura-text' : 'text-foreground',
                      )}
                    >
                      {it.title}
                    </span>
                    {it.keys ? <HintKbd keys={it.keys} className="ms-auto hidden shrink-0 opacity-70 lg:inline-flex" /> : null}
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-caption text-muted-foreground">{it.description}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </DashboardCard>
  );
}
