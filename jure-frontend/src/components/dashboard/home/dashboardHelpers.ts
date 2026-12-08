import type {
  DashboardAppointmentItem,
  DashboardAttentionItem,
  DashboardConflictReviewItem,
  DashboardDeadlineItem,
  DashboardFinanceSnapshot,
  DashboardOverview,
  DashboardTaskItem,
} from '@/services/dashboard/api';
import { parseFormattedMADString } from '@/utils/formatMAD';

export const MS_PER_DAY = 86_400_000;
export const URGENT_WINDOW_DAYS = 2;
export const ATTENTION_PREVIEW_LIMIT = 3;
export const STALE_PREVIEW_LIMIT = 5;
export const WEEK_DAYS = 7;

export type Urgency = 'overdue' | 'urgent' | 'upcoming';
export type AttentionGroup = 'overdue' | 'today' | 'week';

export type AttentionKind =
  | 'task_overdue'
  | 'task_due_today'
  | 'appointment_today'
  | 'deadline_upcoming'
  | 'conflict_review'
  | 'other';

export type AttentionRow = {
  key: string;
  kind: AttentionKind;
  title: string;
  /** ISO date or datetime used for countdown + ordering. */
  date: string | null;
  /** Whole days from today (negative = past). Null when undated. */
  daysUntil: number | null;
  urgency: Urgency;
  group: AttentionGroup;
  caseId?: number | null;
  caseReference?: string | null;
  priority?: string;
  task?: DashboardTaskItem;
  appointment?: DashboardAppointmentItem;
  deadline?: DashboardDeadlineItem;
  conflict?: DashboardConflictReviewItem;
  attention?: DashboardAttentionItem;
};

/** Local calendar day at 00:00, so day math ignores the time of day. */
export function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Parses `YYYY-MM-DD` as a local date (not UTC) and full ISO strings as-is. */
export function parseDashboardDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function daysUntil(value: string | null | undefined, now: Date = new Date()): number | null {
  const d = parseDashboardDate(value);
  if (!d) return null;
  const diff = startOfLocalDay(d).getTime() - startOfLocalDay(now).getTime();
  return Math.round(diff / MS_PER_DAY);
}

export function urgencyFor(days: number | null, forceOverdue = false): Urgency {
  if (forceOverdue || (days != null && days < 0)) return 'overdue';
  if (days != null && days <= URGENT_WINDOW_DAYS) return 'urgent';
  return 'upcoming';
}

export function groupFor(days: number | null, forceOverdue = false): AttentionGroup {
  if (forceOverdue || (days != null && days < 0)) return 'overdue';
  if (days == null || days === 0) return 'today';
  return 'week';
}

export type CountdownCopy = {
  today: string;
  tomorrow: string;
  inDays: string;
  overdueOne: string;
  overdueDays: string;
};

/** "Today", "Tomorrow", "In 3 days", "4 days overdue". */
export function countdownText(
  days: number | null,
  c: CountdownCopy,
  tf: (s: string, v: Record<string, string | number>) => string,
): string {
  if (days == null) return '';
  if (days < -1) return tf(c.overdueDays, { count: Math.abs(days) });
  if (days === -1) return c.overdueOne;
  if (days === 0) return c.today;
  if (days === 1) return c.tomorrow;
  return tf(c.inDays, { count: days });
}

const URGENCY_RANK: Record<Urgency, number> = { overdue: 0, urgent: 1, upcoming: 2 };
const GROUP_ORDER: AttentionGroup[] = ['overdue', 'today', 'week'];

function compareRows(a: AttentionRow, b: AttentionRow): number {
  const u = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
  if (u !== 0) return u;
  const ad = a.daysUntil ?? Number.POSITIVE_INFINITY;
  const bd = b.daysUntil ?? Number.POSITIVE_INFINITY;
  if (ad !== bd) return ad - bd;
  const at = parseDashboardDate(a.date)?.getTime() ?? 0;
  const bt = parseDashboardDate(b.date)?.getTime() ?? 0;
  return at - bt;
}

function entityKey(type: string, id: unknown): string {
  return `${type}:${String(id)}`;
}

/**
 * Merges overdue tasks, today's tasks/appointments, 7-day deadlines and pending conflict
 * reviews into one prioritized list. Legacy `attention` rows not already covered by
 * `my_day` are kept so no item from the API disappears.
 */
