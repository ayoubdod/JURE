import { describe, expect, it } from 'vitest';
import {
  buildAgenda,
  buildAttentionRows,
  countByGroup,
  countdownText,
  daysUntil,
  extractBriefingBullets,
  financeFigures,
  groupAttentionRows,
  topByIdle,
  urgencyFor,
  withShares,
} from './dashboardHelpers';
import type { DashboardOverview } from '@/services/dashboard/api';

const NOW = new Date(2026, 11, 5, 8, 30);

const myDay: NonNullable<DashboardOverview['my_day']> = {
  appointments_today: [
    { id: 1, title: 'Client meeting', start_at: '2026-12-05T14:00:00', case_id: 9 },
    { id: 2, title: 'Hearing', start_at: '2026-12-05T09:00:00' },
  ],
  tasks_due_today: [{ id: 10, title: 'Draft brief', time: '', priority: 'high', due_date: '2026-12-05' }],
  tasks_overdue: [{ id: 11, title: 'File appeal', time: '', priority: 'urgent', due_date: '2026-12-01' }],
  upcoming_deadlines: [
    { id: 'a', source_id: 100, title: 'Appeal deadline', date: '2026-12-06', case_id: 9, case_reference: 'C-9' },
    { id: 'b', source_id: 101, title: 'Statement', date: '2026-12-10' },
  ],
};

describe('daysUntil', () => {
  it('treats date-only strings as local days', () => {
    expect(daysUntil('2026-12-05', NOW)).toBe(0);
    expect(daysUntil('2026-12-06', NOW)).toBe(1);
    expect(daysUntil('2026-12-01', NOW)).toBe(-4);
  });

  it('returns null for missing or invalid input', () => {
    expect(daysUntil(null, NOW)).toBeNull();
    expect(daysUntil('nope', NOW)).toBeNull();
  });
});

describe('countdownText', () => {
  const copy = { today: 'T', tomorrow: 'TM', inDays: 'in {count}', overdueOne: 'late 1', overdueDays: 'late {count}' };
  const tf = (s: string, v: Record<string, string | number>) => s.replace('{count}', String(v.count));
  it('formats past, present and future distances', () => {
    expect(countdownText(-4, copy, tf)).toBe('late 4');
    expect(countdownText(-1, copy, tf)).toBe('late 1');
    expect(countdownText(0, copy, tf)).toBe('T');
    expect(countdownText(1, copy, tf)).toBe('TM');
    expect(countdownText(5, copy, tf)).toBe('in 5');
    expect(countdownText(null, copy, tf)).toBe('');
  });
});

describe('urgencyFor', () => {
  it('maps day distance to urgency bands', () => {
    expect(urgencyFor(-1)).toBe('overdue');
    expect(urgencyFor(0)).toBe('urgent');
    expect(urgencyFor(2)).toBe('urgent');
    expect(urgencyFor(3)).toBe('upcoming');
    expect(urgencyFor(5, true)).toBe('overdue');
  });
});

describe('buildAttentionRows', () => {
  it('merges sources, dedupes legacy attention rows and sorts by urgency', () => {
    const rows = buildAttentionRows(
      {
        my_day: myDay,
        attention: [
          { id: 'task-overdue-11', kind: 'task_overdue', title: 'File appeal', entity: { type: 'task', id: 11 } },
          { id: 'x', kind: 'deadline_upcoming', title: 'Orphan', due_date: '2026-12-07', entity: { type: 'deadline', id: 555 } },
        ],
        conflict_review_queue: [{ id: 3, search_query: 'ACME', result_count: 2, status: 'PENDING' }],
      },
      NOW,
    );

    expect(rows.filter((r) => r.task?.id === 11)).toHaveLength(1);
    expect(rows.some((r) => r.title === 'Orphan')).toBe(true);
    expect(rows[0].kind).toBe('task_overdue');
    expect(rows.at(-1)?.title).toBe('Statement');
    expect(rows.find((r) => r.kind === 'conflict_review')?.group).toBe('today');
  });

  it('groups the top N rows and counts all rows', () => {
    const rows = buildAttentionRows({ my_day: myDay }, NOW);
    const grouped = groupAttentionRows(rows, 5);
    expect(grouped.map((g) => g.group)).toEqual(['overdue', 'today', 'week']);
    expect(grouped.reduce((n, g) => n + g.rows.length, 0)).toBe(5);
    expect(countByGroup(rows)).toEqual({ overdue: 1, today: 3, week: 2 });
  });

  it('returns an empty list without data', () => {
    expect(buildAttentionRows(null, NOW)).toEqual([]);
  });
});

describe('buildAgenda', () => {
  it('orders timed entries first, chronologically', () => {
    const today = buildAgenda(myDay, 'today', NOW);
    expect(today.map((e) => e.title)).toEqual(['Hearing', 'Client meeting', 'Draft brief']);
  });

  it('uses deadlines for tomorrow and the week', () => {
    expect(buildAgenda(myDay, 'tomorrow', NOW).map((e) => e.title)).toEqual(['Appeal deadline']);
    expect(buildAgenda(myDay, 'week', NOW)).toHaveLength(5);
  });
});

describe('extractBriefingBullets', () => {
  it('keeps at most 5 cleaned list items', () => {
    const text = '### Today\n- **3** overdue tasks [1]\n* Hearing at 9:00\n1. Deadline [ACME](/x)\n- a\n- b\n- c';
    expect(extractBriefingBullets(text)).toEqual(['3 overdue tasks', 'Hearing at 9:00', 'Deadline ACME', 'a', 'b']);
  });

  it('falls back to the first sentences of prose', () => {
    expect(extractBriefingBullets('# Title\nOne. Two! Three? Four.')).toEqual(['One.', 'Two!', 'Three?']);
  });
});

describe('withShares / financeFigures / topByIdle', () => {
  it('computes sorted shares', () => {
    const rows = withShares([
      { key: 'a', count: 1 },
      { key: 'b', count: 3 },
    ]);
    expect(rows.map((r) => [r.key, r.share])).toEqual([
      ['b', 75],
      ['a', 25],
    ]);
  });

  it('parses formatted amounts and clamps collection ratio', () => {
    const f = financeFigures({
      period: 'ytd',
      year: 2026,
      invoiced: '1 000,00 MAD',
      collected: 400,
      outstanding: 600,
      overdue: '0',
      currency: 'MAD',
    });
    expect(f.invoiced).toBe(1000);
    expect(f.collectedPct).toBe(40);
  });

  it('keeps the most idle items', () => {
    const rows = topByIdle([{ days_idle: 3 }, { days_idle: 300 }, { days_idle: 30 }], 2);
    expect(rows.map((r) => r.days_idle)).toEqual([300, 30]);
  });
});
