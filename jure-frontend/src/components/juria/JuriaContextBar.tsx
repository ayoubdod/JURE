import React, { useState } from 'react';
import { AlertTriangle, Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { JuriaContextSummary, JuriaPermissionLevel, JuriaProject, JuriaResource } from '@/types/juria';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppTranslation } from '@/i18n';
import useJuriaStore from '@/stores/juriaStore';
import useUserStore from '@/stores/userStore';
import { apiJuriaUpdatePermission } from '@/services/juria/api';
import { actorRole, canManageProject, permissionLevel } from '@/components/juria/workspace/juriaLayout';

const RESOURCES: { id: JuriaResource; connected: (ctx?: JuriaContextSummary | null) => boolean }[] = [
  { id: 'CASE', connected: (ctx) => Boolean(ctx?.case) },
  { id: 'DOCUMENTS', connected: (ctx) => (ctx?.documents_count ?? 0) > 0 },
  { id: 'LIBRARY', connected: (ctx) => (ctx?.library_count ?? 0) > 0 },
  { id: 'CALENDAR', connected: (ctx) => Boolean(ctx?.calendar_connected) },
  { id: 'TASKS', connected: (ctx) => Boolean(ctx?.tasks_connected) },
  { id: 'CLIENTS', connected: (ctx) => (ctx?.clients?.length ?? 0) > 0 },
  { id: 'TEAM', connected: (ctx) => (ctx?.team_count ?? 0) > 0 },
];

function sourceCount(ctx?: JuriaContextSummary | null): number {
  if (!ctx) return 0;
  return (
    (ctx.case ? 1 : 0) +
    (ctx.documents_count ?? 0) +
    (ctx.library_count ?? 0) +
    (ctx.calendar_connected ? 1 : 0) +
    (ctx.tasks_connected ? 1 : 0) +
    (ctx.clients?.length ?? 0) +
    (ctx.team_count ? 1 : 0)
  );
}

export function JuriaContextBar({
  project,
  context,
}: {
  project: JuriaProject;
  context?: JuriaContextSummary | null;
}) {
  const { t, tf } = useAppTranslation();
  const c = t.juria.workspace.context;
  const shell = t.juria.workspace.shell;
  const ctx = context ?? project.context;
  const files = useJuriaStore((s) => s.files);
  const setTab = useJuriaStore((s) => s.setActiveTab);
  const loadProject = useJuriaStore((s) => s.loadProjectDetail);
  const userId = useUserStore((s) => s.user?.id);
  const role = actorRole(project, userId);
  const canEdit = canManageProject(role);
  const [busy, setBusy] = useState<string | null>(null);

  const privacyMode = (project.privacy_mode || '').toUpperCase();
  const privacyLabel =
    privacyMode === 'PRIVATE'
      ? c.privacyModePrivate
      : privacyMode === 'PSEUDONYMIZED'
        ? t.juria.workspace.settings.privacyPseudonymized
        : privacyMode === 'STANDARD'
          ? c.privacyModeStandard
          : t.juria.workspace.settings.privacyInherit;

  const count = sourceCount(ctx);
  const ocrFailed = files.some((file) => file.ocr_status === 'FAILED');
  const ocrPending = files.some((file) => file.ocr_status === 'PENDING' || file.ocr_status === 'RUNNING' || file.ocr_status === 'REQUIRED');
  const blocked = RESOURCES.some((row) => row.connected(ctx) && permissionLevel(project, row.id) === 'NONE');
  const warning = ocrFailed || ocrPending || blocked;

  const labels: Record<JuriaResource, string> = {
    CASE: c.case,
    DOCUMENTS: c.documents,
    LIBRARY: c.library,
    CALENDAR: c.calendar,
    TASKS: c.tasks,
    CLIENTS: c.client,
    TEAM: c.team,
  };

  const toggle = async (resource: JuriaResource, level: JuriaPermissionLevel | null) => {
    if (!canEdit || busy) return;
    const next = !level || level === 'NONE' ? 'READ' : 'NONE';
    setBusy(resource);
    try {
      await apiJuriaUpdatePermission(project.id, resource, next);
      await loadProject(project.id);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/80">
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-start text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]',
              warning
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
                : 'border-slate-200 bg-white text-slate-700 hover:border-[#64499D]/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            )}
          >
            {warning ? <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" /> : null}
            <span className="truncate">
              {tf(shell.contextSummary, { count, privacy: privacyLabel })}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(100vw-2rem,22rem)] p-3">
          <ul className="space-y-2">
            {RESOURCES.map((row) => {
              const level = permissionLevel(project, row.id);
              const on = Boolean(level && level !== 'NONE');
              return (
                <li key={row.id} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-slate-800 dark:text-slate-100">{labels[row.id]}</p>
                    <p className="text-[11px] text-slate-500">
                      {row.connected(ctx) ? c.connected : c.notConnected}
                      {level ? ` · ${level}` : ''}
                    </p>
                  </div>
                  <Switch
                    checked={on}
                    disabled={!canEdit || busy === row.id}
                    aria-label={labels[row.id]}
                    onCheckedChange={() => void toggle(row.id, level)}
                  />
                </li>
              );
            })}
          </ul>
          {!canEdit ? <p className="mt-2 text-[11px] text-slate-500">{tf(shell.permissionBlocked, { level: role || 'VIEWER' })}</p> : null}
          {ocrFailed ? <p className="mt-2 text-[12px] text-red-600">{shell.ocrFailed}</p> : null}
          {!ocrFailed && ocrPending ? <p className="mt-2 text-[12px] text-amber-700">{shell.ocrPending}</p> : null}
          <button
            type="button"
            className="mt-3 text-[13px] font-medium text-[#64499D] hover:underline"
            onClick={() => setTab('sources')}
          >
            {shell.manageSources}
          </button>
        </PopoverContent>
      </Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full text-emerald-700 dark:text-emerald-300" aria-label={shell.privacyShield}>
            <Shield className="h-4 w-4" />
          </span>
        </TooltipTrigger>
        <TooltipContent>{shell.privacyShield}</TooltipContent>
      </Tooltip>
    </div>
  );
}
