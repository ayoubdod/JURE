import { X } from 'lucide-react';
import useJuriaStore from '@/stores/juriaStore';
import { useAppTranslation } from '@/i18n';
import { cleanDisplayTitle } from '@/components/juria/workspace/juriaLayout';
import type { JuriaProject } from '@/types/juria';

export function WorkspaceDrawer({ project, onClose }: { project: JuriaProject; onClose: () => void }) {
  const { t } = useAppTranslation();
  const shell = t.juria.workspace.shell;
  const chat = t.juria.workspace.chat;
  const threads = useJuriaStore((s) => s.threads);
  const activeThreadId = useJuriaStore((s) => s.activeThreadId);
  const setActiveThread = useJuriaStore((s) => s.setActiveThread);
  const setTab = useJuriaStore((s) => s.setActiveTab);
  const artifacts = useJuriaStore((s) => s.artifacts);

  return (
    <aside className="absolute inset-y-0 end-0 z-20 flex w-[min(100%,360px)] flex-col border-s border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
        <p dir="auto" className="truncate text-sm font-semibold">{project.name || shell.openPanel}</p>
        <button
          type="button"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:hover:bg-slate-800"
          aria-label={shell.closePanel}
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{chat.threads}</p>
        <ul className="space-y-1">
          {threads.map((thread) => {
            const title = cleanDisplayTitle(thread.title) || chat.untitledThread;
            return (
              <li key={thread.id}>
                <button
                  type="button"
                  dir="auto"
                  onClick={() => {
                    setActiveThread(thread.id);
                    setTab('chat');
                  }}
                  className={`w-full rounded-lg px-2.5 py-2 text-start text-[13px] ${
                    thread.id === activeThreadId ? 'bg-[#64499D]/10 text-[#4D3680]' : 'hover:bg-slate-50 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="line-clamp-1 font-medium">{title}</span>
                  {thread.last_message_preview ? (
                    <span dir="auto" className="mt-0.5 line-clamp-1 block text-[11px] text-slate-400">
                      {cleanDisplayTitle(thread.last_message_preview, 80)}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className="mt-4 text-[13px] font-medium text-[#64499D]"
          onClick={() => {
            setTab('artifacts');
            onClose();
          }}
        >
          {t.juria.workspace.tabs.artifacts}
          {artifacts.length ? ` (${artifacts.length})` : ''}
        </button>
      </div>
    </aside>
  );
}
