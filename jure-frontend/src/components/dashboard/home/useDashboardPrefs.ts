import { useCallback, useEffect, useState } from 'react';

export const DASHBOARD_PREFS_STORAGE_KEY = 'jure.dashboard.prefs.v1';

export const DASHBOARD_WIDGET_IDS = [
  'attention',
  'kpis',
  'agenda',
  'portfolio',
  'recent',
  'assistant',
  'finance',
  'stale',
  'team',
  'conflicts',
  'tools',
] as const;

export type DashboardWidgetId = (typeof DASHBOARD_WIDGET_IDS)[number];
export type DashboardDensity = 'comfortable' | 'compact';

export type DashboardPrefs = {
  density: DashboardDensity;
  hidden: DashboardWidgetId[];
  hideAmounts: boolean;
};

const DEFAULT_PREFS: DashboardPrefs = { density: 'comfortable', hidden: [], hideAmounts: false };

function isWidgetId(v: unknown): v is DashboardWidgetId {
  return typeof v === 'string' && (DASHBOARD_WIDGET_IDS as readonly string[]).includes(v);
}

function readPrefs(): DashboardPrefs {
  try {
    const raw = localStorage.getItem(DASHBOARD_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<DashboardPrefs>;
    return {
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter(isWidgetId) : [],
      hideAmounts: parsed.hideAmounts === true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function useDashboardPrefs() {
  const [prefs, setPrefs] = useState<DashboardPrefs>(readPrefs);

  useEffect(() => {
    try {
      localStorage.setItem(DASHBOARD_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore quota / private mode
    }
  }, [prefs]);

  const isVisible = useCallback((id: DashboardWidgetId) => !prefs.hidden.includes(id), [prefs.hidden]);

  const toggleWidget = useCallback((id: DashboardWidgetId) => {
    setPrefs((p) => ({
      ...p,
      hidden: p.hidden.includes(id) ? p.hidden.filter((h) => h !== id) : [...p.hidden, id],
    }));
  }, []);

  const setDensity = useCallback((density: DashboardDensity) => setPrefs((p) => ({ ...p, density })), []);
  const toggleAmounts = useCallback(() => setPrefs((p) => ({ ...p, hideAmounts: !p.hideAmounts })), []);
  const reset = useCallback(() => setPrefs(DEFAULT_PREFS), []);

  return { prefs, isVisible, toggleWidget, setDensity, toggleAmounts, reset };
}
