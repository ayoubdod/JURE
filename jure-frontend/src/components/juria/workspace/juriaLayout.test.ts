import { describe, expect, it } from 'vitest';
import type { JuriaProject } from '@/types/juria';
import {
  cleanDisplayTitle,
  collapseDuplicateProjects,
  dateBucket,
  duplicateKey,
  firstStrongDir,
  groupProjects,
  projectMatchesQuery,
  relativeAge,
} from './juriaLayout';

function project(partial: Partial<JuriaProject> & Pick<JuriaProject, 'id' | 'name'>): JuriaProject {
  return {
    description: '',
    status: 'ACTIVE',
    preferred_language: 'fr',
    jurisdiction_code: 'MA',
    legal_domain: '',
    is_favorite: false,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-05T10:00:00.000Z',
    ...partial,
  };
}

const NOW = Date.parse('2026-12-05T18:00:00.000Z');

describe('juria layout helpers', () => {
  it('strips markdown and trims thread titles without reversing Arabic', () => {
    expect(cleanDisplayTitle('## الملف الخاص\n### تفاصيل')).toBe('الملف الخاص تفاصيل');
    expect(cleanDisplayTitle('# Hello **world**', 8)).toBe('Hello wo…');
    expect(cleanDisplayTitle('')).toBe('');
  });

  it('detects direction from the first strong character', () => {
    expect(firstStrongDir('123. المادة الأولى')).toBe('rtl');
    expect(firstStrongDir('Art. 31 — consommation')).toBe('ltr');
    expect(firstStrongDir('# الملف')).toBe('rtl');
  });

  it('collapses identical titles and shared prefixes', () => {
    const rows = [
      project({ id: '1', name: 'Reading · loi 31-08_Consommation' }),
      project({ id: '2', name: 'Reading · loi 31-08_Transport' }),
      project({ id: '3', name: 'Reading · Data Privacy And GDPR' }),
      project({ id: '4', name: 'Reading · Data Privacy And GDPR' }),
      project({ id: '5', name: 'Hearing notes' }),
    ];
    expect(duplicateKey(rows[0].name)).toBe(duplicateKey(rows[1].name));
    const items = collapseDuplicateProjects(rows);
    expect(items.filter((item) => item.kind === 'cluster')).toHaveLength(2);
    expect(items.filter((item) => item.kind === 'project')).toHaveLength(1);
  });

  it('groups favorites separately and buckets the rest by activity', () => {
    const rows = [
      project({ id: 'pin', name: 'Pinned', is_favorite: true, updated_at: '2026-11-01T10:00:00.000Z' }),
      project({ id: 'today', name: 'Today', updated_at: '2026-12-05T09:00:00.000Z' }),
      project({ id: 'week', name: 'Week', updated_at: '2026-12-02T09:00:00.000Z' }),
      project({ id: 'old', name: 'Old', updated_at: '2026-10-01T09:00:00.000Z' }),
    ];
    const groups = groupProjects(rows, NOW);
    expect(groups.pinned.map((p) => p.id)).toEqual(['pin']);
    expect(groups.today.map((p) => p.id)).toEqual(['today']);
    expect(groups.week.map((p) => p.id)).toEqual(['week']);
    expect(groups.earlier.map((p) => p.id)).toEqual(['old']);
    expect(dateBucket('2026-12-05T01:00:00.000Z', NOW)).toBe('today');
  });

  it('matches a case number and reports a relative age', () => {
    const row = project({
      id: 'c',
      name: 'Matter',
      linked_case_reference: 'C-2024-18',
    });
    expect(projectMatchesQuery(row, '2024-18')).toBe(true);
    expect(projectMatchesQuery(row, 'missing')).toBe(false);
    expect(relativeAge('2026-12-05T17:50:00.000Z', NOW)).toEqual({ unit: 'minutes', count: 10 });
  });
});
