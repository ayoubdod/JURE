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
import { useAppTranslation, formatDate, formatTime } from '@/i18n';
import { actorRole, canSendChat, cleanDisplayTitle, firstStrongDir } from '@/components/juria/workspace/juriaLayout';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

export function JuriaChat({ project }: { project: JuriaProject }) {
  const { t } = useAppTranslation();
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
  const [renameThread, setRenameThread] = useState<{ id: string; title: string } | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastSendRef = useRef<{ text: string; file: File | null } | null>(null);
  const viewerId = useUserStore((s) => s.user?.id);
  const canSend = canSendChat(actorRole(project, viewerId));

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
    if (awayFromLatest) return;
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, processing, processingDraft, awayFromLatest]);

  const handleSend = async () => {
    if (!activeThreadId) return;
    const text = draft.trim();
    if (!text && !attach) return;
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    setDraft('');
    const file = attach;
    setAttach(null);
    lastSendRef.current = { text, file };
    setSendError(null);
    try {
      await send(activeThreadId, text || (file ? `📎 ${file.name}` : ''), file ?? undefined, {
        signal: abortRef.current.signal,
        language,
        mode,
      });
    } catch (e) {
      if (isCanceled(e)) return;
      const msg = getJuriaErrorMessage(e);
      setSendError(msg || chat.sendFailed);
      if (msg) toast({ title: chat.sendFailed, description: msg, variant: 'destructive' });
    }
  };

  const retrySend = () => {
    const last = lastSendRef.current;
    if (!last) return;
    setDraft(last.text);
    setAttach(last.file);
    setSendError(null);
  };

  const isDirectChat = Boolean(project.is_simple);
  const shell = w.shell;
  const promptLang = language === 'en' || language === 'ar' || language === 'darija' ? language : 'fr';
  const prompts = shell.prompts[promptLang][mode] ?? shell.prompts.fr[mode];
  const threadTitle = cleanDisplayTitle(thread?.title) || chat.untitledThread;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!isDirectChat ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                dir="auto"
                className="inline-flex min-w-0 max-w-[70%] items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] font-medium hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:hover:bg-slate-800"
              >
                <MessageSquare className="h-4 w-4 shrink-0 text-[#64499D]" />
                <span className="truncate">{threadTitle}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <div className="px-2 py-1.5">
                <input
                  value={threadQuery}
                  onChange={(e) => setThreadQuery(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={chat.searchThreads}
                  className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-[12px] dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <DropdownMenuItem onClick={() => void createThread(project.id, undefined, mode)}>
                <Plus className="me-2 h-3.5 w-3.5" />
                {chat.newThread}
              </DropdownMenuItem>
              {visibleThreads.map((item) => (
                <DropdownMenuItem key={item.id} onClick={() => setActiveThread(item.id)}>
                  <span dir="auto" className="line-clamp-1">{cleanDisplayTitle(item.title) || chat.untitledThread}</span>
                </DropdownMenuItem>
              ))}
              {thread ? (
                <>
                  <DropdownMenuItem onClick={() => setRenameThread({ id: thread.id, title: thread.title || '' })}>
                    {actions.rename}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void updateThread(thread.id, { is_archived: true })}>
                    {actions.archive}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-red-600"
                    onClick={() => {
                      if (window.confirm(chat.deleteThreadConfirm)) void deleteThread(thread.id);
                    }}
                  >
                    {actions.delete}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          ref={scrollerRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          onScroll={() => {
            const el = scrollerRef.current;
            if (!el) return;
            const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
            setAwayFromLatest(distance > 80);
          }}
          className="relative min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6"
        >
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
            <p className="text-center text-[12px] text-slate-500">{shell.disclaimer}</p>
            {messages.length === 0 && !processing && (
              <div className="py-10 text-center">
                <img src="/images/juria-icon.png" alt="" className="mx-auto mb-3 h-12 w-12 rounded-xl ring-1 ring-slate-200 dark:ring-slate-700" />
                <p className="text-sm font-medium text-slate-800 dark:text-white">{chat.emptyTitle}</p>
                <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400">{chat.emptyHint}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {prompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      dir="auto"
                      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] text-slate-700 hover:border-[#64499D]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      onClick={() => setDraft(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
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
              <div className="flex gap-2" aria-busy="true">
                <img src="/images/juria-icon.png" alt="" className="h-8 w-8 rounded-full ring-1 ring-slate-200 dark:ring-slate-700" />
                <div className="space-y-2 py-1">
                  <div className="h-3 w-40 motion-safe:animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-3 w-64 motion-safe:animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <span className="text-[13px] text-slate-500">{chat.thinking}</span>
                </div>
              </div>
            )}
          </div>
          {awayFromLatest ? (
            <button
              type="button"
              className="sticky bottom-3 mx-auto block rounded-full border border-slate-200 bg-white px-3 py-1 text-[12px] font-medium text-slate-700 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              onClick={() => {
                setAwayFromLatest(false);
                const el = scrollerRef.current;
                if (el) el.scrollTop = el.scrollHeight;
              }}
            >
              {shell.jumpLatest}
            </button>
          ) : null}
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

        {sendError ? (
          <div className="flex items-center justify-between gap-3 border-t border-red-100 bg-red-50 px-4 py-2 text-[13px] text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            <span>{sendError}</span>
            <button type="button" className="font-medium underline" onClick={retrySend}>
              {shell.retrySend}
            </button>
          </div>
        ) : null}
        {!canSend ? <p className="px-4 pt-2 text-[12px] text-slate-500">{shell.viewerCannotSend}</p> : null}
        <div className="shrink-0 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
          <JuriaComposer
            mode={mode}
            onModeChange={setMode}
            value={draft}
            onChange={setDraft}
            onSend={() => void handleSend()}
            disabled={processing === activeThreadId || !canSend}
            busy={processing === activeThreadId || processingDraft === draftConversationId}
            onStop={() => abortRef.current?.abort()}
            mentions={(project.sources || [])
              .map((source) => ({ id: source.id, title: source.title || source.kind }))
              .filter((source) => source.title)}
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
  const blockDir = firstStrongDir(m.content || '');

  return (
    <div className="flex gap-2" dir={blockDir}>
      {!isUser && (
        <img src="/images/juria-icon.png" alt="Juria" className="mt-0.5 h-8 w-8 shrink-0 rounded-full ring-1 ring-slate-200 dark:ring-slate-700" />
      )}
      <div className={cn('min-w-0', isUser ? 'max-w-[92%]' : 'w-full')}>
        <p className="mb-1 text-[12px] text-slate-500">
          {isUser ? `${first} ${last}`.trim() : 'Juria'}
          <span className="ms-2">{formatTime(m.createdAt, lang, { hourCycle: 'h23' })}</span>
        </p>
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
            <div dir={blockDir} className="rounded-2xl bg-[#64499D]/10 px-4 py-3 text-[15px] leading-[1.7] text-slate-900 dark:bg-[#64499D]/20 dark:text-slate-100">
              <p dir="auto" className="whitespace-pre-wrap"><bdi>{m.content}</bdi></p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="absolute -start-8 top-1 rounded-md p-1 text-slate-400 opacity-100 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 dark:hover:bg-slate-800"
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
    <div className="group px-1 py-1">
      {advisory ? (
        <p className="mb-3 text-[12px] font-medium leading-relaxed text-[#FF7F50] dark:text-[#FF8A65]">{advisory}</p>
      ) : null}
      {analysis ? (
        <JuriaContractIntelligence analysis={analysis} onClausePrompt={onClausePrompt} />
      ) : (
        <LongAnswer text={body || ''} />
      )}
      {sources.length > 0 && <JuriaSourcePanel sources={sources} onOpen={onOpenSource} />}
      <div className="mt-2 flex flex-wrap gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
        <ToolButton
          label={copied ? actions.copied : actions.copy}
          onClick={() => {
            void navigator.clipboard.writeText(displayContent || '');
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }}
        >
          <Copy className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={actions.regenerate} onClick={onRegenerate}>
          <RefreshCw className="h-3.5 w-3.5" />
        </ToolButton>
        {canReveal ? (
          <ToolButton label={revealing ? '…' : settings.revealIdentifiers} disabled={revealing} onClick={() => void handleReveal()}>
            <Eye className="h-3.5 w-3.5" />
          </ToolButton>
        ) : null}
        {revealed ? (
          <ToolButton
            label={t.juria.workspace.shell.hideIdentifiers}
            onClick={() => {
              setDisplayContent(m.content || '');
              setRevealed(false);
            }}
          >
            <Eye className="h-3.5 w-3.5" />
          </ToolButton>
        ) : null}
        {canOpenArtifacts ? (
          <ToolButton label={chat.createArtifact} disabled={revealing} onClick={() => void handleCreateArtifact()}>
            <FileText className="h-3.5 w-3.5" />
          </ToolButton>
        ) : null}
        {m.versions && m.versions.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200">
                {t.juria.workspace.shell.versions}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 w-72 overflow-y-auto">
              {m.versions.map((version) => (
                <DropdownMenuItem key={version.id} onClick={() => setDisplayContent(version.content)}>
                  <span className="line-clamp-2" dir="auto">v{version.version_number} · {cleanDisplayTitle(version.content, 80)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  );
}

function LongAnswer({ text }: { text: string }) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(text.length < 1600);
  const shown = open || text.length < 1600 ? text : `${text.slice(0, 1600).trim()}…`;
  return (
    <div>
      <JuriaMarkdown content={shown} />
      {text.length >= 1600 ? (
        <button
          type="button"
          className="mt-1 text-[13px] font-medium text-[#64499D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D]"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? t.juria.workspace.shell.showLess : t.juria.workspace.shell.showMore}
        </button>
      ) : null}
    </div>
  );
}

function ToolButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64499D] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
    >
      {children}
      {label}
    </button>
  );
}

function isCanceled(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = (e as { name?: string }).name;
  const code = (e as { code?: string }).code;
  return name === 'CanceledError' || name === 'AbortError' || code === 'ERR_CANCELED';
}