export function buildAttentionRows(
  overview: Pick<DashboardOverview, 'my_day' | 'attention' | 'conflict_review_queue'> | null | undefined,
  now: Date = new Date(),
): AttentionRow[] {
  if (!overview) return [];
  const rows: AttentionRow[] = [];
  const seen = new Set<string>();
  const myDay = overview.my_day;

  for (const task of myDay?.tasks_overdue ?? []) {
    const days = daysUntil(task.due_date, now);
    seen.add(entityKey('task', task.id));
    rows.push({
      key: `task-overdue-${task.id}`,
      kind: 'task_overdue',
      title: task.title,
      date: task.due_date ?? null,
      daysUntil: days,
      urgency: 'overdue',
      group: 'overdue',
      priority: task.priority,
      task,
    });
  }

  for (const task of myDay?.tasks_due_today ?? []) {
    const key = entityKey('task', task.id);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      key: `task-today-${task.id}`,
      kind: 'task_due_today',
      title: task.title,
      date: task.due_date ?? null,
      daysUntil: 0,
      urgency: 'urgent',
      group: 'today',
      priority: task.priority,
      task,
    });
  }

  for (const appt of myDay?.appointments_today ?? []) {
    seen.add(entityKey('appointment', appt.id));
    rows.push({
      key: `appointment-${appt.id}`,
      kind: 'appointment_today',
      title: appt.title,
      date: appt.start_at ?? null,
      daysUntil: 0,
      urgency: 'urgent',
      group: 'today',
      caseId: appt.case_id ?? null,
      appointment: appt,
    });
  }

  (myDay?.upcoming_deadlines ?? []).forEach((dl, idx) => {
    const id = dl.source_id ?? dl.id ?? idx;
    seen.add(entityKey('deadline', id));
    const days = daysUntil(dl.date, now);
    rows.push({
      key: `deadline-${dl.source_type ?? 'dl'}-${id}`,
      kind: 'deadline_upcoming',
      title: dl.title || dl.label || '',
      date: dl.date ?? null,
      daysUntil: days,
      urgency: urgencyFor(days),
      group: groupFor(days),
      caseId: dl.case_id ?? null,
      caseReference: dl.case_reference ?? null,
      deadline: dl,
    });
  });

  for (const item of overview.attention ?? []) {
    const type = item.entity?.type ?? 'other';
    const key = entityKey(type, item.entity?.id ?? item.id);
    if (seen.has(key)) continue;
    seen.add(key);
    const forceOverdue = item.kind === 'task_overdue';
    const days = item.kind === 'appointment_today' || item.kind === 'task_due_today'
      ? 0
      : daysUntil(item.due_date, now);
    const kind: AttentionKind =
      item.kind === 'task_overdue' ||
      item.kind === 'task_due_today' ||
      item.kind === 'appointment_today' ||
      item.kind === 'deadline_upcoming'
        ? item.kind
        : 'other';
    rows.push({
      key: `attention-${item.id}`,
      kind,
      title: item.title,
      date: item.due_date ?? null,
      daysUntil: days,
      urgency: urgencyFor(days, forceOverdue),
      group: groupFor(days, forceOverdue),
      attention: item,
    });
  }

  for (const conflict of overview.conflict_review_queue ?? []) {
    rows.push({
      key: `conflict-${conflict.id}`,
      kind: 'conflict_review',
      title: conflict.search_query,
      date: conflict.created ?? null,
      daysUntil: null,
      urgency: 'urgent',
      group: 'today',
      caseId: conflict.matter_id ?? null,
      caseReference: conflict.matter_reference ?? null,
      conflict,
    });
  }

  return rows.sort(compareRows);
}

export type GroupedAttention = { group: AttentionGroup; rows: AttentionRow[] }[];

/** Takes the top `limit` rows by priority, then buckets them for display. */
export function groupAttentionRows(rows: AttentionRow[], limit?: number): GroupedAttention {
  const visible = limit != null ? rows.slice(0, limit) : rows;
  return GROUP_ORDER.map((group) => ({
    group,
    rows: visible.filter((r) => r.group === group),
  })).filter((g) => g.rows.length > 0);
}

export function countByGroup(rows: AttentionRow[]): Record<AttentionGroup, number> {
  const out: Record<AttentionGroup, number> = { overdue: 0, today: 0, week: 0 };
  for (const r of rows) out[r.group] += 1;
  return out;
}

// ---------------------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------------------

export type AgendaRange = 'today' | 'tomorrow' | 'week';
export type AgendaKind = 'appointment' | 'task' | 'deadline';

export type AgendaEntry = {
  key: string;
  kind: AgendaKind;
  title: string;
  /** Datetime (appointments) or date (tasks/deadlines). */
  at: string | null;
  /** True when `at` carries a real time of day. */
  timed: boolean;
  daysUntil: number | null;
  overdue: boolean;
  caseId?: number | null;
  caseReference?: string | null;
  task?: DashboardTaskItem;
  appointment?: DashboardAppointmentItem;
  deadline?: DashboardDeadlineItem;
};

function inRange(days: number | null, range: AgendaRange): boolean {
  if (days == null) return range === 'today';
  if (range === 'today') return days === 0;
  if (range === 'tomorrow') return days === 1;
  return days >= 0 && days < WEEK_DAYS;
}

/**
 * Chronological agenda for a range. Today's appointments/tasks only exist for "today"
 * in the API; deadlines cover the next 7 days.
 */
