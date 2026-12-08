import {
  Activity,
  Archive,
  Calendar,
  Copy,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Library,
  MessageSquare,
  MoreHorizontal,
  PanelRight,
  PenLine,
  ScrollText,
  Settings2,
  Shield,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { JuriaProject, JuriaTab } from '@/types/juria';
import useJuriaStore from '@/stores/juriaStore';
import useUserStore from '@/stores/userStore';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { JuriaTextPromptDialog } from '@/components/juria/JuriaTextPromptDialog';
import UserAvatar from '@/components/common/UserAvatar';
import { useMemo, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { actorRole, canManageProject, tabBlockedReason } from '@/components/juria/workspace/juriaLayout';

const PRIMARY: JuriaTab[] = ['chat', 'documents', 'artifacts'];
const MORE: JuriaTab[] = ['overview', 'sources', 'case', 'calendar', 'tasks', 'team', 'activity', 'instructions'];

const ICONS: Record<JuriaTab, typeof MessageSquare> = {
  overview: LayoutDashboard,
  chat: MessageSquare,
  sources: Library,
  documents: FileText,
  case: FolderOpen,
  calendar: Calendar,
  tasks: ScrollText,
  team: Users,
  artifacts: PenLine,
  activity: Activity,
  instructions: Settings2,
};

export function JuriaProjectHeader({
  project,
  tab,
  onTab,
  panelOpen,
  onTogglePanel,
}: {
  project: JuriaProject;
  tab: JuriaTab;
  onTab: (t: JuriaTab) => void;
  panelOpen?: boolean;
  onTogglePanel?: () => void;
}) {
  const { t, tf } = useAppTranslation();
  const w = t.juria.workspace;
  const shell = w.shell;
  const update = useJuriaStore((s) => s.updateProject);
  const archive = useJuriaStore((s) => s.archiveProject);
  const remove = useJuriaStore((s) => s.deleteProject);
  const duplicate = useJuriaStore((s) => s.duplicateProject);
  const setActive = useJuriaStore((s) => s.setActiveProject);
  const userId = useUserStore((s) => s.user?.id);
  const [renameOpen, setRenameOpen] = useState(false);
  const role = actorRole(project, userId);
  const canManage = canManageProject(role);
  const manageTip = tf(shell.permissionBlocked, { level: role || 'VIEWER' });

  const visibleMore = useMemo(
    () => MORE.filter((id) => tabBlockedReason(project, id) == null),
    [project]
  );
  const primary = useMemo(
    () => (project.is_simple ? [] : PRIMARY.filter((id) => tabBlockedReason(project, id) == null)),
    [project]
  );

  const client = project.context?.clients?.[0];
  const subtitle = [
    project.linked_case_reference ? `#${project.linked_case_reference}` : project.linked_case_title,
    client ? `${client.first_name} ${client.last_name}`.trim() : '',
    project.jurisdiction_code,
    project.preferred_language?.toUpperCase(),
  ]
    .filter(Boolean)
    .join(' · ');

  const privacyMode = (project.privacy_mode || '').toUpperCase();
  const privacyLabel =
    privacyMode === 'PRIVATE'
      ? w.context.privacyModePrivate
      : privacyMode === 'PSEUDONYMIZED'
        ? w.settings.privacyPseudonymized
        : privacyMode === 'STANDARD'
          ? w.context.privacyModeStandard
          : w.settings.privacyInherit;

  const members = project.members ?? [];
  const shown = members.slice(0, 3);

  const tabButton = (id: JuriaTab) => {
    const Icon = ICONS[id];
    const label = w.tabs[id];
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={tab === id}
        onClick={() => onTab(id)}
        className={cn(
          'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]',
          tab === id ? 'bg-[#64499D] text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
        )}
      >
        <Icon className="h-3.5 w-3.5" />
        {label}
      </button>
    );
  };

  return (
    <header className="shrink-0 border-b border-slate-200/80 bg-white/90 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/80">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => canManage && setRenameOpen(true)}
            disabled={!canManage}
            title={canManage ? w.actions.rename : manageTip}
            className="group flex max-w-full items-center gap-1.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] disabled:cursor-default"
          >
            <h1 dir="auto" className="truncate text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {project.name || w.untitledChat}
            </h1>
            {canManage ? <PenLine className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-500" /> : null}
          </button>
          {subtitle ? <p dir="auto" className="mt-0.5 truncate text-[13px] text-slate-500">{subtitle}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:border-slate-700 dark:text-slate-300"
              >
                <Shield className="h-3.5 w-3.5 text-[#64499D]" />
                {privacyLabel}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 text-[13px]">
              <p className="text-slate-600 dark:text-slate-300">{w.settings.privacyHint}</p>
              {!project.is_simple ? (
                <button type="button" className="mt-2 font-medium text-[#64499D]" onClick={() => onTab('instructions')}>
                  {w.tabs.instructions}
                </button>
              ) : null}
            </PopoverContent>
          </Popover>
          {shown.length > 0 ? (
            <div className="flex items-center">
              {shown.map((member) => (
                <span key={member.id} className="-ms-1 first:ms-0" title={`${member.user.first_name} ${member.user.last_name}`}>
                  <UserAvatar
                    image={member.user.image}
                    firstName={member.user.first_name}
                    lastName={member.user.last_name}
                    email={member.user.email}
                    size="sm"
                  />
                </span>
              ))}
              {members.length > shown.length ? (
                <span className="ms-1 text-[11px] text-slate-500">+{members.length - shown.length}</span>
              ) : null}
            </div>
          ) : null}
          {onTogglePanel && !project.is_simple ? (
            <button
              type="button"
              aria-pressed={panelOpen}
              aria-label={panelOpen ? shell.closePanel : shell.openPanel}
              onClick={onTogglePanel}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:hover:bg-slate-800"
            >
              <PanelRight className="h-4 w-4 rtl:scale-x-[-1]" />
            </button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={shell.more}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:hover:bg-slate-800"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem disabled={!canManage} title={canManage ? undefined : manageTip} onClick={() => setRenameOpen(true)}>
                {w.actions.rename}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canManage} onClick={() => void update(project.id, { is_favorite: !project.is_favorite })}>
                <Star className="me-2 h-3.5 w-3.5" />
                {project.is_favorite ? w.actions.unfavorite : w.actions.favorite}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canManage}
                onClick={() =>
                  void duplicate(project.id).then((id) => {
                    if (id) setActive(id);
                  })
                }
              >
                <Copy className="me-2 h-3.5 w-3.5" />
                {w.actions.duplicate}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canManage}
                onClick={() => {
                  if (window.confirm(tf(w.header.archiveConfirm, { name: project.name }))) void archive(project.id);
                }}
              >
                <Archive className="me-2 h-3.5 w-3.5" />
                {w.actions.archive}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canManage}
                className="text-red-600"
                onClick={() => {
                  if (window.confirm(tf(w.archiveView.deleteConfirm, { name: project.name }))) {
                    void remove(project.id).then(() => setActive(null));
                  }
                }}
              >
                <Trash2 className="me-2 h-3.5 w-3.5" />
                {w.actions.delete}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {primary.length > 0 ? (
        <div className="mt-3 flex items-center gap-1 overflow-x-auto" role="tablist">
          {primary.map(tabButton)}
          {visibleMore.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    'inline-flex shrink-0 items-center rounded-lg px-3 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]',
                    visibleMore.includes(tab) ? 'bg-[#64499D] text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300'
                  )}
                >
                  {shell.more}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {visibleMore.map((id) => (
                  <DropdownMenuItem key={id} onClick={() => onTab(id)}>
                    {w.tabs[id]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
      <JuriaTextPromptDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title={project.is_simple ? w.header.renameChat : w.header.renameProject}
        label={w.header.nameLabel}
        initialValue={project.name}
        confirmLabel={w.actions.save}
        onConfirm={(name) => void update(project.id, { name })}
      />
    </header>
  );
}

