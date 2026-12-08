import type { JuriaPermissionLevel, JuriaProject, JuriaProjectRole, JuriaResource, JuriaTab } from '@/types/juria';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export type DateBucket = 'today' | 'week' | 'earlier';

export type ProjectCluster = {
  key: string;
  label: string;
  projects: JuriaProject[];
};

export type ProjectNavItem =
  | { kind: 'project'; project: JuriaProject }
  | { kind: 'cluster'; cluster: ProjectCluster };

const TABS: JuriaTab[] = [
  'overview',
  'chat',
  'sources',
  'documents',
  'case',
  'calendar',
  'tasks',
  'team',
  'artifacts',
  'activity',
  'instructions',
];

export function isJuriaTab(value: string | null | undefined): value is JuriaTab {
  return Boolean(value && (TABS as string[]).includes(value));
}

export function cleanDisplayTitle(raw: string | null | undefined, max = 50): string {
  let text = (raw || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/!\[[^\]]*]\([^)]*\)/g, ' ');
  text = text.replace(/\[([^\]]*)]\([^)]*\)/g, '$1');
  text = text.replace(/^[\s>#*_`~-]+/gm, ' ');
  text = text.replace(/[#*_`~]+/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= max) return text;
  return `${text.slice(0, max).trim()}…`;
}

/** First strong character decides the block direction. Neutrals (digits, punctuation) are skipped. */
export function firstStrongDir(text: string | null | undefined): 'rtl' | 'ltr' {
  const value = text || '';
  for (const ch of value) {
    if (/\s/.test(ch)) continue;
    if (ARABIC_RE.test(ch)) return 'rtl';
    if (/[A-Za-z\u00C0-\u024F]/.test(ch)) return 'ltr';
    const code = ch.codePointAt(0) ?? 0;
    const isDigit = code >= 0x30 && code <= 0x39;
    const isMark = /[#*_`~>\-•.,;:!?()[\]{}'"\\/|+=&%@]/.test(ch) || (code >= 0x2000 && code <= 0x206f);
    if (isDigit || isMark) continue;
  }
  return ARABIC_RE.test(value) ? 'rtl' : 'ltr';
}

export function duplicateKey(name: string | null | undefined): string {
  const cleaned = (name || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const underscore = cleaned.lastIndexOf('_');
  const stem = underscore >= 8 ? cleaned.slice(0, underscore) : cleaned;
  return stem.toLowerCase();
}

export function duplicateLabel(name: string | null | undefined): string {
  const cleaned = (name || '').replace(/\s+/g, ' ').trim();
  const underscore = cleaned.lastIndexOf('_');
  if (underscore >= 8) return cleaned.slice(0, underscore).trim();
  return cleaned;
}

export function collapseDuplicateProjects(projects: JuriaProject[]): ProjectNavItem[] {
  const groups = new Map<string, JuriaProject[]>();
  const order: string[] = [];
  for (const project of projects) {
    const key = duplicateKey(project.name) || project.id;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)!.push(project);
  }
  return order.map((key) => {
    const list = groups.get(key)!;
    if (list.length < 2) return { kind: 'project' as const, project: list[0] };
    return {
      kind: 'cluster' as const,
      cluster: {
        key,
        label: duplicateLabel(list[0].name) || list[0].name,
        projects: list,
      },
    };
  });
}

function activityTime(project: JuriaProject): number {
  const stamp = Date.parse(project.updated_at || project.created_at || '');
  return Number.isNaN(stamp) ? 0 : stamp;
}

export function sortByActivity(projects: JuriaProject[]): JuriaProject[] {
  return [...projects].sort((a, b) => activityTime(b) - activityTime(a));
}

export function dateBucket(iso: string | null | undefined, now = Date.now()): DateBucket {
  const stamp = Date.parse(iso || '');
  if (Number.isNaN(stamp)) return 'earlier';
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (stamp >= start.getTime()) return 'today';
  const weekAgo = start.getTime() - 6 * 24 * 60 * 60 * 1000;
  if (stamp >= weekAgo) return 'week';
  return 'earlier';
}

export function groupProjects(projects: JuriaProject[], now = Date.now()) {
  const pinned: JuriaProject[] = [];
  const today: JuriaProject[] = [];
  const week: JuriaProject[] = [];
  const earlier: JuriaProject[] = [];
  for (const project of sortByActivity(projects)) {
    if (project.is_favorite) {
      pinned.push(project);
      continue;
    }
    const bucket = dateBucket(project.updated_at, now);
    if (bucket === 'today') today.push(project);
    else if (bucket === 'week') week.push(project);
    else earlier.push(project);
  }
  return { pinned, today, week, earlier };
}

export function projectMatchesQuery(project: JuriaProject, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    project.name,
    project.description,
    project.linked_case_reference,
    project.linked_case_title,
    project.jurisdiction_code,
    project.legal_domain,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

export function relativeAge(
  iso: string | null | undefined,
  now = Date.now()
): { unit: 'now' | 'minutes' | 'hours' | 'days'; count: number } | null {
  const stamp = Date.parse(iso || '');
  if (Number.isNaN(stamp)) return null;
  const delta = Math.max(0, now - stamp);
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return { unit: 'now', count: 0 };
  if (minutes < 60) return { unit: 'minutes', count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: 'hours', count: hours };
  const days = Math.floor(hours / 24);
  return { unit: 'days', count: Math.min(days, 99) };
}

export function actorRole(
  project: Pick<JuriaProject, 'members'>,
  userId?: number | null
): JuriaProjectRole | null {
  if (!userId || !project.members?.length) return null;
  return project.members.find((member) => member.user?.id === userId)?.role ?? null;
}

/** Unknown membership does not invent a restriction. Viewers cannot send. */
export function canSendChat(role: JuriaProjectRole | null): boolean {
  if (!role) return true;
  return role !== 'VIEWER';
}

export function canManageProject(role: JuriaProjectRole | null): boolean {
  if (!role) return true;
  return role === 'OWNER' || role === 'EDITOR';
}

export function permissionLevel(
  project: Pick<JuriaProject, 'permissions'>,
  resource: JuriaResource
): JuriaPermissionLevel | null {
  return project.permissions?.find((row) => row.resource === resource)?.level ?? null;
}

const TAB_RESOURCE: Partial<Record<JuriaTab, JuriaResource>> = {
  documents: 'DOCUMENTS',
  case: 'CASE',
  calendar: 'CALENDAR',
  tasks: 'TASKS',
  team: 'TEAM',
  sources: 'DOCUMENTS',
};

export function tabBlockedReason(
  project: Pick<JuriaProject, 'permissions' | 'is_simple'>,
  tab: JuriaTab
): 'simple' | 'permission' | null {
  if (project.is_simple && tab !== 'chat') return 'simple';
  const resource = TAB_RESOURCE[tab];
  if (!resource) return null;
  if (permissionLevel(project, resource) === 'NONE') return 'permission';
  return null;
}

export function formatBytes(size?: number | null): string {
  if (size == null || !Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 102.4) / 10} KB`;
  return `${Math.round(size / (1024 * 102.4)) / 10} MB`;
}
