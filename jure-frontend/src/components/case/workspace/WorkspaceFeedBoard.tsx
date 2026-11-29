import { Building2, Phone, Video } from 'lucide-react';
import { formatDate, formatTime, useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import type {
  ConsultationWorkspaceItem,
  ConsultationWorkspaceStage,
} from '@/services/consultations/api';
import WorkspaceOriginBadge from './WorkspaceOriginBadge';
import { WORKSPACE_STAGE_SECTION_STYLE } from './workspaceStages';

const BOARD_STAGES: ConsultationWorkspaceStage[] = [
  'received',
  'to_process',
  'to_confirm',
  'scheduled',
  'completed',
  'cancelled',
];

function Card({
  row,
  onOpen,
}: {
  row: ConsultationWorkspaceItem;
  onOpen: () => void;
}) {
  const { t, enumPretty, lang } = useAppTranslation();
  const copy = t.cases.workspaces.consultation;
  const unified = copy.unified;
  const FormatIcon =
    row.format === 'PHONE' ? Phone : row.format === 'VIDEO' ? Video : Building2;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-lg border border-slate-200/90 bg-white p-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-slate-500">{row.reference}</span>
        {row.format ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
            <FormatIcon className="h-3 w-3" />
            {enumPretty(row.format) || row.format}
          </span>
        ) : null}
      </div>
      <p className="mt-2 text-sm font-semibold leading-snug text-slate-900 dark:text-white">
        {row.title}
      </p>
      <div className="mt-1.5">
        <WorkspaceOriginBadge
          origin={row.origin}
          label={row.origin === 'portal' ? unified.originPortal : unified.originCabinet}
        />
      </div>
      <p className="mt-1.5 truncate text-[11px] text-slate-500">
        {row.clientName || copy.noneDash}
      </p>
      {row.scheduledAt ? (
        <p className="mt-1 text-[11px] tabular-nums text-slate-500">
          {formatDate(row.scheduledAt, lang, { day: 'numeric', month: 'short' })} ·{' '}
          {formatTime(row.scheduledAt, lang, { hour: '2-digit', minute: '2-digit' })}
        </p>
      ) : null}
    </button>
  );
}

export default function WorkspaceFeedBoard({
  rows,
  loading,
  onOpen,
  stageTitle,
}: {
  rows: ConsultationWorkspaceItem[];
  loading: boolean;
  onOpen: (row: ConsultationWorkspaceItem) => void;
  stageTitle: (stage: ConsultationWorkspaceStage) => string;
}) {
  if (loading) {
    return (
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-900" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {BOARD_STAGES.map((stage) => {
        const items = rows.filter((row) => row.stage === stage);
        const style = WORKSPACE_STAGE_SECTION_STYLE[stage];
        return (
          <div
            key={stage}
            className={cn(
              'w-[280px] shrink-0 rounded-xl border border-slate-200/90 border-s-[3px] dark:border-slate-800',
              style.accent,
            )}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <span className={cn('text-[11px] font-semibold uppercase tracking-[0.06em]', style.header)}>
                {stageTitle(stage)}
              </span>
              <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-semibold', style.count)}>
                {items.length}
              </span>
            </div>
            <div className="space-y-2 px-2 pb-3">
              {items.map((row) => (
                <Card key={row.key} row={row} onOpen={() => onOpen(row)} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
