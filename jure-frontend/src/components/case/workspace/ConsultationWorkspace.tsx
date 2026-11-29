'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Calendar,
  CalendarClock,
  LayoutGrid,
  List,
  Plus,
  Scale,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import CompactSearch from '@/components/common/CompactSearch';
import PaginationComponent from '@/components/common/Pagination';
import CaseModal, { CaseModalRef } from '@/components/case/CaseModal';
import {
  WorkspaceEmptyState,
  WorkspaceErrorState,
  WorkspaceKpiStrip,
  WorkspacePageHeader,
} from '@/components/workspace/WorkspaceChrome';
import { usePermission } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/use-toast';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { apiCountCases, apiGetCases } from '@/services/case/api';
import { caseWorkspacePath, navigateToCaseById } from '@/lib/caseRoutes';
import { useConsultationWorkspaceFeed } from '@/hooks/useConsultationWorkspaceFeed';
import {
  consultationRequestPath,
  type ConsultationWorkspaceItem,
  type ConsultationWorkspaceStage,
} from '@/services/consultations/api';
import { thClass } from './consultation-rows';
import WorkspaceFeedBoard from './WorkspaceFeedBoard';
import WorkspaceFeedList from './WorkspaceFeedList';
import {
  WorkspaceFeedMobileCard,
  WorkspaceFeedRow,
  WorkspaceRowActions,
} from './workspace-rows';
import { WORKSPACE_STAGE_TABS } from './workspaceStages';
import '@/styles/workspace-list.css';

const JURE_PURPLE = '#64499D';
const VIEW_KEY = 'jure.consultations.viewMode';
const PAGE_SIZE_KEY = 'jure.consultations.pageSize';

const KPI_ACCENT = {
  today: 'text-indigo-500',
  upcoming: 'text-blue-500',
  followUp: 'text-amber-500',
  converted: 'text-[#64499D]',
  thisMonth: 'text-slate-400',
};

type ConsultationViewMode = 'list' | 'board';

function readView(): ConsultationViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'list';
  } catch {
    return 'list';
  }
}

function readPageSize(): number {
  try {
    const n = parseInt(localStorage.getItem(PAGE_SIZE_KEY) || '', 10);
    return n === 20 || n === 25 || n === 50 || n === 100 ? n : 25;
  } catch {
    return 25;
  }
}

function parseStage(raw: string | null): ConsultationWorkspaceStage | 'all' {
  const value = (raw || 'all').trim();
  if (value === 'all') return 'all';
  if (WORKSPACE_STAGE_TABS.some((tab) => tab.id === value)) {
    return value as ConsultationWorkspaceStage;
  }
  return 'all';
}

