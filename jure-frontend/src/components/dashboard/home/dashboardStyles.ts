import { cn } from '@/lib/utils';

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-jure-600/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background';

export const ROW_BUTTON = cn(
  'flex w-full min-h-[var(--dash-row-min-h)] items-center gap-3 rounded-lg px-2 py-[var(--dash-row-py)] text-start',
  'transition-colors hover:bg-slate-50 dark:hover:bg-white/5 motion-reduce:transition-none',
  FOCUS_RING,
);

export type CountTone = 'neutral' | 'danger' | 'warning' | 'brand';

export const COUNT_TONE: Record<CountTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200',
  danger: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200',
  warning: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200',
  brand: 'bg-jure-100 text-jure-800 dark:bg-jure-500/20 dark:text-jure-200',
};
