import { cn } from '@/lib/utils';
import type { ConsultationWorkspaceOrigin } from '@/services/consultations/api';

export default function WorkspaceOriginBadge({
  origin,
  label,
}: {
  origin: ConsultationWorkspaceOrigin;
  label: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ring-1',
        origin === 'portal'
          ? 'bg-[#F7F4FF] text-[#64499D] ring-[#64499D]/25'
          : 'bg-slate-50 text-slate-600 ring-slate-200/80 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800',
      )}
    >
      {label}
    </span>
  );
}
