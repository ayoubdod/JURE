import { Building2, MoreHorizontal, Phone, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatDate, formatTime, useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import type { ConsultationWorkspaceItem } from '@/services/consultations/api';
import { ConsultationStatusBadge } from '@/components/client/ConsultationStatusBadge';
import WorkspaceOriginBadge from './WorkspaceOriginBadge';
import { tdClass } from './consultation-rows';

export function WorkspaceFeedRow({
  row,
  zebra,
  onOpen,
  actions,
}: {
  row: ConsultationWorkspaceItem;
  zebra: boolean;
  onOpen: () => void;
  actions: React.ReactNode;
}) {
  const { t, enumPretty, lang } = useAppTranslation();
  const copy = t.cases.workspaces.consultation;
  const unified = copy.unified;
  const cp = t.clientPortal;
  const FormatIcon =
    row.format === 'PHONE' ? Phone : row.format === 'VIDEO' ? Video : Building2;

  const statusLabel =
    row.kind === 'request'
      ? cp.status[row.status] || row.status
      : enumPretty(row.status) || row.status;

  const domainLabel = row.legalDomain
    ? enumPretty(row.legalDomain)
    : row.legalArea
      ? cp.legalAreas[row.legalArea] || row.legalArea
      : copy.noneDash;

  return (
    <tr
      className={cn(
        'group cursor-pointer border-b border-slate-100 dark:border-slate-800/60',
        zebra ? 'bg-white dark:bg-slate-950' : 'bg-slate-50/40 dark:bg-slate-900/20',
        'hover:bg-[#F7F4FF] hover:shadow-[inset_3px_0_0_0_#64499D] rtl:hover:shadow-[inset_-3px_0_0_0_#64499D] dark:hover:bg-[#24183F]/50',
      )}
      onClick={onOpen}
    >
      <td className={cn(tdClass(), 'font-mono text-[11px] text-slate-600')}>
        <button type="button" className="hover:text-[#64499D] hover:underline" onClick={onOpen}>
          {row.reference || copy.noneDash}
        </button>
        {row.requestReference && row.kind === 'consultation' ? (
          <p className="mt-0.5 text-[10px] text-slate-400">{row.requestReference}</p>
        ) : null}
      </td>
      <td className={tdClass()}>
        <p className="line-clamp-2 font-semibold text-slate-900 dark:text-white">{row.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <WorkspaceOriginBadge
            origin={row.origin}
            label={row.origin === 'portal' ? unified.originPortal : unified.originCabinet}
          />
          {row.kind === 'request' ? (
            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {unified.requestKind}
            </span>
          ) : null}
        </div>
      </td>
      <td className={cn(tdClass(), 'hidden md:table-cell')}>
        <span className="max-w-[13rem] truncate font-medium">{row.clientName || copy.noneDash}</span>
      </td>
      <td className={tdClass()}>
        {row.scheduledAt ? (
          <div className="leading-tight">
            <p className="font-medium text-slate-800 dark:text-zinc-100">
              {formatDate(row.scheduledAt, lang, { day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
            <p className="text-[11px] tabular-nums text-slate-500">
              {formatTime(row.scheduledAt, lang, { hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>
        ) : (
          <span className="text-slate-500">{copy.noneDash}</span>
        )}
      </td>
      <td className={cn(tdClass(), 'hidden md:table-cell')}>
        {row.format ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800">
            <FormatIcon className="h-3 w-3" />
            {cp.formats[row.format] || enumPretty(row.format) || row.format}
          </span>
        ) : (
          copy.noneDash
        )}
      </td>
      <td className={cn(tdClass(), 'hidden lg:table-cell')}>
        <span className="inline-flex rounded bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200/70 dark:bg-zinc-900 dark:text-zinc-300">
          {domainLabel}
        </span>
      </td>
      <td className={cn(tdClass(), 'hidden lg:table-cell')}>
        {row.lawyerName || copy.noneDash}
      </td>
      <td className={tdClass()}>
        {row.kind === 'request' ? (
          <ConsultationStatusBadge quiet status={row.status as never} label={statusLabel} />
        ) : (
          <span className="inline-flex rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 ring-1 ring-slate-200/80 dark:bg-zinc-900 dark:text-zinc-300">
            {statusLabel}
          </span>
        )}
      </td>
      <td className={cn(tdClass(), 'text-end')} onClick={(e) => e.stopPropagation()}>
        {actions}
      </td>
    </tr>
  );
}

export function WorkspaceFeedMobileCard({
  row,
  onOpen,
  actions,
}: {
  row: ConsultationWorkspaceItem;
  onOpen: () => void;
  actions: React.ReactNode;
}) {
  const { t, enumPretty, lang } = useAppTranslation();
  const copy = t.cases.workspaces.consultation;
  const unified = copy.unified;
  const cp = t.clientPortal;
  return (
    <article
      className="bg-white/80 px-4 py-3 dark:bg-slate-950/60"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-mono text-[11px] text-slate-500">{row.reference}</span>
        <div onClick={(e) => e.stopPropagation()}>{actions}</div>
      </div>
      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{row.title}</h3>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <WorkspaceOriginBadge
          origin={row.origin}
          label={row.origin === 'portal' ? unified.originPortal : unified.originCabinet}
        />
        <ConsultationStatusBadge
          quiet
          status={(row.requestStatus || row.status) as never}
          label={
            row.kind === 'request'
              ? cp.status[row.status] || row.status
              : enumPretty(row.status) || row.status
          }
        />
      </div>
      <p className="mt-1.5 text-[12px] text-slate-600">{row.clientName || copy.noneDash}</p>
      {row.scheduledAt ? (
        <p className="mt-1 text-[12px] text-slate-500">
          {formatDate(row.scheduledAt, lang, { day: 'numeric', month: 'short' })} ·{' '}
          {formatTime(row.scheduledAt, lang, { hour: '2-digit', minute: '2-digit' })}
        </p>
      ) : null}
    </article>
  );
}

export function WorkspaceRowActions({
  row,
  onOpen,
  onOpenChat,
}: {
  row: ConsultationWorkspaceItem;
  onOpen: () => void;
  onOpenChat?: () => void;
}) {
  const { t } = useAppTranslation();
  const copy = t.cases.workspaces.consultation;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8">
          <MoreHorizontal className="h-4 w-4" />
          <span className="sr-only">{copy.columns.actions}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onOpen}>{copy.actions.open}</DropdownMenuItem>
        {row.kind === 'request' && onOpenChat ? (
          <DropdownMenuItem onClick={onOpenChat}>{t.clientPortal.admin.openChat}</DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
