import React, { useMemo, useState } from 'react';
import {
  Archive,
  ChevronRight,
  Folder,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Shield,
  Star,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import useJuriaStore from '@/stores/juriaStore';
import useUserStore from '@/stores/userStore';
import { useDebounce } from '@/hooks/use-debounce';
import type { JuriaProject } from '@/types/juria';
import { useAppTranslation } from '@/i18n';
import { JuriaTextPromptDialog } from '@/components/juria/JuriaTextPromptDialog';
import {
  actorRole,
  canManageProject,
  collapseDuplicateProjects,
  groupProjects,
  projectMatchesQuery,
  relativeAge,
  type ProjectCluster,
  type ProjectNavItem,
} from '@/components/juria/workspace/juriaLayout';

function isEmptySimpleChat(p: JuriaProject) {
  return Boolean(p.is_simple) && (p.message_count ?? 0) === 0;
}

export function JuriaProjectSidebar({
  onNewProject,
  onQuickChat,
  quickBusy,
  onOpenProject,
  onCollapse,
  onExpand,
  variant = 'full',
}: {
  onNewProject: () => void;
  onQuickChat?: () => void;
  quickBusy?: boolean;
  onOpenProject?: (id: string) => void;
  onCollapse?: () => void;
  onExpand?: () => void;
  variant?: 'full' | 'compact' | 'rail';
}) {
  const { t, tf } = useAppTranslation();
  const w = t.juria.workspace;
  const shell = w.shell;
  const projects = useJuriaStore((s) => s.projects);
  const archivedProjects = useJuriaStore((s) => s.archivedProjects);
  const activeId = useJuriaStore((s) => s.activeProjectId);
  const setActive = useJuriaStore((s) => s.setActiveProject);
  const openProject = onOpenProject ?? setActive;
  const archiveView = useJuriaStore((s) => s.archiveView);
  const setArchiveView = useJuriaStore((s) => s.setArchiveView);
  const loadArchived = useJuriaStore((s) => s.loadArchivedProjects);
  const usage = useJuriaStore((s) => s.usage);
  const listLoading = useJuriaStore((s) => s.listLoading);
  const update = useJuriaStore((s) => s.updateProject);
  const archive = useJuriaStore((s) => s.archiveProject);
  const restore = useJuriaStore((s) => s.restoreProject);
  const remove = useJuriaStore((s) => s.deleteProject);
  const userId = useUserStore((s) => s.user?.id);
  const [search, setSearch] = useState('');
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [openClusters, setOpenClusters] = useState<Record<string, boolean>>({});
  const [rename, setRename] = useState<JuriaProject | null>(null);
  const debounced = useDebounce(search, 250);

  const listed = useMemo(
    () => projects.filter((p) => !isEmptySimpleChat(p) && projectMatchesQuery(p, debounced)),
    [projects, debounced]
  );
  const groups = useMemo(() => groupProjects(listed), [listed]);
  const archived = useMemo(
    () => archivedProjects.filter((p) => projectMatchesQuery(p, debounced)),
    [archivedProjects, debounced]
  );

  const sections: { id: string; title: string; items: ProjectNavItem[] }[] = [
    { id: 'pinned', title: shell.pinned, items: collapseDuplicateProjects(groups.pinned) },
    { id: 'today', title: shell.today, items: collapseDuplicateProjects(groups.today) },
    { id: 'week', title: shell.last7, items: collapseDuplicateProjects(groups.week) },
    { id: 'earlier', title: shell.earlier, items: collapseDuplicateProjects(groups.earlier) },
  ].filter((section) => section.items.length > 0);

  const showUsage = Boolean(usage && ((usage.total_messages ?? 0) > 0 || (usage.total_tokens ?? 0) > 0));

  if (variant === 'rail') {
    return (
      <aside className="relative z-[1] hidden w-12 shrink-0 flex-col items-center border-e border-slate-200/80 bg-white/90 py-2 dark:border-slate-800 dark:bg-slate-950/80 md:flex">
        <RailIconButton label={w.expandSidebar} onClick={onExpand}>
          <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" />
        </RailIconButton>
        <img src="/images/juria-icon.png" alt="" className="mt-2 h-7 w-7 rounded-lg object-contain ring-1 ring-[#64499D]/20" />
        <div className="mt-3 flex flex-col items-center gap-1">
          <RailIconButton label={w.newProject} onClick={onNewProject}>
            <Plus className="h-4 w-4" />
          </RailIconButton>
          {onQuickChat ? (
            <RailIconButton label={quickBusy ? w.quickChatCreating : w.quickChat} onClick={onQuickChat} disabled={quickBusy}>
              <MessageSquare className="h-4 w-4" />
            </RailIconButton>
          ) : null}
        </div>
        <div className="my-2 h-px w-6 bg-slate-200 dark:bg-slate-800" />
        <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5">
          {listed.slice(0, 12).map((p) => {
            const Icon = p.is_simple ? MessageSquare : Folder;
            return (
              <RailIconButton key={p.id} label={p.name || w.untitledChat} active={p.id === activeId && !archiveView} onClick={() => openProject(p.id)}>
                <Icon className="h-4 w-4" />
              </RailIconButton>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside
      className={cn(
        'flex h-full min-h-0 w-[280px] max-w-full flex-col border-e border-slate-200/80 bg-white/90 dark:border-slate-800 dark:bg-slate-950/80',
        variant === 'compact' && 'w-full sm:w-[220px]'
      )}
    >
      <div className="shrink-0 border-b border-slate-100 px-3 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <img src="/images/juria-icon.png" alt="" className="h-7 w-7 rounded-lg object-contain ring-1 ring-[#64499D]/20" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold tracking-[0.12em] text-slate-900 dark:text-white">JURIA</p>
            <p className="text-[11px] text-slate-500">{w.tagline}</p>
          </div>
          {onCollapse ? (
            <button
              type="button"
              onClick={onCollapse}
              className="hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] md:inline-flex"
              aria-label={w.collapseSidebar}
            >
              <PanelLeftClose className="h-4 w-4 rtl:rotate-180" />
            </button>
          ) : null}
        </div>
        <Button size="sm" className="mt-3 h-9 w-full gap-1 bg-[#64499D] text-[13px] hover:bg-[#4D3680]" onClick={onNewProject}>
          <Plus className="h-3.5 w-3.5" />
          {w.newProject}
        </Button>
        {onQuickChat ? (
          <Button size="sm" variant="outline" className="mt-2 h-9 w-full gap-1 text-[13px]" disabled={quickBusy} onClick={onQuickChat}>
            <MessageSquare className="h-3.5 w-3.5" />
            {quickBusy ? w.quickChatCreating : w.quickChat}
          </Button>
        ) : null}
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={w.searchProjects}
            aria-label={w.searchProjects}
            className="h-9 ps-9 text-[13px]"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {listLoading ? (
          <div className="space-y-2 px-1 py-2" aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-11 motion-safe:animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : null}
        {!listLoading && listed.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <Folder className="mx-auto mb-2 h-8 w-8 text-[#64499D]/40" />
            <p className="text-[13px] font-medium text-slate-700 dark:text-slate-200">{w.emptyHint}</p>
            <Button size="sm" className="mt-3 bg-[#64499D] hover:bg-[#4D3680]" onClick={onNewProject}>
              {w.newProject}
            </Button>
          </div>
        ) : null}
        {sections.map((section) => (
          <section key={section.id} className="mb-3">
            <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {section.title}
              <span className="ms-1 font-normal">{section.items.length}</span>
            </p>
            <div className="space-y-0.5">
              {section.items.map((item) =>
                item.kind === 'project' ? (
                  <ProjectRow
                    key={item.project.id}
                    project={item.project}
                    active={item.project.id === activeId && !archiveView}
                    userId={userId}
                    onOpen={openProject}
                    onRename={setRename}
                    onFavorite={(p) => void update(p.id, { is_favorite: !p.is_favorite })}
                    onArchive={(p) => void archive(p.id)}
                    onDelete={(p) => {
                      if (window.confirm(tf(w.archiveView.deleteConfirm, { name: p.name }))) void remove(p.id);
                    }}
                  />
                ) : (
                  <ClusterRows
                    key={item.cluster.key}
                    cluster={item.cluster}
                    open={Boolean(openClusters[`${section.id}:${item.cluster.key}`])}
                    onToggle={() =>
                      setOpenClusters((prev) => ({
                        ...prev,
                        [`${section.id}:${item.cluster.key}`]: !prev[`${section.id}:${item.cluster.key}`],
                      }))
                    }
                    activeId={activeId}
                    archiveView={archiveView}
                    userId={userId}
                    onOpen={openProject}
                    onRename={setRename}
                    onFavorite={(p) => void update(p.id, { is_favorite: !p.is_favorite })}
                    onArchive={(p) => void archive(p.id)}
                    onDelete={(p) => {
                      if (window.confirm(tf(w.archiveView.deleteConfirm, { name: p.name }))) void remove(p.id);
                    }}
                  />
                )
              )}
            </div>
          </section>
        ))}
        <section>
          <div className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[13px] text-slate-600 dark:text-slate-300">
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-start hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:hover:bg-slate-800/70"
              onClick={() => {
                setArchivedOpen((v) => !v);
                void loadArchived();
              }}
            >
              <Archive className="h-3.5 w-3.5" />
              <span className="flex-1">{w.archived}</span>
              <ChevronRight className={cn('h-3.5 w-3.5 rtl:rotate-180', archivedOpen && 'rotate-90 rtl:rotate-90')} />
            </button>
            <button
              type="button"
              className="rounded-md px-1.5 py-1 text-[11px] text-[#64499D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]"
              onClick={() => {
                setArchiveView(true);
                void loadArchived();
              }}
            >
              {w.actions.open}
            </button>
          </div>
          {archivedOpen
            ? archived.map((p) => (
                <ProjectRow
                  key={p.id}
                  project={p}
                  active={p.id === activeId}
                  userId={userId}
                  onOpen={openProject}
                  onRename={setRename}
                  onFavorite={(row) => void update(row.id, { is_favorite: !row.is_favorite })}
                  archiveLabel={w.actions.restore}
                  onArchive={(row) => void restore(row.id)}
                  onDelete={(row) => {
                    if (window.confirm(tf(w.archiveView.deleteConfirm, { name: row.name }))) void remove(row.id);
                  }}
                />
              ))
            : null}
        </section>
      </div>

      {showUsage && usage ? (
        <div className="shrink-0 border-t border-slate-100 px-3 py-2 dark:border-slate-800">
          <p className="text-[11px] text-slate-500">
            {tf(shell.usageLabel, { messages: usage.total_messages, tokens: usage.total_tokens })}
          </p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
            <div
              className="h-full rounded-full bg-[#64499D]"
              style={{ width: `${Math.min(100, Math.max(6, usage.total_messages))}%` }}
            />
          </div>
        </div>
      ) : null}
      <JuriaTextPromptDialog
        open={Boolean(rename)}
        onOpenChange={(v) => {
          if (!v) setRename(null);
        }}
        title={rename?.is_simple ? w.header.renameChat : w.header.renameProject}
        label={w.header.nameLabel}
        initialValue={rename?.name || ''}
        confirmLabel={w.actions.save}
        onConfirm={(name) => {
          if (rename) void update(rename.id, { name });
        }}
      />
    </aside>
  );
}

function ClusterRows({
  cluster,
  open,
  onToggle,
  activeId,
  archiveView,
  userId,
  onOpen,
  onRename,
  onFavorite,
  onArchive,
  onDelete,
}: {
  cluster: ProjectCluster;
  open: boolean;
  onToggle: () => void;
  activeId: string | null;
  archiveView: boolean;
  userId?: number | null;
  onOpen: (id: string) => void;
  onRename: (p: JuriaProject) => void;
  onFavorite: (p: JuriaProject) => void;
  onArchive: (p: JuriaProject) => void;
  onDelete: (p: JuriaProject) => void;
}) {
  const { t, tf } = useAppTranslation();
  const shell = t.juria.workspace.shell;
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start hover:bg-slate-50 dark:hover:bg-slate-800/70"
        aria-expanded={open}
      >
        <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-slate-400 rtl:rotate-180', open && 'rotate-90 rtl:rotate-90')} />
        <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span dir="auto" className="line-clamp-1 flex-1 text-[13px] font-medium text-slate-800 dark:text-slate-100">
          {tf(shell.duplicateLabel, { title: cluster.label, count: cluster.projects.length })}
        </span>
      </button>
      {open
        ? cluster.projects.map((project) => (
            <div key={project.id} className="ps-4">
              <ProjectRow
                project={project}
                active={project.id === activeId && !archiveView}
                userId={userId}
                onOpen={onOpen}
                onRename={onRename}
                onFavorite={onFavorite}
                onArchive={onArchive}
                onDelete={onDelete}
              />
            </div>
          ))
        : null}
    </div>
  );
}

function ProjectRow({
  project,
  active,
  userId,
  onOpen,
  onRename,
  onFavorite,
  onArchive,
  onDelete,
  archiveLabel,
}: {
  project: JuriaProject;
  active: boolean;
  userId?: number | null;
  onOpen: (id: string) => void;
  onRename: (p: JuriaProject) => void;
  onFavorite: (p: JuriaProject) => void;
  onArchive: (p: JuriaProject) => void;
  onDelete: (p: JuriaProject) => void;
  archiveLabel?: string;
}) {
  const { t, tf } = useAppTranslation();
  const w = t.juria.workspace;
  const shell = w.shell;
  const Icon = project.is_simple ? MessageSquare : Folder;
  const age = relativeAge(project.updated_at);
  const ageLabel =
    age?.unit === 'now'
      ? shell.relativeNow
      : age?.unit === 'minutes'
        ? tf(shell.relativeMinutes, { count: age.count })
        : age?.unit === 'hours'
          ? tf(shell.relativeHours, { count: age.count })
          : age?.unit === 'days'
            ? tf(shell.relativeDays, { count: age.count })
            : '';
  const privacy = (project.privacy_mode || '').toUpperCase();
  const showShield = privacy === 'PSEUDONYMIZED' || privacy === 'PRIVATE';
  const canManage = canManageProject(actorRole(project, userId));
  const title = project.name || w.untitledChat;
  const badge = project.linked_case_reference || (!project.is_simple ? project.jurisdiction_code : '');

  return (
    <div
      className={cn(
        'group flex items-center gap-1 rounded-lg pe-1 [content-visibility:auto] [contain-intrinsic-size:auto_52px]',
        active ? 'bg-[#64499D]/[0.08] ring-1 ring-[#64499D]/15' : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(project.id)}
        title={title}
        className="flex min-w-0 flex-1 items-start gap-2 px-2.5 py-2 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]"
      >
        <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', active ? 'text-[#64499D]' : 'text-slate-400')} />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="line-clamp-1 block text-[13px] font-medium text-slate-900 dark:text-slate-100">
            {title}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
            {badge ? <span className="truncate">{badge}</span> : null}
            {ageLabel ? <span className="shrink-0">{ageLabel}</span> : null}
            {showShield ? <Shield className="h-3 w-3 text-emerald-600" aria-label={shell.privacyShield} /> : null}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
        <IconButton label={project.is_favorite ? w.actions.unfavorite : w.actions.favorite} disabled={!canManage} onClick={() => onFavorite(project)}>
          <Star className={cn('h-3.5 w-3.5', project.is_favorite && 'fill-amber-400 text-amber-400')} />
        </IconButton>
        <IconButton label={w.actions.rename} disabled={!canManage} onClick={() => onRename(project)}>
          <Pencil className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton label={archiveLabel || w.actions.archive} disabled={!canManage} onClick={() => onArchive(project)}>
          <Archive className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton label={w.actions.delete} disabled={!canManage} onClick={() => onDelete(project)}>
          <Trash2 className="h-3.5 w-3.5" />
        </IconButton>
      </div>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] disabled:opacity-30 dark:hover:bg-slate-900"
    >
      {children}
    </button>
  );
}

export function RailIconButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const { dir } = useAppTranslation();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]',
            active ? 'bg-[#64499D]/10 text-[#64499D] ring-1 ring-[#64499D]/20' : 'text-slate-500 hover:bg-slate-100 hover:text-[#64499D] dark:text-slate-400 dark:hover:bg-slate-800',
            disabled && 'pointer-events-none opacity-50'
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side={dir === 'rtl' ? 'left' : 'right'} className="max-w-[220px]">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