export function buildAgenda(
  myDay: DashboardOverview['my_day'] | null | undefined,
  range: AgendaRange,
  now: Date = new Date(),
): AgendaEntry[] {
  if (!myDay) return [];
  const out: AgendaEntry[] = [];

  for (const appt of myDay.appointments_today ?? []) {
    const days = appt.start_at ? daysUntil(appt.start_at, now) : 0;
    if (!inRange(days, range)) continue;
    out.push({
      key: `appt-${appt.id}`,
      kind: 'appointment',
      title: appt.title,
      at: appt.start_at ?? null,
      timed: Boolean(appt.start_at),
      daysUntil: days,
      overdue: false,
      caseId: appt.case_id ?? null,
      appointment: appt,
    });
  }

  for (const task of myDay.tasks_due_today ?? []) {
    const days = task.due_date ? daysUntil(task.due_date, now) : 0;
    if (!inRange(days, range)) continue;
    out.push({
      key: `task-${task.id}`,
      kind: 'task',
      title: task.title,
      at: task.due_date ?? null,
      timed: false,
      daysUntil: days,
      overdue: false,
      task,
    });
  }

  (myDay.upcoming_deadlines ?? []).forEach((dl, idx) => {
    const days = daysUntil(dl.date, now);
    if (!inRange(days, range)) return;
    out.push({
      key: `dl-${dl.source_type ?? 'dl'}-${dl.source_id ?? dl.id ?? idx}`,
      kind: 'deadline',
      title: dl.title || dl.label || '',
      at: dl.date ?? null,
      timed: false,
      daysUntil: days,
      overdue: days != null && days < 0,
      caseId: dl.case_id ?? null,
      caseReference: dl.case_reference ?? null,
      deadline: dl,
    });
  });

  return out.sort((a, b) => {
    const ad = a.daysUntil ?? 0;
    const bd = b.daysUntil ?? 0;
    if (ad !== bd) return ad - bd;
    if (a.timed !== b.timed) return a.timed ? -1 : 1;
    const at = parseDashboardDate(a.at)?.getTime() ?? 0;
    const bt = parseDashboardDate(b.at)?.getTime() ?? 0;
    return at - bt;
  });
}

// ---------------------------------------------------------------------------
// Portfolio / finance / stale
// ---------------------------------------------------------------------------

export type ShareRow<T> = T & { share: number };

/** Sorts rows by count (desc) and attaches an integer percentage share. */
export function withShares<T extends { count: number }>(rows: T[]): ShareRow<T>[] {
  const total = rows.reduce((sum, r) => sum + (Number.isFinite(r.count) ? r.count : 0), 0);
  return [...rows]
    .sort((a, b) => b.count - a.count)
    .map((r) => ({ ...r, share: total > 0 ? Math.round((r.count / total) * 100) : 0 }));
}

export function toAmount(value: number | string | null | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return parseFormattedMADString(value) ?? 0;
}

export type FinanceFigures = {
  invoiced: number;
  collected: number;
  outstanding: number;
  overdue: number;
  /** Collected / invoiced, clamped to 0–100. Null when nothing invoiced. */
  collectedPct: number | null;
};

export function financeFigures(finance: DashboardFinanceSnapshot): FinanceFigures {
  const invoiced = toAmount(finance.invoiced);
  const collected = toAmount(finance.collected);
  const pct = invoiced > 0 ? Math.min(100, Math.max(0, Math.round((collected / invoiced) * 100))) : null;
  return {
    invoiced,
    collected,
    outstanding: toAmount(finance.outstanding),
    overdue: toAmount(finance.overdue),
    collectedPct: pct,
  };
}

export const BRIEFING_BULLET_LIMIT = 5;

function stripInlineMarkdown(s: string): string {
  return s
    .replace(/\[(\d+)\]/g, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * First few list items of a markdown briefing; falls back to the first sentences
 * of prose when the text has no list.
 */
export function extractBriefingBullets(text: string | null | undefined, limit = BRIEFING_BULLET_LIMIT): string[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const bullets = lines
    .map((l) => /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(l)?.[1])
    .filter((l): l is string => Boolean(l))
    .map(stripInlineMarkdown)
    .filter(Boolean);
  if (bullets.length > 0) return bullets.slice(0, limit);

  const prose = lines.filter((l) => l.trim() && !/^\s*#/.test(l)).join(' ');
  return (prose.match(/[^.!?؟]+[.!?؟]+/g) ?? [prose])
    .map(stripInlineMarkdown)
    .filter(Boolean)
    .slice(0, Math.min(limit, 3));
}

export function topByIdle<T extends { days_idle?: number | null }>(rows: T[], limit = STALE_PREVIEW_LIMIT): T[] {
  return [...rows].sort((a, b) => (b.days_idle ?? 0) - (a.days_idle ?? 0)).slice(0, limit);
}
