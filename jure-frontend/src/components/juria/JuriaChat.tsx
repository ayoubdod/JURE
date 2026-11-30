import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Eye,
  FileText,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { JuriaMarkdown } from '@/components/juria/JuriaMarkdown';
import { JuriaComposer } from '@/components/juria/JuriaComposer';
import { DocumentDraftingSection } from '@/components/juria/DocumentDraftingSection';
import { safeDownloadFilename, splitJuriaAdvisory, stripActMarkdown } from '@/components/juria/juriaConstants';
import useJuriaStore from '@/stores/juriaStore';
import useUserStore from '@/stores/userStore';
import UserAvatar from '@/components/common/UserAvatar';
import { apiPrivacyReidentify } from '@/services/privacy/api';
import type { JuriaMessage, JuriaMode, JuriaProject, JuriaSourceHit } from '@/types/juria';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { getJuriaErrorMessage } from '@/utils/juriaErrors';
import { JuriaContractIntelligence } from '@/components/juria/JuriaContractIntelligence';
import { JuriaSourcePanel } from '@/components/juria/JuriaSourcePanel';
import { JuriaAttachResourceDialog } from '@/components/juria/JuriaAttachResourceDialog';
import { JuriaSourcePreview } from '@/components/juria/JuriaSourcePreview';
import { apiJuriaCreateArtifact } from '@/services/juria/api';
import { JuriaTextPromptDialog } from '@/components/juria/JuriaTextPromptDialog';
import { RailIconButton } from '@/components/juria/JuriaProjectSidebar';
import { useAppTranslation, formatDate, formatTime } from '@/i18n';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

