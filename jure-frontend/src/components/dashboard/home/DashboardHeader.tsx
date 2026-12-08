import type { ReactNode } from 'react';
import { ChevronDown, Plus, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { HintKbd } from '@/components/shortcuts/Kbd';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import type { DashboardDensity, DashboardWidgetId } from './useDashboardPrefs';

export type HeaderAction = {
  id: string;
  title: string;
  icon: LucideIcon;
  keys?: string[];
  onClick: () => void;
};

type WidgetOption = { id: DashboardWidgetId; label: string; visible: boolean };

type Props = {
  title: string;
  dateLine: string;
  context: string;
  primary?: HeaderAction;
  secondary: HeaderAction[];
  widgets: WidgetOption[];
  density: DashboardDensity;
  onToggleWidget: (id: DashboardWidgetId) => void;
  onDensityChange: (d: DashboardDensity) => void;
  onReset: () => void;
  children?: ReactNode;
};

export default function DashboardHeader({
  title,
  dateLine,
  context,
  primary,
  secondary,
  widgets,
  density,
  onToggleWidget,
  onDensityChange,
  onReset,
}: Props) {
  const { t, dir } = useAppTranslation();
  const h = t.dashboard.home;
  const all = primary ? [primary, ...secondary] : secondary;

  return (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h1 className="truncate text-3xl font-semibold tracking-tight text-foreground md:text-4xl">{title}</h1>
        <p className="mt-0.5 truncate text-base text-muted-foreground">
          <time dateTime={new Date().toISOString().slice(0, 10)}>{dateLine}</time>
          {context ? <span> · {context}</span> : null}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {all.length > 0 ? (
          <>
            <div role="group" aria-label={h.quickCreate} className="hidden items-center gap-2 md:flex">
              {primary ? (
                <Button type="button" size="sm" onClick={primary.onClick} className="gap-1.5">
                  <primary.icon className="h-4 w-4" aria-hidden />
                  {primary.title}
                </Button>
              ) : null}
              {secondary.map((a) => (
                <Button
                  key={a.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={a.onClick}
                  className="gap-1.5"
                  title={a.title}
                >
                  <a.icon className="h-4 w-4" aria-hidden />
                  <span className="hidden xl:inline">{a.title}</span>
                  <span className="sr-only xl:hidden">{a.title}</span>
                </Button>
              ))}
            </div>

            <DropdownMenu dir={dir}>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" className="gap-1 md:hidden">
                  <Plus className="h-4 w-4" aria-hidden />
                  {h.quickCreate}
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {all.map((a) => (
                  <DropdownMenuItem key={a.id} onSelect={a.onClick} className="gap-2">
                    <a.icon className="h-4 w-4" aria-hidden />
                    <span className="flex-1">{a.title}</span>
                    {a.keys ? <HintKbd keys={a.keys} /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null}

        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" size="sm" variant="ghost" aria-label={h.customize} title={h.customize}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 p-3" dir={dir}>
            <p className="text-base font-semibold text-foreground">{h.customizeTitle}</p>

            <p className="mt-3 text-caption font-medium text-muted-foreground">{h.density}</p>
            <ToggleGroup
              type="single"
              value={density}
              onValueChange={(v) => v && onDensityChange(v as DashboardDensity)}
              className="mt-1 justify-start"
              dir={dir}
            >
              <ToggleGroupItem value="comfortable" size="sm" className="text-caption">
                {h.comfortable}
              </ToggleGroupItem>
              <ToggleGroupItem value="compact" size="sm" className="text-caption">
                {h.compact}
              </ToggleGroupItem>
            </ToggleGroup>

            <p className="mt-3 text-caption font-medium text-muted-foreground">{h.widgetsLabel}</p>
            <ul className="mt-1 space-y-1">
              {widgets.map((w) => {
                const id = `dash-widget-${w.id}`;
                return (
                  <li key={w.id} className="flex items-center justify-between gap-2">
                    <label htmlFor={id} className="min-w-0 truncate text-base text-foreground">
                      {w.label}
                    </label>
                    <Switch id={id} checked={w.visible} onCheckedChange={() => onToggleWidget(w.id)} />
                  </li>
                );
              })}
            </ul>
            <Button type="button" variant="link" size="sm" className={cn('mt-2 h-auto px-0')} onClick={onReset}>
              {h.resetLayout}
            </Button>
          </PopoverContent>
        </Popover>
      </div>
    </header>
  );
}