export default function ConsultationWorkspace() {
  const { t } = useAppTranslation();
  const copy = t.cases.workspaces.consultation;
  const unified = copy.unified;
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreate = usePermission('cases.create');
  const caseModalRef = useRef<CaseModalRef>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const search = searchParams.get('q') ?? '';
  const stage = parseStage(searchParams.get('stage'));
  const page = Math.max(1, Number(searchParams.get('page') || '1') || 1);
  const [pageSize, setPageSize] = useState(readPageSize);
  const [viewMode, setViewMode] = useState<ConsultationViewMode>(readView);
  const [refreshKey, setRefreshKey] = useState(0);
  const [kpiValues, setKpiValues] = useState<Record<string, number>>({});
  const [todayRows, setTodayRows] = useState<API.Case[]>([]);

  const listPage = viewMode === 'board' ? 1 : page;
  const listPageSize = viewMode === 'board' ? 100 : pageSize;

  const { rows, totalCount, stageCounts, isLoading, loadError, refetch } =
    useConsultationWorkspaceFeed({
      stage,
      search,
      page: listPage,
      pageSize: listPageSize,
      refreshKey,
    });

  const patchParams = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams);
      Object.entries(patch).forEach(([key, value]) => {
        if (!value) next.delete(key);
        else next.set(key, value);
      });
      if (resetPage) next.delete('page');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  useEffect(() => {
    Promise.all([
      apiCountCases({ caseType: 'CONSULTATION', today: true }),
      apiCountCases({ caseType: 'CONSULTATION', upcoming: true }),
      apiCountCases({ caseType: 'CONSULTATION', followUpFilter: 'required' }),
      apiCountCases({ caseType: 'CONSULTATION', converted: '1' }),
      apiCountCases({ caseType: 'CONSULTATION', thisMonth: true }),
    ])
      .then(([today, upcoming, followUp, converted, thisMonth]) => {
        setKpiValues({
          today,
          upcoming,
          followUp,
          converted,
          thisMonth,
        });
      })
      .catch(() => undefined);
  }, [refreshKey]);

  useEffect(() => {
    apiGetCases({
      caseType: 'CONSULTATION',
      today: true,
      page: 1,
      page_size: 8,
      ordering: 'consultationDate',
    })
      .then((res) => setTodayRows(res.data?.results ?? []))
      .catch(() => setTodayRows([]));
  }, [refreshKey]);

  const openCreate = useCallback(() => {
    caseModalRef.current?.show(undefined, { createType: 'CONSULTATION' });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const inField =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (e.key === '/' && !inField && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
      if ((e.key === 'n' || e.key === 'N') && !inField && canCreate && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        openCreate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCreate, openCreate]);

  const openRow = (row: ConsultationWorkspaceItem) => {
    if (row.kind === 'request' && row.requestId) {
      navigate(consultationRequestPath(row.requestId));
      return;
    }
    if (row.caseId) {
      void navigateToCaseById(navigate, row.caseId);
      return;
    }
    toast({ title: t.common.error, variant: 'destructive' });
  };

  const handleViewMode = (mode: ConsultationViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_KEY, mode);
    } catch {
      /* ignore */
    }
  };

  const stageTitle = (key: ConsultationWorkspaceStage) => unified.stages[key];

  const kpis = [
    {
      key: 'today',
      label: copy.kpis.today,
      value: kpiValues.today ?? null,
      hint: copy.kpis.todayHint,
      icon: Calendar,
      accent: KPI_ACCENT.today,
      active: false,
      onClick: () => patchParams({ stage: 'scheduled' }),
    },
    {
      key: 'upcoming',
      label: copy.kpis.scheduled,
      value: kpiValues.upcoming ?? null,
      hint: copy.kpis.scheduledHint,
      icon: CalendarClock,
      accent: KPI_ACCENT.upcoming,
      active: stage === 'scheduled',
      onClick: () => patchParams({ stage: stage === 'scheduled' ? null : 'scheduled' }),
    },
    {
      key: 'followUp',
      label: copy.kpis.followUp,
      value: kpiValues.followUp ?? null,
      hint: copy.kpis.followUpHint,
      icon: Scale,
      accent: KPI_ACCENT.followUp,
      active: false,
      onClick: () => patchParams({ stage: 'to_process' }),
    },
    {
      key: 'converted',
      label: copy.kpis.converted,
      value: kpiValues.converted ?? null,
      hint: copy.kpis.convertedHint,
      icon: Scale,
      accent: KPI_ACCENT.converted,
      active: false,
      onClick: () => patchParams({ stage: 'completed' }),
    },
    {
      key: 'thisMonth',
      label: copy.kpis.thisMonth,
      value: kpiValues.thisMonth ?? null,
      hint: copy.kpis.thisMonthHint,
      icon: Calendar,
      accent: KPI_ACCENT.thisMonth,
      active: false,
      onClick: () => patchParams({ stage: null }),
    },
  ];

  const tableHead = (
    <>
      <th className={thClass()}>{copy.columns.reference}</th>
      <th className={thClass()}>{copy.columns.consultation}</th>
      <th className={cn(thClass(), 'hidden md:table-cell')}>{copy.columns.client}</th>
      <th className={thClass()}>{copy.columns.date}</th>
      <th className={cn(thClass(), 'hidden md:table-cell')}>{copy.columns.format}</th>
      <th className={cn(thClass(), 'hidden lg:table-cell')}>{copy.columns.legalDomain}</th>
      <th className={cn(thClass(), 'hidden lg:table-cell')}>{copy.columns.lawyer}</th>
      <th className={thClass()}>{copy.columns.status}</th>
      <th className={cn(thClass(), 'text-end')}>{copy.columns.actions}</th>
    </>
  );

  const viewToggle = (
    <div
      className="ms-auto inline-flex items-center rounded-md border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-900/50"
      role="group"
      aria-label={copy.viewList}
    >
      <button
        type="button"
        className={cn(
          'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors',
          viewMode === 'list'
            ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
            : 'text-slate-600 hover:bg-white/60 dark:text-slate-400 dark:hover:bg-slate-800/60',
        )}
        onClick={() => handleViewMode('list')}
      >
        <List className="h-3.5 w-3.5" />
        {copy.viewList}
      </button>
      <button
        type="button"
        className={cn(
          'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors',
          viewMode === 'board'
            ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
            : 'text-slate-600 hover:bg-white/60 dark:text-slate-400 dark:hover:bg-slate-800/60',
        )}
        onClick={() => handleViewMode('board')}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        {copy.viewBoard}
      </button>
    </div>
  );

  const emptyState = (
    <WorkspaceEmptyState
      icon={Scale}
      title={search.trim() || stage !== 'all' ? t.cases.empty.noMatch : copy.emptyTitle}
      hint={search.trim() || stage !== 'all' ? t.cases.empty.noMatchHint : copy.emptyHint}
      action={
        search.trim() || stage !== 'all' ? (
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-[12px]"
            onClick={() => setSearchParams(new URLSearchParams(), { replace: true })}
          >
            {t.cases.empty.resetFilters}
          </Button>
        ) : canCreate ? (
          <Button
            size="sm"
            className="h-8 text-[12px] text-white hover:opacity-90"
            style={{ backgroundColor: JURE_PURPLE }}
            onClick={openCreate}
          >
            <Plus className="me-1.5 h-3.5 w-3.5" />
            {copy.newCta}
          </Button>
        ) : undefined
      }
    />
  );

  const errorState = (
    <WorkspaceErrorState
      title={t.cases.errors.fetchFailed}
      description={t.cases.empty.noMatchHint}
      retryLabel={t.cases.errors.retry}
      onRetry={() => setRefreshKey((n) => n + 1)}
    />
  );

  const showTodayStrip = stage === 'all' && todayRows.length > 0 && viewMode === 'list';

  return (
    <TooltipProvider delayDuration={200}>
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-transparent">
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="px-4 pb-8 pt-2 sm:px-5 lg:px-6">
            <WorkspacePageHeader
              title={copy.title}
              subtitle={copy.subtitle}
              actions={
                canCreate ? (
                  <Button
                    size="sm"
                    className="hidden h-9 shrink-0 px-3 text-[13px] font-semibold text-white hover:opacity-90 md:inline-flex"
                    style={{ backgroundColor: JURE_PURPLE }}
                    onClick={openCreate}
                  >
                    <Plus className="me-1.5 h-4 w-4" strokeWidth={2.5} />
                    {copy.newCta}
                  </Button>
                ) : undefined
              }
            />

            <WorkspaceKpiStrip
              items={kpis}
              loading={kpiValues.today == null}
              ariaLabel={copy.title}
            />

            <div
              className="mt-4 flex flex-wrap gap-1.5"
              role="tablist"
              aria-label={unified.stages.all}
            >
              {WORKSPACE_STAGE_TABS.map((tab) => {
                const active = stage === tab.id;
                const count =
                  tab.id === 'all'
                    ? Object.values(stageCounts).reduce((a, b) => a + b, 0)
                    : stageCounts[tab.id];
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() =>
                      patchParams({ stage: tab.id === 'all' ? null : tab.id })
                    }
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors',
                      active
                        ? 'bg-[#64499D] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-[#F1ECFF] hover:text-[#64499D] dark:bg-slate-900 dark:text-slate-300',
                    )}
                  >
                    {unified.stages[tab.id]}
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                        active ? 'bg-white/20' : 'bg-white text-slate-500 dark:bg-slate-800',
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="ws-toolbar-sticky sticky top-0 z-30 mt-4 rounded-xl border border-slate-200/80 bg-background/90 px-3 py-2 backdrop-blur-sm dark:border-slate-800 sm:px-4 sm:py-3">
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                <CompactSearch
                  value={search}
                  onChange={(v) => patchParams({ q: v.trim() || null })}
                  placeholder={copy.searchPlaceholder}
                  ariaLabel={t.cases.searchAria}
                  clearAriaLabel={t.cases.clearSearch}
                  inputRef={searchInputRef}
                />
                {viewToggle}
              </div>
            </div>

            {showTodayStrip ? (
              <div className="mt-4 rounded-xl border border-slate-200/90 bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-slate-800 dark:bg-slate-950">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {copy.todayStrip}
                </p>
                <ul className="space-y-1.5">
                  {todayRows.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                      <span className="font-mono text-[11px] text-slate-500">{c.reference}</span>
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800 dark:text-zinc-100">
                        {c.title}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => navigate(caseWorkspacePath(c))}
                      >
                        {copy.see}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4 pb-3">
              {viewMode === 'board' ? (
                loadError ? (
                  errorState
                ) : (
                  <div className="min-h-[420px]">
                    <WorkspaceFeedBoard
                      rows={rows}
                      loading={isLoading}
                      onOpen={openRow}
                      stageTitle={stageTitle}
                    />
                  </div>
                )
              ) : (
                <WorkspaceFeedList
                  rows={rows}
                  stage={stage}
                  loading={isLoading}
                  empty={emptyState}
                  error={loadError ? errorState : null}
                  tableHead={tableHead}
                  colSpan={9}
                  stageTitle={stageTitle}
                  renderRow={(row, rowIdx) => (
                    <WorkspaceFeedRow
                      key={row.key}
                      row={row}
                      zebra={rowIdx % 2 === 0}
                      onOpen={() => openRow(row)}
                      actions={
                        <WorkspaceRowActions row={row} onOpen={() => openRow(row)} />
                      }
                    />
                  )}
                  renderMobile={(row) => (
                    <WorkspaceFeedMobileCard
                      key={row.key}
                      row={row}
                      onOpen={() => openRow(row)}
                      actions={
                        <WorkspaceRowActions row={row} onOpen={() => openRow(row)} />
                      }
                    />
                  )}
                />
              )}
            </div>
          </div>
        </div>

        {viewMode === 'list' && !loadError ? (
          <PaginationComponent
            currentPage={page}
            totalPages={Math.max(1, Math.ceil(totalCount / pageSize))}
            totalCount={totalCount}
            pageSize={pageSize}
            isLoading={isLoading}
            onPageChange={(p) => patchParams({ page: p > 1 ? String(p) : null }, false)}
            onPageSizeChange={(n) => {
              setPageSize(n);
              try {
                localStorage.setItem(PAGE_SIZE_KEY, String(n));
              } catch {
                /* ignore */
              }
              patchParams({ page: null }, false);
            }}
            itemLabel={copy.paginationLabel}
            pageSizeOptions={[
              { value: '25', label: '25' },
              { value: '20', label: '20 per page' },
              { value: '50', label: '50 per page' },
              { value: '100', label: '100 per page' },
            ]}
          />
        ) : null}

        {canCreate ? (
          <Button
            type="button"
            size="icon"
            className="fixed z-40 h-12 w-12 rounded-full text-white shadow-lg md:hidden bottom-[max(1.25rem,env(safe-area-inset-bottom))] end-4"
            style={{ backgroundColor: JURE_PURPLE }}
            onClick={openCreate}
            aria-label={copy.newCta}
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} />
          </Button>
        ) : null}
      </div>

      <CaseModal
        ref={caseModalRef}
        onSuccess={(updated) => {
          if (updated.parentConsultation?.id) {
            void navigateToCaseById(navigate, updated.parentConsultation.id);
            refetch();
            return;
          }
          refetch();
          setRefreshKey((n) => n + 1);
        }}
      />
    </TooltipProvider>
  );
}