export function JuriaChat({ project }: { project: JuriaProject }) {
  const { t, dir } = useAppTranslation();
  const w = t.juria.workspace;
  const chat = w.chat;
  const actions = t.juria.workspace.actions;
  const { toast } = useToast();
  const user = useUserStore((s) => s.user);
  const threads = useJuriaStore((s) => s.threads);
  const activeThreadId = useJuriaStore((s) => s.activeThreadId);
  const setActiveThread = useJuriaStore((s) => s.setActiveThread);
  const createThread = useJuriaStore((s) => s.createThread);
  const updateThread = useJuriaStore((s) => s.updateThread);
  const deleteThread = useJuriaStore((s) => s.deleteThread);
  const setTab = useJuriaStore((s) => s.setActiveTab);
  const threadMessages = useJuriaStore((s) => s.threadMessages);
  const send = useJuriaStore((s) => s.sendThreadMessage);
  const processing = useJuriaStore((s) => s.processingThreadId);
  const processingDraft = useJuriaStore((s) => s.processingConversationId);
  const downloadDocumentToFile = useJuriaStore((s) => s.downloadDocumentToFile);
  const language = useJuriaStore((s) => s.projectLanguage);
  const setLanguage = useJuriaStore((s) => s.setProjectLanguage);
  const editMessage = useJuriaStore((s) => s.editMessage);
  const deleteMessage = useJuriaStore((s) => s.deleteMessage);
  const conversations = useJuriaStore((s) => s.conversations);
  const updateProject = useJuriaStore((s) => s.updateProject);

  const [draft, setDraft] = useState('');
  const [attach, setAttach] = useState<File | null>(null);
  const [mode, setMode] = useState<JuriaMode>('CHAT');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [threadQuery, setThreadQuery] = useState('');
  const [attachKind, setAttachKind] = useState<'case' | 'library' | null>(null);
  const [previewHit, setPreviewHit] = useState<JuriaSourceHit | null>(null);
  const [threadsOpen, setThreadsOpen] = useState(() => {
    try {
      return localStorage.getItem('jure.juria.threadsNav') !== '0';
    } catch {
      return true;
    }
  });
  const [renameThread, setRenameThread] = useState<{ id: string; title: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const thread = threads.find((t) => t.id === activeThreadId);
  const draftConversationId = thread?.conversation_id || conversations.find((c) => c.threadId === activeThreadId)?.id;
  const messages = useMemo(
    () => (activeThreadId ? threadMessages[activeThreadId] ?? [] : []).filter((m) => !m.isSuperseded),
    [threadMessages, activeThreadId]
  );

  const visibleThreads = useMemo(() => {
    const q = threadQuery.trim().toLowerCase();
    return threads.filter((t) => !q || (t.title || '').toLowerCase().includes(q));
  }, [threads, threadQuery]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, processing, processingDraft]);

  useEffect(() => {
    try {
      localStorage.setItem('jure.juria.threadsNav', threadsOpen ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [threadsOpen]);

  const handleSend = async () => {
    if (!activeThreadId) return;
    const text = draft.trim();
    if (!text && !attach) return;
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    setDraft('');
    const file = attach;
    setAttach(null);
    try {
      await send(activeThreadId, text || (file ? `📎 ${file.name}` : ''), file ?? undefined, {
        signal: abortRef.current.signal,
        language,
        mode,
      });
    } catch (e) {
      const msg = getJuriaErrorMessage(e);
      if (msg) toast({ title: chat.sendFailed, description: msg, variant: 'destructive' });
    }
  };

  const isDirectChat = Boolean(project.is_simple);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {!isDirectChat && threadsOpen ? (
      <div className="hidden w-[220px] shrink-0 flex-col border-e border-slate-100 bg-white/50 md:flex dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex items-center justify-between px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{chat.threads}</p>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-[#64499D] dark:hover:bg-slate-800"
              onClick={() => void createThread(project.id, undefined, mode)}
              aria-label={chat.newThread}
              title={chat.newThread}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-[#64499D] dark:hover:bg-slate-800"
              onClick={() => setThreadsOpen(false)}
              aria-label={w.collapseThreads}
              title={w.collapseThreads}
            >
              <PanelLeftClose className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
          </div>
        </div>
        <div className="px-2 pb-2">
          <div className="relative">
            <Search className="absolute start-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={threadQuery}
              onChange={(e) => setThreadQuery(e.target.value)}
              placeholder={chat.searchThreads}
              className="h-8 w-full rounded-md border border-slate-200 bg-white ps-7 pe-2 text-[11px] text-slate-800 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {visibleThreads.map((t) => (
            <div
              key={t.id}
              className={cn(
                'group mb-0.5 flex items-start rounded-lg',
                t.id === activeThreadId ? 'bg-[#64499D]/10 text-[#4D3680] dark:bg-[#64499D]/20 dark:text-[#C4B5FD]' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70'
              )}
            >
              <button type="button" onClick={() => setActiveThread(t.id)} className="min-w-0 flex-1 px-2.5 py-2 text-start text-[12px]">
                <span className="flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span className="line-clamp-1 font-medium">{t.title || chat.untitledThread}</span>
                </span>
                {t.last_message_preview && (
                  <span className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">{t.last_message_preview}</span>
                )}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="me-1 mt-1 rounded p-1 text-slate-400 opacity-0 hover:bg-white group-hover:opacity-100 dark:hover:bg-slate-800">
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36">
                  <DropdownMenuItem onClick={() => setRenameThread({ id: t.id, title: t.title || '' })}>
                    {actions.rename}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void updateThread(t.id, { is_archived: true })}>
                    {actions.archive}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-red-600"
                    onClick={() => {
                      if (window.confirm(chat.deleteThreadConfirm)) void deleteThread(t.id);
                    }}
                  >
                    {actions.delete}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
        </div>
      ) : !isDirectChat ? (
        <div className="hidden w-12 shrink-0 flex-col items-center border-e border-slate-100 bg-white/50 py-2 dark:border-slate-800 dark:bg-slate-950/40 md:flex">
          <RailIconButton label={w.expandThreads} onClick={() => setThreadsOpen(true)}>
            <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" />
          </RailIconButton>
          <RailIconButton label={chat.newThread} onClick={() => void createThread(project.id, undefined, mode)}>
            <Plus className="h-4 w-4" />
          </RailIconButton>
          <div className="my-2 h-px w-6 bg-slate-200 dark:bg-slate-800" />
          <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5">
            {threads.map((t) => (
              <RailIconButton
                key={t.id}
                label={t.title || chat.untitledThread}
                active={t.id === activeThreadId}
                onClick={() => setActiveThread(t.id)}
              >
                <MessageSquare className="h-4 w-4" />
              </RailIconButton>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
          <div
            dir={dir === 'rtl' || language === 'ar' ? 'rtl' : 'ltr'}
            className="mx-auto flex max-w-3xl flex-col gap-4"
          >
            {messages.length === 0 && !processing && (
              <div className="py-16 text-center">
                <img src="/images/juria-icon.png" alt="" className="mx-auto mb-3 h-12 w-12 rounded-xl ring-1 ring-slate-200 dark:ring-slate-700" />
                <p className="text-sm font-medium text-slate-800 dark:text-white">{chat.emptyTitle}</p>
                <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">{chat.emptyHint}</p>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble
                key={m.id}
                m={m}
                currentUser={user}
                editing={editingId === m.id}
                editText={editText}
                onEditText={setEditText}
                onStartEdit={() => {
                  setEditingId(m.id);
                  setEditText(m.content);
                }}
                onCancelEdit={() => setEditingId(null)}
                onSaveEdit={() => {
                  void editMessage(m.id, editText, language)
                    .then(() => setEditingId(null))
                    .catch((e) => {
                      const msg = getJuriaErrorMessage(e);
                      if (msg) {
                        toast({ title: chat.regenerateFailed, description: msg, variant: 'destructive' });
                      }
                    });
                }}
                onDelete={() => {
                  if (!window.confirm(chat.deleteMessageConfirm)) return;
                  void deleteMessage(m.id);
                }}
                onRegenerate={() => {
                  const parentId = m.parentMessageId || messages.filter((x) => x.role === 'user' && x.createdAt <= m.createdAt).pop()?.id;
                  const parent = messages.find((x) => x.id === parentId);
                  if (!parent) return;
                  void editMessage(parent.id, parent.content, language).catch((e) => {
                    const msg = getJuriaErrorMessage(e);
                    if (msg) {
                      toast({ title: chat.regenerateFailed, description: msg, variant: 'destructive' });
                    }
                  });
                }}
                onCreateArtifact={(bodyText) => {
                  // Prefer revealed (reidentified) text when the user already clicked Reveal.
                  const sourceText = (bodyText ?? m.content) || '';
                  const title =
                    (m.documentCard?.typeName || m.analysis?.document_title || sourceText || chat.createArtifact)
                      .toString()
                      .slice(0, 120);
                  const plain = stripActMarkdown(sourceText);
                  const contentHtml = sanitizeHtml(
                    `<p>${plain.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '</p><p>')}</p>`
                  );
                  void apiJuriaCreateArtifact(project.id, {
                    title,
                    content_markdown: plain,
                    content_html: contentHtml,
                    thread_id: activeThreadId ?? undefined,
                  })
                    .then(() => {
                      void useJuriaStore.getState().loadArtifacts(project.id).catch(() => undefined);
                      if (project.is_simple) {
                        toast({ title: chat.createArtifact });
                      } else {
                        setTab('artifacts');
                      }
                    })
                    .catch((e) =>
                      toast({
                        variant: 'destructive',
                        title: t.juria.toasts.draftFailed,
                        description: getJuriaErrorMessage(e),
                      })
                    );
                }}
                onOpenSource={setPreviewHit}
                onClausePrompt={(prompt) => setDraft(prompt)}
                canOpenArtifacts={!project.is_simple}
                onDownloadDoc={(messageId, filename) => {
                  void downloadDocumentToFile(messageId, filename).catch((e) =>
                    toast({
                      title: t.juria.toasts.downloadFailed,
                      description: getJuriaErrorMessage(e),
                      variant: 'destructive',
                    })
                  );
                }}
              />
            ))}
            {(processing === activeThreadId ||
              (processingDraft && processingDraft === draftConversationId)) && (
              <div className="flex gap-2">
                <img src="/images/juria-icon.png" alt="" className="h-8 w-8 rounded-full ring-1 ring-slate-200 dark:ring-slate-700" />
                <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#64499D]" />
                    <span className="text-[13px] text-slate-500">{chat.thinking}</span>
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {mode === 'DOCUMENT_DRAFTING' && draftConversationId && (
          <div className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-3 py-2.5 sm:px-4 dark:border-slate-800 dark:bg-slate-950/40">
            <DocumentDraftingSection
              conversationId={draftConversationId}
              linkedCaseId={project.linked_case_id ?? null}
              threadId={activeThreadId}
            />
          </div>
        )}

        <div className="shrink-0 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
          <JuriaComposer
            mode={mode}
            onModeChange={setMode}
            value={draft}
            onChange={setDraft}
            onSend={() => void handleSend()}
            disabled={processing === activeThreadId}
            linkedCase={
              project.linked_case_id
                ? { reference: project.linked_case_reference ?? undefined, title: project.linked_case_title ?? undefined }
                : undefined
            }
            onLinkCase={(c) => {
              void updateProject(project.id, { linked_case_id: c.id }).catch((e) =>
                toast({
                  variant: 'destructive',
                  title: t.juria.workspace.overview.linkFailed,
                  description: getJuriaErrorMessage(e),
                })
              );
            }}
            onUnlinkCase={
              project.is_simple
                ? undefined
                : () => {
                    void updateProject(project.id, { linked_case_id: null }).catch((e) =>
                      toast({
                        variant: 'destructive',
                        title: t.juria.workspace.overview.linkFailed,
                        description: getJuriaErrorMessage(e),
                      })
                    );
                  }
            }
            showCaseLink={!project.is_simple}
            attachment={attach}
            onAttachmentChange={setAttach}
            askLang={language}
            onAskLangChange={(l) => setLanguage(l)}
            onAddFromCase={project.is_simple ? undefined : () => setAttachKind('case')}
            onAddFromLibrary={project.is_simple ? undefined : () => setAttachKind('library')}
            canAddFromCase={!project.is_simple}
          />
        </div>
      </div>
      {!project.is_simple && (
      <JuriaAttachResourceDialog
        open={attachKind !== null}
        onOpenChange={(v) => { if (!v) setAttachKind(null); }}
        projectId={project.id}
        linkedCaseId={project.linked_case_id}
        kind={attachKind || 'library'}
      />
      )}
      <JuriaSourcePreview
        hit={previewHit}
        projectId={project.id}
        linkedCaseId={project.linked_case_id}
        onClose={() => setPreviewHit(null)}
      />
      <JuriaTextPromptDialog
        open={Boolean(renameThread)}
        onOpenChange={(v) => {
          if (!v) setRenameThread(null);
        }}
        title={chat.renameThread}
        label={chat.threadName}
        initialValue={renameThread?.title || ''}
        onConfirm={(title) => {
          if (renameThread) void updateThread(renameThread.id, { title });
        }}
      />
    </div>
  );
}

function MessageBubble({
  m,
  currentUser,
  editing,
  editText,
  onEditText,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onRegenerate,
  onCreateArtifact,
  onOpenSource,
  onClausePrompt,
  canOpenArtifacts,
  onDownloadDoc,
}: {
  m: JuriaMessage;
  currentUser: API.User | null;
  editing: boolean;
  editText: string;
  onEditText: (v: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onDelete: () => void;
  onRegenerate: () => void;
  onCreateArtifact: (bodyText?: string) => void;
  onOpenSource: (s: JuriaSourceHit) => void;
  onClausePrompt: (prompt: string) => void;
  canOpenArtifacts?: boolean;
  onDownloadDoc?: (messageId: string, filename: string) => void;
}) {
  const { t, lang } = useAppTranslation();
  const actions = t.juria.workspace.actions;
  const [copied, setCopied] = useState(false);
  const isUser = m.role === 'user';
  const author = m.author;
  const first = author?.first_name || (isUser ? currentUser?.first_name : '');
  const last = author?.last_name || (isUser ? currentUser?.last_name : '');
  const image = author?.image || (isUser ? currentUser?.image : undefined);

  return (
    <div className={cn('flex gap-2', isUser ? 'justify-end' : 'justify-start')}>
      {!isUser && (
        <img src="/images/juria-icon.png" alt="Juria" className="mt-0.5 h-8 w-8 shrink-0 rounded-full ring-1 ring-slate-200 dark:ring-slate-700" />
      )}
      <div className={cn('max-w-[92%] min-w-0 sm:max-w-[85%]', isUser && 'order-first')}>
        {isUser && (
          <p className="mb-1 text-end text-[11px] text-slate-400">
            {first} {last}
          </p>
        )}
        {editing ? (
          <div className="rounded-2xl border border-[#64499D]/30 bg-white p-3 dark:bg-slate-900">
            <textarea
              className="w-full resize-none bg-transparent text-sm outline-none"
              rows={3}
              value={editText}
              onChange={(e) => onEditText(e.target.value)}
            />
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={onCancelEdit}>
                {actions.cancel}
              </Button>
              <Button size="sm" className="bg-[#64499D] hover:bg-[#4D3680]" onClick={onSaveEdit}>
                {actions.regenerate}
              </Button>
            </div>
          </div>
        ) : isUser ? (
          <div className="group relative">
            <div className="rounded-2xl rounded-se-sm bg-[#64499D]/10 px-4 py-3 text-sm text-slate-900 dark:bg-[#64499D]/20 dark:text-slate-100">
              <p className="whitespace-pre-wrap">{m.content}</p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="absolute -start-8 top-1 rounded-md p-1 text-slate-400 opacity-0 hover:bg-slate-100 group-hover:opacity-100 dark:hover:bg-slate-800"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem
                  onClick={() => {
                    void navigator.clipboard.writeText(m.content);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1200);
                  }}
                >
                  <Copy className="me-2 h-3.5 w-3.5" />
                  {copied ? actions.copied : actions.copy}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onStartEdit}>
                  <Pencil className="me-2 h-3.5 w-3.5" />
                  {actions.edit}
                </DropdownMenuItem>
                <DropdownMenuItem className="text-red-600" onClick={onDelete}>
                  <Trash2 className="me-2 h-3.5 w-3.5" />
                  {actions.delete}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <AssistantBody
            m={m}
            onRegenerate={onRegenerate}
            onCreateArtifact={onCreateArtifact}
            onOpenSource={onOpenSource}
            onClausePrompt={onClausePrompt}
            canOpenArtifacts={canOpenArtifacts}
            onDownloadDoc={onDownloadDoc}
          />
        )}
        <p className={cn('mt-1 text-[10px] text-slate-400', isUser && 'text-end')}>{formatTime(m.createdAt, lang)}</p>
      </div>
      {isUser && (
        <UserAvatar image={image} firstName={first} lastName={last} email={author?.email || currentUser?.email} size="sm" />
      )}
    </div>
  );
}

function AssistantBody({
  m,
  onRegenerate,
  onCreateArtifact,
  onOpenSource,
  onClausePrompt,
  canOpenArtifacts,
  onDownloadDoc,
}: {
  m: JuriaMessage;
  onRegenerate: () => void;
  onCreateArtifact: (bodyText?: string) => void;
  onOpenSource: (s: JuriaSourceHit) => void;
  onClausePrompt: (prompt: string) => void;
  canOpenArtifacts?: boolean;
  onDownloadDoc?: (messageId: string, filename: string) => void;
}) {
  const { t, tf, lang } = useAppTranslation();
  const actions = t.juria.workspace.actions;
  const chat = t.juria.workspace.chat;
  const settings = t.juria.workspace.settings;
  const [copied, setCopied] = useState(false);
  const [displayContent, setDisplayContent] = useState(m.content || '');
  const [revealing, setRevealing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const analysis = m.analysis && !m.analysis.parse_error && typeof m.analysis.risk_score === 'number' ? m.analysis : null;
  const sources = (m.sources ?? []).filter((s) => s.document);
  const { body, advisory: embeddedAdvisory } = splitJuriaAdvisory(displayContent || '');
  const card = m.documentCard;
  const advisory =
    m.advisoryNote || m.analysis?.advisory_note || embeddedAdvisory || (card ? t.juria.ungroundedAdvisory : '');
  const privacySessionId = m.analysis?.privacy?.session_id;
  const canReveal = Boolean(privacySessionId && m.analysis?.privacy?.pseudonymized && !revealed);

  useEffect(() => {
    setDisplayContent(m.content || '');
    setRevealed(false);
  }, [m.id, m.content]);

  const handleReveal = async () => {
    if (!privacySessionId || revealing) return;
    setRevealing(true);
    try {
      const out = await apiPrivacyReidentify(privacySessionId, displayContent || m.content || '');
      setDisplayContent(out.text);
      setRevealed(true);
      return out.text;
    } catch {
      // keep tokens; surface via brief alert-style text in button state
      return displayContent || m.content || '';
    } finally {
      setRevealing(false);
    }
  };

  const handleCreateArtifact = async () => {
    let bodyText = displayContent || m.content || '';
    // Artifact must use reidentified text when a privacy session exists.
    if (privacySessionId && m.analysis?.privacy?.pseudonymized && !revealed) {
      bodyText = (await handleReveal()) || bodyText;
    }
    onCreateArtifact(bodyText);
  };

  if (card) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <p className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-white">
          <FileText className="h-3.5 w-3.5 text-[#64499D]" />
          {t.juria.generatedDocument}
        </p>
        <p className="mt-1 text-sm font-medium text-[#64499D]">{card.typeName}</p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {tf(t.juria.generatedOn, {
            date: formatDate(card.generatedAt, lang, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }),
          })}
        </p>
        {advisory ? (
          <p className="mt-3 text-[12px] font-medium leading-relaxed text-[#FF7F50] dark:text-[#FF8A65]">{advisory}</p>
        ) : null}
        <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-800 dark:text-slate-100">
            {stripActMarkdown(card.previewLines)}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {card.downloadMessageId ? (
            <Button
              size="sm"
              variant="outline"
              className="gap-1"
              type="button"
              onClick={() =>
                onDownloadDoc?.(
                  card.downloadMessageId!,
                  safeDownloadFilename(card.fileName || card.typeName || 'document')
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              {t.juria.downloadDocx}
            </Button>
          ) : null}
          {card.docxUrl ? (
            <Button size="sm" variant="ghost" className="gap-1" type="button" asChild>
              <a href={card.docxUrl} target="_blank" rel="noreferrer">
                <Eye className="h-3.5 w-3.5" />
                {t.juria.openLink}
              </a>
            </Button>
          ) : null}
          {canOpenArtifacts ? (
            <Button
              size="sm"
              variant="ghost"
              className="gap-1"
              type="button"
              disabled={revealing}
              onClick={() => void handleCreateArtifact()}
            >
              {chat.createArtifact}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl rounded-ss-sm border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
      {advisory ? (
        <p className="mb-3 text-[12px] font-medium leading-relaxed text-[#FF7F50] dark:text-[#FF8A65]">{advisory}</p>
      ) : null}
      {analysis ? (
        <JuriaContractIntelligence analysis={analysis} onClausePrompt={onClausePrompt} />
      ) : (
        <JuriaMarkdown content={body || ''} />
      )}
      {sources.length > 0 && <JuriaSourcePanel sources={sources} onOpen={onOpenSource} />}
      <div className="mt-2 flex flex-wrap gap-1">
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-100"
          onClick={() => {
            void navigator.clipboard.writeText(displayContent || '');
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }}
        >
          <Copy className="h-3 w-3" />
          {copied ? actions.copied : actions.copy}
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-100"
          onClick={onRegenerate}
        >
          <RefreshCw className="h-3 w-3" />
          {actions.regenerate}
        </button>
        {canReveal ? (
          <button
            type="button"
            disabled={revealing}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#64499D] hover:bg-[#64499D]/10 disabled:opacity-50"
            onClick={() => void handleReveal()}
          >
            <Eye className="h-3 w-3" />
            {revealing ? '…' : settings.revealIdentifiers}
          </button>
        ) : null}
        {canOpenArtifacts ? (
          <button
            type="button"
            disabled={revealing}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-100 disabled:opacity-50"
            onClick={() => void handleCreateArtifact()}
          >
            {chat.createArtifact}
          </button>
        ) : null}
      </div>
    </div>
  );
}
