import type { ConsultationWorkspaceStage } from '@/services/consultations/api';

export const WORKSPACE_STAGE_TABS: Array<{
  id: ConsultationWorkspaceStage | 'all';
  accent: string;
}> = [
  { id: 'all', accent: 'text-slate-700' },
  { id: 'received', accent: 'text-indigo-700' },
  { id: 'to_process', accent: 'text-amber-700' },
  { id: 'to_confirm', accent: 'text-violet-700' },
  { id: 'scheduled', accent: 'text-blue-700' },
  { id: 'completed', accent: 'text-emerald-700' },
  { id: 'cancelled', accent: 'text-rose-700' },
];

export const WORKSPACE_STAGE_SECTION_STYLE: Record<
  ConsultationWorkspaceStage,
  { accent: string; header: string; count: string }
> = {
  received: {
    accent: 'border-s-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/25',
    header: 'text-indigo-800 dark:text-indigo-200',
    count: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200',
  },
  to_process: {
    accent: 'border-s-amber-500 bg-amber-50/70 dark:bg-amber-950/25',
    header: 'text-amber-800 dark:text-amber-200',
    count: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  },
  to_confirm: {
    accent: 'border-s-violet-500 bg-violet-50/70 dark:bg-violet-950/25',
    header: 'text-violet-800 dark:text-violet-200',
    count: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200',
  },
  scheduled: {
    accent: 'border-s-blue-500 bg-blue-50/70 dark:bg-blue-950/25',
    header: 'text-blue-800 dark:text-blue-200',
    count: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200',
  },
  completed: {
    accent: 'border-s-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/25',
    header: 'text-emerald-800 dark:text-emerald-200',
    count: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  },
  cancelled: {
    accent: 'border-s-rose-500 bg-rose-50/70 dark:bg-rose-950/25',
    header: 'text-rose-800 dark:text-rose-200',
    count: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
  },
};
