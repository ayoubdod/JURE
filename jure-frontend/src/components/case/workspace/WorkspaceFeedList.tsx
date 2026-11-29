import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type {
  ConsultationWorkspaceItem,
  ConsultationWorkspaceStage,
} from '@/services/consultations/api';
import { WORKSPACE_STAGE_SECTION_STYLE, WORKSPACE_STAGE_TABS } from './workspaceStages';

function SectionHeader({
  title,
  count,
  open,
  onToggle,
  headerClass,
  countClass,
}: {
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  headerClass: string;
  countClass: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={cn(
        'flex w-full items-center justify-between gap-2 px-3 py-2.5 text-start',
        'border-b border-slate-200/80 dark:border-slate-800/80',
        'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40',
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 transition-transform duration-200',
            headerClass,
            !open && '-rotate-90 rtl:rotate-90',
          )}
          aria-hidden
        />
        <span className={cn('text-[11px] font-semibold uppercase tracking-[0.06em]', headerClass)}>
          {title}
        </span>
      </span>
      <span
        className={cn(
          'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
          countClass,
        )}
      >
        {count}
      </span>
    </button>
  );
}

const STORAGE_KEY = 'jure.consultations.workspace.sections';

function readOpen(): Record<ConsultationWorkspaceStage, boolean> {
  const defaults = Object.fromEntries(
    WORKSPACE_STAGE_TABS.filter((t) => t.id !== 'all').map((t) => [t.id, true]),
  ) as Record<ConsultationWorkspaceStage, boolean>;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Partial<typeof defaults>) };
  } catch {
    return defaults;
  }
}

export default function WorkspaceFeedList({
  rows,
  stage,
  loading,
  empty,
  error,
  tableHead,
  colSpan,
  renderRow,
  renderMobile,
  stageTitle,
}: {
  rows: ConsultationWorkspaceItem[];
  stage: ConsultationWorkspaceStage | 'all';
  loading: boolean;
  empty: ReactNode;
  error: ReactNode | null;
  tableHead: ReactNode;
  colSpan: number;
  renderRow: (row: ConsultationWorkspaceItem, rowIdx: number) => ReactNode;
  renderMobile: (row: ConsultationWorkspaceItem) => ReactNode;
  stageTitle: (stage: ConsultationWorkspaceStage) => string;
}) {
  const [openMap, setOpenMap] = useState(readOpen);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(openMap));
    } catch {
      /* ignore */
    }
  }, [openMap]);

  if (loading || error || rows.length === 0) {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-slate-800 dark:bg-slate-950">
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[880px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/90">
                {tableHead}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse border-b border-slate-100">
                    <td className="h-12 px-4" colSpan={colSpan}>
                      <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={colSpan}>{error || empty}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="sm:hidden">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[88px] animate-pulse border-b border-slate-100 bg-white dark:border-slate-800 dark:bg-slate-950"
                />
              ))
            : error || empty}
        </div>
      </div>
    );
  }

  if (stage !== 'all') {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-slate-800 dark:bg-slate-950">
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[880px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/90">
                {tableHead}
              </tr>
            </thead>
            <tbody>{rows.map((row, i) => renderRow(row, i))}</tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
          {rows.map((row) => (
            <div key={row.key}>{renderMobile(row)}</div>
          ))}
        </div>
      </div>
    );
  }

  const stages = (Object.keys(WORKSPACE_STAGE_SECTION_STYLE) as ConsultationWorkspaceStage[]).filter(
    (key) => rows.some((row) => row.stage === key),
  );

  return (
    <div className="space-y-3">
      {stages.map((key) => {
        const style = WORKSPACE_STAGE_SECTION_STYLE[key];
        const items = rows.filter((row) => row.stage === key);
        const isOpen = openMap[key];
        return (
          <div
            key={key}
            className={cn(
              'overflow-hidden rounded-xl border border-slate-200/90 border-s-[3px] shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-slate-800',
              style.accent,
            )}
          >
            <SectionHeader
              title={stageTitle(key)}
              count={items.length}
              open={isOpen}
              onToggle={() => setOpenMap((prev) => ({ ...prev, [key]: !prev[key] }))}
              headerClass={style.header}
              countClass={style.count}
            />
            {isOpen ? (
              <>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full min-w-[880px]">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-white/70 dark:border-slate-800 dark:bg-slate-950/50">
                        {tableHead}
                      </tr>
                    </thead>
                    <tbody>{items.map((row, i) => renderRow(row, i))}</tbody>
                  </table>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
                  {items.map((row) => (
                    <div key={row.key}>{renderMobile(row)}</div>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
