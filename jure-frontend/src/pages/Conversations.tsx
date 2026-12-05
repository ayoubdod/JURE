'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import ConversationList from '@/components/chat/ConversationList';
import ChatWindow, { type ChatWindowHandle } from '@/components/chat/ChatWindow';
import { LinkCaseModal } from '@/components/chat/LinkCaseModal';
import ContextPanel from '@/components/chat/ContextPanel';
import ConversationContextSheet from '@/components/chat/ConversationContextSheet';
import NewChatModal, { NewChatModalRef } from '@/components/chat/NewChatModal';
import Composer from '@/components/chat/Composer';
import {
  TaskDetailPanel,
  AppointmentDetailPanel,
} from '@/components/calendar/EmbeddedDetailPanels';
import TaskUpdateModal, { TaskUpdateModalRef } from '@/components/task/TaskUpdateModal';
import AppointmentUpdateModal, { AppointmentUpdateModalRef } from '@/components/appointments/AppointmentUpdateModal';
import type { Appointment } from '@/services/appointment/api';
import { subscribeProfileMedia } from '@/hooks/useCabinetMemberDirectory';
import { invalidateUserWorkspaceCache } from '@/utils/userWorkspaceCache';
import {
  apiListConversations,
  apiSendMessage,
  apiArchiveConversation,
  apiUnarchiveConversation,
  apiPinConversation,
  apiUnpinConversation,
  apiCreateConversation,
  apiLinkConversationCase,
  apiUnlinkConversationCase,
  apiMarkConversationRead,
} from '@/services/conversations/api';
import type { ShareableSearchCaseHit } from '@/services/search/api';
import { isAxiosError } from 'axios';
import DeleteChatModal, { DeleteChatModalRef } from '@/components/chat/DeleteChatModal';
import RenameGroupModal, { RenameGroupModalRef } from '@/components/chat/RenameGroupModal';
import ChangeGroupIconModal, { ChangeGroupIconModalRef } from '@/components/chat/ChangeGroupIconModal';
import GroupSettingsDialog from '@/components/chat/GroupSettingsDialog';
import useChatStore from '@/stores/chatStore';
import useCallsWsStore from '@/stores/callsWsStore';
import useUserStore from '@/stores/userStore';
import { getMemberPerson } from '@/components/chat/conversationUtils';
import { useWebRtcCall } from '@/hooks/useWebRtcCall';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { navigateToCaseById, caseWorkspacePath } from '@/lib/caseRoutes';
import { apiGetCase } from '@/services/case/api';
import type { LinkedMatterTab } from '@/components/chat/LinkedMatterCard';
import { localizeApiMessage, useAppTranslation } from '@/i18n';
import { useShortcutAction } from '@/context/ShortcutsContext';
import {
  GroupCallParticipantPicker,
  type GroupCallKind,
} from '@/components/conversations/call/GroupCallParticipantPicker';
import type { CallRemoteUser } from '@/stores/callSessionStore';
import { useConversationCallPresenceStore } from '@/stores/conversationCallPresenceStore';
import { isPortalClient } from '@/utils/portalAuth';
const ConversationsPage: React.FC = () => {
  const { t, tf } = useAppTranslation();
  const navigate = useNavigate();
  const toastMsgs = t.conversations.toasts;
  const [conversations, setConversations] = useState<API.Conversation[]>([]);
  const [activeId, setActiveId] = useState<number | undefined>(undefined);
  const [contextPanelOpen, setContextPanelOpen] = useState(true);
  const [contextSheetOpen, setContextSheetOpen] = useState(false);
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [conversationFiles, setConversationFiles] = useState<API.MessageAttachment[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const newChatModalRef = useRef<NewChatModalRef>(null);
  const openNewChat = useCallback(() => newChatModalRef.current?.show(), []);
  useShortcutAction('create-chat', openNewChat);
  const [isLoading, setIsLoading] = useState(true);
  const deleteChatModalRef = useRef<DeleteChatModalRef>(null);
  const renameGroupModalRef = useRef<RenameGroupModalRef>(null);
  const changeGroupIconModalRef = useRef<ChangeGroupIconModalRef>(null);
  const { toast } = useToast();

  // Call UI lives in DashboardLayout <CallShell />; this page only initiates calls.
  const { callState, initiateCall, joinActiveCall, enterMeetingRoom } = useWebRtcCall();
  const [groupCallPicker, setGroupCallPicker] = useState<{
    open: boolean;
    kind: GroupCallKind;
  }>({ open: false, kind: 'voice' });

  const user = useUserStore((s) => s.user);
  const portalClient = isPortalClient(user);

  const [showArchived, setShowArchived] = useState(false);
  const [archivedConversations, setArchivedConversations] = useState<API.Conversation[]>([]);
  const [archivedLoading, setArchivedLoading] = useState(false);

  const loadConversations = useCallback((includeArchived?: 0 | 1, silent = false) => {
    if (!silent) setIsLoading(true);
    apiListConversations(includeArchived !== undefined ? { include_archived: includeArchived } : undefined)
      .then((res) => {
        const data = res.data ?? [];
        const list = Array.isArray(data) ? data : [];
        if (includeArchived === 1) {
          const active = list.filter((c) => !c.archived);
          const archived = list.filter((c) => c.archived);
          setConversations(active);
          setArchivedConversations(archived);
        } else {
          setConversations(list);
        }
        // Drop ghost header/sidebar unread badges when REST says the thread is read.
        useChatStore.getState().reconcileInboxWithConversationUnread(list);
      })
      .catch((err) => {
        setConversations([]);
        if (isAxiosError(err) && err.response?.status === 403) {
          toast({
            title: toastMsgs.accessDenied,
            description: toastMsgs.accessDeniedConversations,
            variant: 'destructive',
          });
        }
      })
      .finally(() => { if (!silent) setIsLoading(false); });
  }, [toast, toastMsgs]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRefetchRef = useRef<number>(0);
  const REFETCH_DEBOUNCE_MS = 1500;
  const REFETCH_MIN_INTERVAL_MS = 3000;
  const debouncedRefetch = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      const now = Date.now();
      if (now - lastRefetchRef.current < REFETCH_MIN_INTERVAL_MS) return;
      lastRefetchRef.current = now;
      loadConversations(undefined, true);
    }, REFETCH_DEBOUNCE_MS);
  }, [loadConversations]);

  const [searchParams, setSearchParams] = useSearchParams();

  const [lastLocallySentMessage, setLastLocallySentMessage] = useState<{
    key: number;
    message?: API.Message;
    replaceTempId?: number;
    removeOnlyId?: number;
  } | null>(null);

  const taskUpdateRef = useRef<TaskUpdateModalRef>(null);
  const appointmentUpdateRef = useRef<AppointmentUpdateModalRef>(null);
  const [panelTaskId, setPanelTaskId] = useState<number | null>(null);
  const [panelAppointmentId, setPanelAppointmentId] = useState<number | null>(null);
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);
  const chatWindowRef = useRef<ChatWindowHandle>(null);
  const [linkCaseModalOpen, setLinkCaseModalOpen] = useState(false);
  const [linkCaseSubmitting, setLinkCaseSubmitting] = useState(false);
  const [pinnedForContext, setPinnedForContext] = useState<API.Message[]>([]);

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    return subscribeProfileMedia(() => loadConversations(undefined, true));
  }, [loadConversations]);

  useEffect(() => {
    if (!useUserStore.getState().isLoggedIn) return;
    const chat = useChatStore.getState();
    const calls = useCallsWsStore.getState();
    if (!chat.isConnected && !chat.isConnecting) {
      void chat.connect();
    }
    if (!calls.isConnected && !calls.isConnecting) {
      void calls.connect().catch(() => {});
    }
  }, []);

  const loadArchived = useCallback(() => {
    if (archivedConversations.length > 0) return;
    setArchivedLoading(true);
    apiListConversations({ include_archived: 1 })
      .then((res) => {
        const data = res.data ?? [];
        const list = Array.isArray(data) ? data : [];
        const active = list.filter((c) => !c.archived);
        const archived = list.filter((c) => c.archived);
        setConversations(active);
        setArchivedConversations(archived);
        useChatStore.getState().reconcileInboxWithConversationUnread(list);
      })
      .catch(() => setArchivedConversations([]))
      .finally(() => setArchivedLoading(false));
  }, [archivedConversations.length]);

  // Deep link: ?new=1 opens the new conversation modal (command palette / shortcut).
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openNewChat();
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, openNewChat]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const inField =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (inField || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openNewChat();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openNewChat]);

  const clearSelectedSearchParam = useCallback(() => {
    if (!searchParams.get('selected') && !searchParams.get('conversation') && !searchParams.get('c')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('selected');
    next.delete('conversation');
    next.delete('c');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  /** Prefer this over setActiveId when the user picks a thread — avoids ?selected= fighting manual choice. */
  const clearThreadUnread = useCallback((id: number) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
    setArchivedConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, unread_count: 0 } : c))
    );
    useChatStore.getState().markConversationInboxRead(id);
    void apiMarkConversationRead(id).catch(() => {});
  }, []);

  /** Prefer this over setActiveId when the user picks a thread — avoids ?selected= fighting manual choice. */
  const selectConversation = useCallback(
    (id: number) => {
      setActiveId(id);
      clearThreadUnread(id);
      clearSelectedSearchParam();
    },
    [clearSelectedSearchParam, clearThreadUnread]
  );

  // Deep link: ?selected=<id> (e.g. notification). Strip param after apply so list refetches don't reset activeId.
  // Optional ?join=video|voice auto-starts/joins the conference once the conversation is active.
  useEffect(() => {
    const selected =
      searchParams.get('selected') || searchParams.get('conversation') || searchParams.get('c');
    if (!selected) return;
    const id = parseInt(selected, 10);
    if (isNaN(id)) return;
    const inActive = conversations.some((c) => c.id === id);
    const inArchived = archivedConversations.some((c) => c.id === id);
    const consume = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('selected');
      next.delete('conversation');
      next.delete('c');
      // keep join briefly for the follow-up effect
      setSearchParams(next, { replace: true });
    };
    if (inActive) {
      setActiveId(id);
      clearThreadUnread(id);
      consume();
      return;
    }
    if (inArchived) {
      setActiveId(id);
      clearThreadUnread(id);
      setShowArchived(true);
      consume();
      return;
    }
    if (!isLoading) {
      setActiveId(id);
      clearThreadUnread(id);
      setShowArchived(true);
      loadArchived();
      consume();
    }
  }, [
    searchParams,
    conversations,
    archivedConversations,
    isLoading,
    loadArchived,
    setSearchParams,
    clearThreadUnread,
  ]);

  const handleApiError = (
    err: unknown,
    actionKey:
      | 'actionArchive'
      | 'actionUnarchive'
      | 'actionPin'
      | 'actionUnpin'
      | 'actionStartChat'
  ) => {
    if (isAxiosError(err)) {
      const status = err.response?.status;
      if (status === 403) {
        toast({
          title: toastMsgs.accessDenied,
          description: toastMsgs.accessDeniedMember,
          variant: 'destructive',
        });
      } else if (status === 404) {
        toast({
          title: toastMsgs.notFoundTitle,
          description: toastMsgs.notFoundConversation,
          variant: 'destructive',
        });
      } else {
        toast({
          title: t.common.error,
          description: tf(toastMsgs.couldNotAction, { action: toastMsgs[actionKey] }),
          variant: 'destructive',
        });
      }
    }
    loadConversations(undefined, true);
  };

  const handleArchive = (conv: API.Conversation) => {
    apiArchiveConversation(conv.id)
      .then(() => {
        setConversations((prev) => prev.filter((c) => c.id !== conv.id));
        setArchivedConversations((prev) => [...prev, { ...conv, archived: true }]);
        if (activeId === conv.id) setActiveId(undefined);
      })
      .catch((err) => handleApiError(err, 'actionArchive'));
  };

  const handleUnarchive = (conv: API.Conversation) => {
    apiUnarchiveConversation(conv.id)
      .then(() => {
        setArchivedConversations((prev) => prev.filter((c) => c.id !== conv.id));
        loadConversations(undefined, true);
      })
      .catch((err) => handleApiError(err, 'actionUnarchive'));
  };

  const handlePin = (conv: API.Conversation) => {
    apiPinConversation(conv.id).then(() => loadConversations(undefined, true)).catch((err) => handleApiError(err, 'actionPin'));
  };

  const handleUnpin = (conv: API.Conversation) => {
    apiUnpinConversation(conv.id).then(() => loadConversations(undefined, true)).catch((err) => handleApiError(err, 'actionUnpin'));
  };

  const handleSelectMember = useCallback(
    (memberId: number) => {
      const allConvs = [...conversations, ...archivedConversations];
      const existing = allConvs.find((c) => {
        if (c.type !== 'direct') return false;
        const other = c.memberships?.find((m) => {
          const p = getMemberPerson(m);
          const uid = p?.id ?? p?.pk;
          return uid != null && (uid === memberId || String(uid) === String(memberId));
        });
        return !!other;
      });
      if (existing) {
        selectConversation(existing.id);
        if (existing.archived) {
          apiUnarchiveConversation(existing.id)
            .then(() => loadConversations(undefined, true))
            .catch((err) => handleApiError(err, 'actionUnarchive'));
        }
        return;
      }
      apiCreateConversation({
        participants: [memberId],
        title: '',
        type: 'direct',
      })
        .then((res) => {
          const conv = res.data;
          setConversations((prev) => [conv, ...prev]);
          selectConversation(conv.id);
        })
        .catch((err) => handleApiError(err, 'actionStartChat'));
    },
    [conversations, archivedConversations, loadConversations, selectConversation]
  );

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.id === activeId) ??
      archivedConversations.find((c) => c.id === activeId),
    [conversations, archivedConversations, activeId]
  );

  const remoteUserForActiveDirect = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'direct') return null;
    const myEmail = (user?.email ?? '').toLowerCase();
    const peer = activeConversation.memberships?.find(
      (m) => (m.user?.email ?? '').toLowerCase() !== myEmail
    );
    const u = peer?.user;
    if (!u?.id) return null;
    const name =
      `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email || t.conversations.contact;
    return {
      id: u.id,
      name,
      avatar: (u as { image?: string }).image ?? null,
      firstName: u.first_name ?? undefined,
      lastName: u.last_name ?? undefined,
    } satisfies CallRemoteUser;
  }, [activeConversation, user?.email, t.conversations.contact]);

  const groupCallCandidates = useMemo((): CallRemoteUser[] => {
    if (!activeConversation || activeConversation.type !== 'group') return [];
    const myId = user?.id;
    const myEmail = (user?.email ?? '').toLowerCase();
    const seen = new Set<number>();
    const out: CallRemoteUser[] = [];
    for (const m of activeConversation.memberships ?? []) {
      const u = m.user;
      if (!u?.id) continue;
      if (myId != null && u.id === myId) continue;
      if (myEmail && (u.email ?? '').toLowerCase() === myEmail) continue;
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      const name =
        (u as { full_name?: string }).full_name?.trim() ||
        `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() ||
        (u.email ? u.email.split('@')[0] : '') ||
        t.conversations.contact;
      out.push({
        id: u.id,
        name,
        avatar: (u as { image?: string }).image ?? null,
        firstName: u.first_name ?? undefined,
        lastName: u.last_name ?? undefined,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [activeConversation, user?.id, user?.email, t.conversations.contact]);

  const startCallWith = useCallback(
    (remoteUser: CallRemoteUser, kind: GroupCallKind) => {
      if (!activeId) return;
      initiateCall({
        conversationId: activeId,
        targetUserId: remoteUser.id,
        remoteUser,
        kind,
        mode: 'direct',
      });
    },
    [activeId, initiateCall]
  );

  const startConference = useCallback(
    (participants: CallRemoteUser[], kind: GroupCallKind) => {
      if (!activeId || participants.length === 0) return;
      const capped = participants.slice(0, 5);
      const groupTitle =
        activeConversation?.display_name?.trim() ||
        activeConversation?.title?.trim() ||
        t.conversations.call.groupCallTitle;
      initiateCall({
        conversationId: activeId,
        targetUserIds: capped.map((p) => p.id),
        remoteUser: capped[0],
        remoteUsers: capped,
        kind,
        mode: 'conference',
        displayTitle: groupTitle,
      });
    },
    [activeId, activeConversation, initiateCall, t.conversations.call.groupCallTitle]
  );

  const handleStartVoiceCall = () => {
    if (!activeId || !activeConversation) return;
    if (activeConversation.type === 'direct') {
      if (!remoteUserForActiveDirect) {
        toast({
          title: toastMsgs.cannotStartCall,
          description: toastMsgs.cannotResolveParticipant,
          variant: 'destructive',
        });
        return;
      }
      startCallWith(remoteUserForActiveDirect, 'voice');
      return;
    }
    if (groupCallCandidates.length === 0) {
      toast({
        title: toastMsgs.cannotStartCall,
        description: toastMsgs.noOtherParticipants,
        variant: 'destructive',
      });
      return;
    }
    // Conference: ring all members (cap 5 others). Picker only if over cap.
    if (groupCallCandidates.length <= 5) {
      startConference(groupCallCandidates, 'voice');
      return;
    }
    setGroupCallPicker({ open: true, kind: 'voice' });
  };

  const handleStartVideoCall = () => {
    if (!activeId || !activeConversation) return;
    if (activeConversation.type === 'direct') {
      if (!remoteUserForActiveDirect) {
        toast({
          title: toastMsgs.cannotStartCall,
          description: toastMsgs.cannotResolveParticipant,
          variant: 'destructive',
        });
        return;
      }
      startCallWith(remoteUserForActiveDirect, 'video');
      return;
    }
    if (groupCallCandidates.length === 0) {
      toast({
        title: toastMsgs.cannotStartCall,
        description: toastMsgs.noOtherParticipants,
        variant: 'destructive',
      });
      return;
    }
    if (groupCallCandidates.length <= 5) {
      startConference(groupCallCandidates, 'video');
      return;
    }
    setGroupCallPicker({ open: true, kind: 'video' });
  };

  // After deep-link selection, honor ?join=video|voice once conversation is active.
  useEffect(() => {
    const join = searchParams.get('join');
    if (!join || !activeId || !activeConversation || activeConversation.id !== activeId) return;
    if (join !== 'video' && join !== 'voice') return;
    if (callState.status !== 'idle') {
      const next = new URLSearchParams(searchParams);
      next.delete('join');
      setSearchParams(next, { replace: true });
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('join');
    setSearchParams(next, { replace: true });
    if (join === 'video') handleStartVideoCall();
    else handleStartVoiceCall();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, activeConversation?.id, searchParams, callState.status]);

  const handleJoinActiveCall = () => {
    if (!activeId) return;
    const active = useConversationCallPresenceStore.getState().activeByConversation[activeId];
    if (!active) return;
    const remote =
      active.callerId != null
        ? groupCallCandidates.find((p) => p.id === active.callerId) ??
          remoteUserForActiveDirect ?? {
            id: active.callerId,
            name: active.callerName || t.conversations.contact,
          }
        : remoteUserForActiveDirect;
    joinActiveCall({
      conversationId: activeId,
      groupName: active.groupName,
      kind: active.kind,
      mode: active.mode,
      remoteUser: remote ?? null,
      remoteUsers:
        activeConversation?.type === 'group'
          ? groupCallCandidates
          : remote
            ? [remote]
            : [],
      displayTitle:
        activeConversation?.display_name?.trim() ||
        activeConversation?.title?.trim() ||
        t.conversations.call.groupCallTitle,
    });
  };

  /** Appointment "Join Conference": enter the meeting room (no outbound ring). */
  const handleJoinMeetingConference = () => {
    if (!activeId || !activeConversation || callState.status !== 'idle') return;
    const active = useConversationCallPresenceStore.getState().activeByConversation[activeId];
    if (active && active.joinedIds.length > 0 && active.groupName) {
      handleJoinActiveCall();
      return;
    }
    const title =
      activeConversation.active_or_upcoming_appointment?.title ||
      activeConversation.display_name?.trim() ||
      activeConversation.title?.trim() ||
      t.conversations.call.groupCallTitle;
    enterMeetingRoom({
      conversationId: activeId,
      kind: 'video',
      remoteUser: groupCallCandidates[0] ?? null,
      remoteUsers: groupCallCandidates,
      displayTitle: title,
    });
  };

  const handleRecallMissedCall = (kind?: 'voice' | 'video') => {
    if (!activeId || !activeConversation) return;
    const missed = useConversationCallPresenceStore.getState().missedByConversation[activeId];
    const callKind = kind ?? missed?.kind ?? 'voice';
    if (activeConversation.type === 'direct') {
      if (callKind === 'video') handleStartVideoCall();
      else handleStartVoiceCall();
      return;
    }
    if (groupCallCandidates.length === 0) return;
    startConference(groupCallCandidates.slice(0, 5), callKind);
  };

  const callInProgress = callState.status !== 'idle';

  const chatStore = useChatStore();
  const recentMessages = useMemo(
    () => chatStore.notifications.filter((m) => m.is_message),
    [chatStore.notifications]
  );

  useEffect(() => {
    if (recentMessages.length === 0) return;
    const t = setTimeout(() => loadConversations(undefined, true), 600);
    return () => clearTimeout(t);
  }, [recentMessages.length, loadConversations]);

  const lastConversationUpdated = chatStore.lastConversationUpdated;
  useEffect(() => {
    if (!lastConversationUpdated) return;
    const updated = lastConversationUpdated;
    const title = updated.display_name ?? updated.title ?? '';
    const merge = (c: API.Conversation) =>
      c.id === updated.id
        ? { ...c, ...updated, title, display_name: title }
        : c;
    setConversations((prev) => prev.map(merge));
    setArchivedConversations((prev) => prev.map(merge));
    chatStore.clearConversationUpdate();
  }, [lastConversationUpdated]);

  const lastConversationRemovedId = chatStore.lastConversationRemovedId;
  useEffect(() => {
    if (lastConversationRemovedId == null) return;
    const removedId = lastConversationRemovedId;
    setConversations((prev) => prev.filter((c) => c.id !== removedId));
    setArchivedConversations((prev) => prev.filter((c) => c.id !== removedId));
    if (activeId === removedId) setActiveId(undefined);
    setGroupSettingsOpen(false);
    chatStore.clearConversationRemoved();
  }, [lastConversationRemovedId, activeId]);

  const handleConversationPatch = useCallback((conversationId: number, patch: Partial<API.Conversation>) => {
    const merge = (c: API.Conversation) => (c.id === conversationId ? ({ ...c, ...patch } as API.Conversation) : c);
    setConversations((prev) => prev.map(merge));
    setArchivedConversations((prev) => prev.map(merge));
  }, []);

  const handleConfirmLinkCase = useCallback(
    async (caseId: number, row: ShareableSearchCaseHit) => {
      if (!activeConversation || activeConversation.type !== 'group') return;
      const convId = activeConversation.id;
      const prev = activeConversation.linkedCase ?? activeConversation.linked_case ?? null;
      const optimistic: API.LinkedCaseSummary = {
        id: caseId,
        reference: row.reference ?? null,
        title: row.title ?? '',
        status: row.status,
        caseType: row.caseType ?? null,
      };
      handleConversationPatch(convId, { linkedCase: optimistic, linked_case: optimistic });
      setLinkCaseSubmitting(true);
      try {
        const res = await apiLinkConversationCase(convId, caseId);
        const updated = res.data as API.Conversation;
        const lc = updated.linkedCase ?? updated.linked_case ?? null;
        handleConversationPatch(convId, { linkedCase: lc, linked_case: lc } as Partial<API.Conversation>);
        setLinkCaseModalOpen(false);
        const refLabel = lc?.reference ?? String(caseId);
        toast({ title: tf(toastMsgs.caseLinked, { ref: refLabel }) });
      } catch (err) {
        handleConversationPatch(convId, { linkedCase: prev, linked_case: prev } as Partial<API.Conversation>);
        const st = isAxiosError(err) ? err.response?.status : undefined;
        toast({
          title:
            st === 400
              ? toastMsgs.cannotLinkCase
              : st === 403
                ? toastMsgs.accessDenied
                : toastMsgs.couldNotLinkCase,
          description:
            st === 400 ? toastMsgs.linkCaseHint : toastMsgs.tryAgainPermissions,
          variant: 'destructive',
        });
      } finally {
        setLinkCaseSubmitting(false);
      }
    },
    [activeConversation, handleConversationPatch, toast, toastMsgs, tf]
  );

  const handleUnlinkConversationCase = useCallback(async () => {
    if (!activeConversation || activeConversation.type !== 'group') return;
    const convId = activeConversation.id;
    const prev = activeConversation.linkedCase ?? activeConversation.linked_case ?? null;
    handleConversationPatch(convId, { linkedCase: null, linked_case: null } as Partial<API.Conversation>);
    try {
      await apiUnlinkConversationCase(convId);
    } catch (err) {
      handleConversationPatch(convId, { linkedCase: prev, linked_case: prev } as Partial<API.Conversation>);
      const st = isAxiosError(err) ? err.response?.status : undefined;
      toast({
        title: st === 403 ? toastMsgs.accessDenied : toastMsgs.couldNotRemoveLink,
        variant: 'destructive',
      });
    }
  }, [activeConversation, handleConversationPatch, toast, toastMsgs]);

  const activeLinkedCaseForPanel = useMemo(() => {
    const c = activeConversation;
    if (!c || c.type !== 'group') return null;
    return c.linkedCase ?? c.linked_case ?? null;
  }, [activeConversation]);

  useEffect(() => {
    setPinnedForContext([]);
    setConversationFiles([]);
    setContextSheetOpen(false);
  }, [activeId]);

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 1200px)');
    const onChange = () => {
      if (mql.matches) setContextSheetOpen(false);
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const bumpWorkspaceCache = useCallback(() => {
    if (remoteUserForActiveDirect?.id) {
      invalidateUserWorkspaceCache(remoteUserForActiveDirect.id);
    }
    setWorkspaceRefreshKey((k) => k + 1);
  }, [remoteUserForActiveDirect?.id]);

  const openCaseById = useCallback((caseId: number, tab?: LinkedMatterTab) => {
    void (async () => {
      try {
        const res = await apiGetCase(caseId);
        const path = caseWorkspacePath(res.data);
        navigate(tab ? `${path}?tab=${encodeURIComponent(tab)}` : path);
      } catch {
        void navigateToCaseById(navigate, caseId);
      }
    })();
  }, [navigate]);

  const handleSendShared = useCallback(
    async (args: {
      messageType: API.MessageType;
      sharedCaseId?: number;
      sharedTaskId?: number;
      sharedAppointmentId?: number;
      sharedItem: API.SharedItem;
    }) => {
      if (!activeId || !user?.id) return;
      const tempId = -Math.abs(Date.now());
      const optimistic: API.Message = {
        id: tempId,
        conversation: activeId,
        sender: user.id,
        body: '',
        sent_at: new Date().toISOString(),
        is_own: true,
        messageType: args.messageType,
        sharedItem: args.sharedItem,
        ...(args.sharedCaseId != null ? { sharedCaseId: args.sharedCaseId } : {}),
        ...(args.sharedTaskId != null ? { sharedTaskId: args.sharedTaskId } : {}),
        ...(args.sharedAppointmentId != null ? { sharedAppointmentId: args.sharedAppointmentId } : {}),
      };
      setLastLocallySentMessage({ key: Date.now(), message: optimistic });
      try {
        const res = await apiSendMessage({
          conversation: activeId,
          body: '',
          messageType: args.messageType,
          sharedCaseId: args.sharedCaseId,
          sharedTaskId: args.sharedTaskId,
          sharedAppointmentId: args.sharedAppointmentId,
        });
        if (res.data) {
          setLastLocallySentMessage({
            key: Date.now(),
            message: res.data,
            replaceTempId: tempId,
          });
        }
      } catch (err) {
        if (isAxiosError(err)) {
          const st = err.response?.status;
          if (st === 400) {
            const data = err.response?.data as Record<string, unknown> | undefined;
            const detail =
              data && typeof data === 'object'
                ? Object.values(data)
                    .map((v) => {
                      const raw = Array.isArray(v) ? String(v[0]) : String(v);
                      return localizeApiMessage(raw, raw);
                    })
                    .filter(Boolean)
                    .join(' ')
                : '';
            toast({
              title: toastMsgs.invalidShare,
              description: detail || toastMsgs.invalidShareHint,
              variant: 'destructive',
            });
          } else if (st === 403) {
            toast({
              title: toastMsgs.accessDenied,
              description: toastMsgs.cannotSendShare,
              variant: 'destructive',
            });
          } else {
            toast({
              title: toastMsgs.shareNotSent,
              description: toastMsgs.shareNotSentHint,
              variant: 'destructive',
            });
          }
        } else {
          toast({
            title: toastMsgs.shareNotSent,
            description: toastMsgs.shareNotSentHint,
            variant: 'destructive',
          });
        }
        setLastLocallySentMessage({ key: Date.now(), removeOnlyId: tempId });
      }
    },
    [activeId, user?.id, toast, toastMsgs]
  );

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-transparent text-[13px] font-sans">
      <ConversationList
        className={cn(
          activeId != null ? 'hidden md:flex' : 'flex'
        )}
        isLoading={isLoading}
        conversations={conversations}
        archivedConversations={archivedConversations}
        showArchived={showArchived}
        archivedLoading={archivedLoading}
        onToggleArchived={() => {
          setShowArchived((s) => !s);
          if (!showArchived) loadArchived();
        }}
        onArchive={handleArchive}
        onUnarchive={handleUnarchive}
        onPin={handlePin}
        onUnpin={handleUnpin}
        onDelete={(conv) => deleteChatModalRef.current?.show(conv)}
        onRename={(conv) => renameGroupModalRef.current?.show(conv)}
        onChangeIcon={(conv) => changeGroupIconModalRef.current?.show(conv)}
        onOpenGroupSettings={(conv) => {
          setActiveId(conv.id);
          setGroupSettingsOpen(true);
        }}
        activeId={activeId}
        onSelectConversation={selectConversation}
        onNewChat={() => newChatModalRef.current?.show()}
        onSelectMember={handleSelectMember}
        onOpenLinkedCase={openCaseById}
      />

      <div
        className={cn(
          'flex h-full min-h-0 min-w-0 flex-1 flex-col',
          activeId == null ? 'hidden md:flex' : 'flex'
        )}
      >
        <ChatWindow
          ref={chatWindowRef}
          conversation={activeConversation}
          onBack={() => {
            setActiveId(undefined);
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete('selected');
              return next;
            });
          }}
          onCallVoice={handleStartVoiceCall}
          onCallVideo={handleStartVideoCall}
          onJoinMeeting={handleJoinMeetingConference}
          callInProgress={callInProgress}
          onJoinActiveCall={handleJoinActiveCall}
          onRecallMissedCall={handleRecallMissedCall}
          onOpenSettings={() => setGroupSettingsOpen(true)}
          onStartNewChat={portalClient ? undefined : () => newChatModalRef.current?.show()}
          onDeleteConversation={(conv) => deleteChatModalRef.current?.show(conv)}
          onChangeIcon={(conv) => changeGroupIconModalRef.current?.show(conv)}
          onOpenGroupSettings={() => setGroupSettingsOpen(true)}
          onConversationOpen={debouncedRefetch}
          onNavigateToConversation={(id) => setActiveId(id)}
          isTyping={isTyping}
          lastLocallySentMessage={lastLocallySentMessage}
          onOpenSharedCase={openCaseById}
          onOpenSharedTask={(id) => setPanelTaskId(id)}
          onOpenSharedAppointment={(id) => setPanelAppointmentId(id)}
          onPinnedMessagesChange={setPinnedForContext}
          onConversationFilesChange={setConversationFiles}
          onOpenLinkCaseModal={portalClient ? undefined : () => setLinkCaseModalOpen(true)}
          onUnlinkConversationCase={portalClient ? undefined : handleUnlinkConversationCase}
          onOpenLinkedCase={portalClient ? undefined : openCaseById}
          onOpenContext={portalClient ? undefined : () => setContextSheetOpen(true)}
        />

        {activeId && (
          <Composer
            disabled={!activeId}
            conversationId={activeId}
            onSendShared={portalClient ? undefined : handleSendShared}
            onSend={async (text, attachments) => {
              if (!activeId) return;
              const trimmed = text.trim();
              if (trimmed || (attachments && attachments.length > 0)) {
                try {
                  const res = await apiSendMessage({
                    conversation: activeId,
                    body: trimmed,
                    attachments: attachments ?? [],
                  });
                  if (res.data) {
                    setLastLocallySentMessage({ key: Date.now(), message: res.data });
                  }
                } catch {
                  toast({
                    title: toastMsgs.messageNotSent,
                    description: toastMsgs.messageNotSentHint,
                    variant: 'destructive',
                  });
                  throw new Error('send-failed');
                }
              }
            }}
            onAttachFiles={(files) => {
              if (!activeId) return;
              apiSendMessage({
                conversation: activeId,
                body: '',
                attachments: files,
              })
                .then((res) => {
                  if (res.data) {
                    setLastLocallySentMessage({ key: Date.now(), message: res.data });
                  }
                })
                .catch(() => {
                  toast({
                    title: toastMsgs.messageNotSent,
                    description: toastMsgs.messageNotSentHint,
                    variant: 'destructive',
                  });
                });
            }}
            onRecordVoice={async (blob) => {
              if (!activeId) return;
              try {
                const res = await apiSendMessage({
                  conversation: activeId,
                  body: '',
                  attachments: [
                    new File([blob], 'voice.webm', { type: 'audio/webm' }),
                  ],
                });
                if (res.data) {
                  setLastLocallySentMessage({ key: Date.now(), message: res.data });
                }
              } catch {
                toast({
                  title: toastMsgs.messageNotSent,
                  description: toastMsgs.messageNotSentHint,
                  variant: 'destructive',
                });
                throw new Error('send-failed');
              }
            }}
          />
        )}
      </div>

      {portalClient ? null : (
      <>
      <div className="hidden h-full min-h-0 min-[1200px]:flex">
        <ContextPanel
          conversation={activeConversation}
          isOpen={contextPanelOpen}
          onToggle={() => setContextPanelOpen((o) => !o)}
          peerUserId={remoteUserForActiveDirect?.id ?? null}
          workspaceRefreshKey={workspaceRefreshKey}
          onOpenTask={(id) => setPanelTaskId(id)}
          onWorkspaceTaskMutated={bumpWorkspaceCache}
          linkedCaseSummary={activeLinkedCaseForPanel}
          canManageGroupCase={activeConversation?.type === 'group'}
          onOpenLinkCaseModal={() => setLinkCaseModalOpen(true)}
          onUnlinkConversationCase={handleUnlinkConversationCase}
          onOpenLinkedCase={openCaseById}
          onOpenLinkedCaseTab={openCaseById}
          panelPinnedMessages={pinnedForContext}
          onPanelPinnedMessageClick={(id) => chatWindowRef.current?.scrollToMessage(id)}
          conversationFiles={conversationFiles}
          onOpenGroupSettings={() => setGroupSettingsOpen(true)}
        />
      </div>

      <ConversationContextSheet open={contextSheetOpen} onOpenChange={setContextSheetOpen}>
        <ContextPanel
          conversation={activeConversation}
          isOpen
          hideToggle
          variant="overlay"
          onToggle={() => setContextSheetOpen(false)}
          peerUserId={remoteUserForActiveDirect?.id ?? null}
          workspaceRefreshKey={workspaceRefreshKey}
          onOpenTask={(id) => {
            setContextSheetOpen(false);
            setPanelTaskId(id);
          }}
          onWorkspaceTaskMutated={bumpWorkspaceCache}
          linkedCaseSummary={activeLinkedCaseForPanel}
          canManageGroupCase={activeConversation?.type === 'group'}
          onOpenLinkCaseModal={() => {
            setContextSheetOpen(false);
            setLinkCaseModalOpen(true);
          }}
          onUnlinkConversationCase={handleUnlinkConversationCase}
          onOpenLinkedCase={openCaseById}
          onOpenLinkedCaseTab={openCaseById}
          panelPinnedMessages={pinnedForContext}
          onPanelPinnedMessageClick={(id) => {
            setContextSheetOpen(false);
            chatWindowRef.current?.scrollToMessage(id);
          }}
          conversationFiles={conversationFiles}
          onOpenGroupSettings={() => {
            setContextSheetOpen(false);
            setGroupSettingsOpen(true);
          }}
        />
      </ConversationContextSheet>

      {activeConversation?.type === 'group' && (
        <LinkCaseModal
          open={linkCaseModalOpen}
          onOpenChange={setLinkCaseModalOpen}
          onConfirm={handleConfirmLinkCase}
          confirming={linkCaseSubmitting}
        />
      )}
      </>
      )}

      <TaskDetailPanel
        taskId={panelTaskId}
        open={panelTaskId != null}
        onOpenChange={(v) => {
          if (!v) setPanelTaskId(null);
        }}
        onEdit={(t) => taskUpdateRef.current?.show(t)}
        portalContainer={null}
        onOpenCase={openCaseById}
      />
      <AppointmentDetailPanel
        appointmentId={panelAppointmentId}
        open={panelAppointmentId != null}
        onOpenChange={(v) => {
          if (!v) setPanelAppointmentId(null);
        }}
        onEdit={(a: Appointment) => appointmentUpdateRef.current?.show(a)}
        portalContainer={null}
        onOpenCase={openCaseById}
      />
      <TaskUpdateModal ref={taskUpdateRef} onSuccess={bumpWorkspaceCache} />
      <AppointmentUpdateModal ref={appointmentUpdateRef} onSuccess={bumpWorkspaceCache} />

      <NewChatModal
        ref={newChatModalRef}
        existingConversations={[...conversations, ...archivedConversations]}
        currentUserEmail={user?.email}
        onCreateConversation={(conversation) => {
          const alreadyListed =
            conversations.some((c) => c.id === conversation.id) ||
            archivedConversations.some((c) => c.id === conversation.id);
          if (alreadyListed) {
            toast({
              title: t.conversations.alreadyOpenTitle,
              description: t.conversations.alreadyOpenDescription,
            });
          }
          if (archivedConversations.some((c) => c.id === conversation.id)) {
            setShowArchived(true);
          }
          selectConversation(conversation.id);
          loadConversations(undefined, true);
        }}
      />

      <GroupSettingsDialog
        conversation={activeConversation?.type === 'group' ? activeConversation : null}
        open={groupSettingsOpen && activeConversation?.type === 'group'}
        onOpenChange={setGroupSettingsOpen}
        onUpdated={(updated) => {
          const merge = (c: API.Conversation) =>
            c.id === updated.id ? { ...c, ...updated } : c;
          setConversations((prev) => prev.map(merge));
          setArchivedConversations((prev) => prev.map(merge));
        }}
        onRename={(conv) => renameGroupModalRef.current?.show(conv)}
        onChangeIcon={(conv) => changeGroupIconModalRef.current?.show(conv)}
        onLeave={(conv) => {
          setGroupSettingsOpen(false);
          deleteChatModalRef.current?.show(conv);
        }}
        onDeleteGroup={(conv) => {
          setGroupSettingsOpen(false);
          deleteChatModalRef.current?.show(conv, { deleteForEveryone: true });
        }}
      />

      <DeleteChatModal
        ref={deleteChatModalRef}
        onSuccess={(conversation) => {
          setConversations((prev) => prev.filter((c) => c.id !== conversation.id));
          setArchivedConversations((prev) => prev.filter((c) => c.id !== conversation.id));
          if (activeId === conversation.id) setActiveId(undefined);
          loadConversations(undefined, true);
        }}
      />

      <RenameGroupModal
        ref={renameGroupModalRef}
        onSuccess={(updated) => {
          const merge = (c: API.Conversation) =>
            c.id === updated.id
              ? { ...c, ...updated, title: updated.title, display_name: updated.display_name ?? updated.title }
              : c;
          setConversations((prev) => prev.map(merge));
          setArchivedConversations((prev) => prev.map(merge));
        }}
      />

      <ChangeGroupIconModal
        ref={changeGroupIconModalRef}
        onSuccess={(updated) => {
          const merge = (c: API.Conversation) =>
            c.id === updated.id
              ? { ...c, ...updated, icon_url: updated.icon_url, icon_preset_emoji: updated.icon_preset_emoji }
              : c;
          setConversations((prev) => prev.map(merge));
          setArchivedConversations((prev) => prev.map(merge));
        }}
      />

      <GroupCallParticipantPicker
        open={groupCallPicker.open}
        onOpenChange={(open) => setGroupCallPicker((prev) => ({ ...prev, open }))}
        kind={groupCallPicker.kind}
        participants={groupCallCandidates}
        title={toastMsgs.selectCallParticipant}
        description={
          groupCallPicker.kind === 'video'
            ? toastMsgs.selectVideoParticipantHint
            : toastMsgs.selectVoiceParticipantHint
        }
        searchPlaceholder={toastMsgs.searchParticipants}
        emptyLabel={
          groupCallCandidates.length === 0
            ? toastMsgs.noOtherParticipants
            : toastMsgs.noMatchingParticipants
        }
        onSelect={(remoteUser) => {
          // Over-cap groups: picking one starts a conference that can grow as others join later;
          // for now start conference with selected + up to 4 more from list.
          const rest = groupCallCandidates.filter((p) => p.id !== remoteUser.id).slice(0, 4);
          startConference([remoteUser, ...rest], groupCallPicker.kind);
        }}
      />
    </div>
  );
};

export default ConversationsPage;
