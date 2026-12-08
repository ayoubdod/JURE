import { Component, useId, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { devError } from '@/utils/devLog';
import { COUNT_TONE, type CountTone } from './dashboardStyles';

export function CountBadge({ value, tone = 'neutral', label }: { value: ReactNode; tone?: CountTone; label?: string }) {
  return (
    <span
      className={cn(
        'inline-flex min-w-[1.5rem] items-center justify-center rounded-full px-2 py-0.5 text-caption font-semibold tabular-nums',
        COUNT_TONE[tone],
      )}
      aria-label={label}
    >
      {value}
    </span>
  );
}

type CardProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  count?: ReactNode;
  countTone?: CountTone;
  countLabel?: string;
  /** Header end slot: "View all" link, toggles, tabs. */
  action?: ReactNode;
  icon?: LucideIcon;
  iconClassName?: string;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
  busy?: boolean;
};

/** Card anatomy: title + one-line subtitle + optional count badge + header action. */
export function DashboardCard({
  title,
  subtitle,
  count,
  countTone = 'neutral',
  countLabel,
  action,
  icon: Icon,
  iconClassName,
  className,
  bodyClassName,
  children,
  busy,
}: CardProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      className={cn(
        'min-w-0 rounded-card border border-slate-200 bg-card text-card-foreground',
        'transition-shadow hover:shadow-sm motion-reduce:transition-none dark:border-slate-800',
        className,
      )}
    >
      <header className="flex min-w-0 items-start justify-between gap-3 px-[var(--dash-card-pad)] pt-[var(--dash-card-pad)]">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            {Icon ? <Icon className={cn('h-4 w-4 shrink-0 text-muted-foreground', iconClassName)} aria-hidden /> : null}
            <h2 id={headingId} className="truncate text-lg font-semibold leading-6 text-foreground">
              {title}
            </h2>
            {count != null ? <CountBadge value={count} tone={countTone} label={countLabel} /> : null}
          </div>
          {subtitle ? <p className="mt-0.5 truncate text-caption text-muted-foreground">{subtitle}</p> : null}
        </div>
        {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
      </header>
      <div className={cn('px-[var(--dash-card-pad)] pb-[var(--dash-card-pad)] pt-3', bodyClassName)}>{children}</div>
    </section>
  );
}

export function RowsSkeleton({ rows = 3, label }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-2" role="status" aria-live="polite" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-[var(--dash-row-min-h)] animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none dark:bg-white/5"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  icon: Icon = CheckCircle2,
  tone = 'neutral',
  action,
}: {
  title: string;
  hint?: string;
  icon?: LucideIcon;
  tone?: 'neutral' | 'success';
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-slate-50 px-3 py-3 dark:bg-white/5">
      <Icon
        className={cn(
          'h-5 w-5 shrink-0',
          tone === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground',
        )}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="text-base font-medium text-foreground">{title}</p>
        {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function InlineError({ message, retryLabel, onRetry }: { message: string; retryLabel?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-lg bg-rose-50 px-3 py-3 dark:bg-rose-500/10">
      <AlertCircle className="h-5 w-5 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden />
      <p className="min-w-0 flex-1 text-base text-rose-800 dark:text-rose-200">{message}</p>
      {onRetry && retryLabel ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

type BoundaryProps = { children: ReactNode; fallbackMessage: string; retryLabel: string };

/** Isolates a widget so a render error cannot blank the whole dashboard. */
export class WidgetBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    devError('Dashboard widget crashed', error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="rounded-card border border-slate-200 bg-card p-[var(--dash-card-pad)] dark:border-slate-800">
          <InlineError
            message={this.props.fallbackMessage}
            retryLabel={this.props.retryLabel}
            onRetry={() => this.setState({ failed: false })}
          />
        </div>
      );
    }
    return this.props.children;
  }
}
