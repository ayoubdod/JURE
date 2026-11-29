import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import useUserStore from './userStore';
import { devError, devLog } from '@/utils/devLog';

/** Inbox row from chat WS / MessageNotificationSerializer. */
export type ChatInboxSender = {
  id?: number;
  first_name?: string;
  last_name?: string;
  email?: string;
  full_name?: string;
  image?: string;
};

export type ChatInboxNotification = {
  id?: number;
  sender?: ChatInboxSender;
  body?: string;
  created?: string;
  unread?: boolean;
  conversation_id?: number;
  conversationId?: number;
  conversation?: number | { id?: number };
  is_message?: boolean;
};

export type ChatWsMessage = {
  type: string;
  payload?: unknown;
  user_id?: number;
  online_user_ids?: number[];
  online_member_ids?: number[];
  online?: number[];
};

/** @deprecated Prefer ChatWsMessage — kept for callSessionStore subscribers. */
export type WebSocketMessage = ChatWsMessage;

const callMessageSubscribers = new Set<(msg: ChatWsMessage) => void>();

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
}

function parseLastSeenMap(value: unknown): Record<number, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const id = Number(k);
    if (!Number.isFinite(id) || typeof v !== 'string' || !v.trim()) continue;
    out[id] = v;
  }
  return out;
}

function parseStatusMap(value: unknown): Record<number, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const id = Number(k);
    if (!Number.isFinite(id) || typeof v !== 'string' || !v.trim()) continue;
    out[id] = v.toUpperCase();
  }
  return out;
}

function mergeLastSeen(
  prev: Record<number, string>,
  patch: Record<number, string>
): Record<number, string> {
  if (!Object.keys(patch).length) return prev;
  return { ...prev, ...patch };
}

function mergeStatuses(
  prev: Record<number, string>,
  patch: Record<number, string>
): Record<number, string> {
  if (!Object.keys(patch).length) return prev;
  return { ...prev, ...patch };
}

function firstNumberArray(...candidates: unknown[]): number[] {
  for (const c of candidates) {
    const arr = asNumberArray(c);
    if (arr.length > 0 || Array.isArray(c)) return arr;
  }
  return [];
}

function conversationIdOf(
  n: {
    conversation_id?: unknown;
    conversationId?: unknown;
    conversation?: unknown;
  } | null | undefined
): number | null {
  if (!n) return null;
  const raw = n.conversation_id ?? n.conversationId ?? n.conversation;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'number') {
    return (raw as { id: number }).id;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function markInboxRead(
  notifications: ChatInboxNotification[],
  conversationId: number
): ChatInboxNotification[] {
  return notifications.map((n) => {
    if (conversationIdOf(n) !== conversationId) return n;
    if (n?.unread === false) return n;
    return { ...n, unread: false };
  });
}

function sumUnread(unreadByConversationId: Record<number, number>): number {
  let total = 0;
  for (const n of Object.values(unreadByConversationId)) {
    if (typeof n === 'number' && n > 0) total += n;
  }
  return total;
}

/**
 * Align inbox rows with REST unread counts.
 * - Conversations with unread_count === 0 → force inbox unread=false
 * - Conversations missing from the list (left/deleted) → force unread=false
 * Badge total comes from unreadByConversationId, not raw inbox flags.
 */
function reconcileInboxWithCounts(
  notifications: ChatInboxNotification[],
  unreadByConversationId: Record<number, number>
): ChatInboxNotification[] {
  if (!notifications.length) return notifications;
  let changed = false;
  const next = notifications.map((n) => {
    const convId = conversationIdOf(n);
    if (convId == null) {
      if (n?.unread === false) return n;
      changed = true;
      return { ...n, unread: false };
    }
    const count = unreadByConversationId[convId] ?? 0;
    const shouldUnread = count > 0;
    if (Boolean(n?.unread) === shouldUnread) return n;
    changed = true;
    return { ...n, unread: shouldUnread };
  });
  return changed ? next : notifications;
}

function inboxListFromPayload(payload: unknown): ChatInboxNotification[] {
  if (Array.isArray(payload)) return payload as ChatInboxNotification[];
  const record = asRecord(payload);
  if (Array.isArray(record.notifications)) {
    return record.notifications as ChatInboxNotification[];
  }
  return [];
}

/** Subscribe to `call.*` messages on the main chat WebSocket (signaling). */
export function subscribeCallMessages(handler: (msg: ChatWsMessage) => void): () => void {
  callMessageSubscribers.add(handler);
  return () => {
    callMessageSubscribers.delete(handler);
  };
}

export interface ChatStore {
  // Connection state
  isConnected: boolean;
  isConnecting: boolean;
  connectionError: string | null;
  user: { id: number; email: string } | null;
  notifications: ChatInboxNotification[];
  /** Last conversation.updated payload for subscribers to merge into their lists */
  lastConversationUpdated: API.Conversation | null;
  lastConversationRemovedId: number | null;
  /** IDs of users/members currently connected to chat (from online_user_ids, online_member_ids, or online). In this app they are the same. */
  onlineIds: number[];
  /** Last chat disconnect time by user id (ISO). */
  lastSeenById: Record<number, string>;
  /** Peer workplace modes from presence payloads. */
  statusById: Record<number, string>;
  /** Conversation currently open in the chat window — new inbox items for it are stored as read. */
  viewingConversationId: number | null;
  /** Source of truth for chat badges: conversation id → unread_count from REST. */
  unreadByConversationId: Record<number, number>;
  /** Sum of unreadByConversationId — use this for sidebar/header badges. */
  unreadTotal: number;

  // WebSocket instance
  ws: WebSocket | null;

  // Connection methods
  connect: () => Promise<void>;
  disconnect: () => void;
  clearConversationUpdate: () => void;
  clearConversationRemoved: () => void;
  setViewingConversationId: (id: number | null) => void;
  markConversationInboxRead: (conversationId: number) => void;
  /** Align inbox unread flags with conversation.unread_count from the REST API. */
  reconcileInboxWithConversationUnread: (
    conversations: Array<{ id: number; unread_count?: number; unreadCount?: number }>
  ) => void;
}

const useChatStore = create<ChatStore>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    isConnected: false,
    isConnecting: false,
    connectionError: null,
    user: null,
    ws: null,
    notifications: [],
    lastConversationUpdated: null,
    lastConversationRemovedId: null,
    onlineIds: [],
    lastSeenById: {},
    statusById: {},
    viewingConversationId: null,
    unreadByConversationId: {},
    unreadTotal: 0,
    // Connection methods
    connect: async () => {
      const state = get();

      // Already connected / connecting — avoid tearing down on layout re-renders
      if (state.isConnecting) return;
      if (state.ws && (state.isConnected || state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
        return;
      }

      // Close existing connection if any
      if (state.ws) {
        state.disconnect();
      }

      set({
        isConnecting: true,
        connectionError: null,
      });

      try {
        if (!useUserStore.getState().isLoggedIn) {
          throw new Error('Not authenticated');
        }

        const { getChatWsUrl } = await import('@/config/api');
        const ws = new WebSocket(getChatWsUrl());

        ws.onopen = () => {
          set({
            isConnected: true,
            isConnecting: false,
            connectionError: null,
            ws,
          });
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data) as ChatWsMessage;

            if (typeof data.type === 'string' && data.type.startsWith('call.')) {
              callMessageSubscribers.forEach((fn) => {
                try {
                  fn(data);
                } catch (e) {
                  devError('call message subscriber error:', e);
                }
              });
            }

            // Handle different message types from ChatConsumer
            switch (data.type) {
              case 'connection.established': {
                const payload = data.payload;
                const payloadObj = asRecord(payload);
                let notifications = inboxListFromPayload(payload);
                const viewing = get().viewingConversationId;
                if (viewing != null) {
                  notifications = markInboxRead(notifications, viewing);
                }
                const onlineIds = firstNumberArray(
                  payloadObj.online_user_ids,
                  payloadObj.online_member_ids,
                  payloadObj.online,
                  payloadObj.users,
                  data.online_user_ids,
                  data.online_member_ids,
                  data.online
                );
                // Do not force-add self — Invisible users must stay off the online list.
                const lastSeenPatch = parseLastSeenMap(payloadObj.last_seen);
                const statusPatch = parseStatusMap(payloadObj.statuses);
                set({
                  notifications,
                  onlineIds,
                  lastSeenById: mergeLastSeen(get().lastSeenById, lastSeenPatch),
                  statusById: mergeStatuses(get().statusById, statusPatch),
                });
                break;
              }
              case 'presence.list':
              case 'presence.update': {
                const p = data.payload;
                const payloadObj = asRecord(p);
                const onlineIds = firstNumberArray(
                  payloadObj.online_user_ids,
                  payloadObj.online_member_ids,
                  Array.isArray(p) ? p : payloadObj.online,
                  payloadObj.users,
                  data.online_user_ids,
                  data.online_member_ids,
                  data.online
                );
                const lastSeenPatch = parseLastSeenMap(payloadObj.last_seen);
                const statusPatch = parseStatusMap(payloadObj.statuses);
                set({
                  onlineIds,
                  lastSeenById: mergeLastSeen(get().lastSeenById, lastSeenPatch),
                  statusById: mergeStatuses(get().statusById, statusPatch),
                });
                break;
              }
              case 'mode.changed': {
                const payloadObj = asRecord(data.payload);
                const mode =
                  typeof payloadObj.mode === 'string' ? payloadObj.mode.toUpperCase() : null;
                const modeUntil =
                  typeof payloadObj.mode_until === 'string'
                    ? payloadObj.mode_until
                    : payloadObj.mode_until === null
                      ? null
                      : undefined;
                if (mode) {
                  const userStore = useUserStore.getState();
                  if (userStore.user) {
                    userStore.setUser({
                      ...userStore.user,
                      mode,
                      ...(modeUntil !== undefined ? { mode_until: modeUntil } : {}),
                    });
                  }
                }
                break;
              }
              case 'notification.new': {
                const payload = (data.payload ?? {}) as ChatInboxNotification;
                const convId = conversationIdOf(payload);
                const viewing = get().viewingConversationId;
                const isViewing = convId != null && viewing === convId;
                const nextPayload = isViewing ? { ...payload, unread: false } : { ...payload, unread: true };
                const unreadByConversationId = { ...get().unreadByConversationId };
                if (convId != null && !isViewing) {
                  unreadByConversationId[convId] = (unreadByConversationId[convId] ?? 0) + 1;
                }
                set({
                  notifications: [nextPayload, ...get().notifications],
                  unreadByConversationId,
                  unreadTotal: sumUnread(unreadByConversationId),
                });
                break;
              }
              case 'error': {
                const err = asRecord(data.payload);
                const message =
                  typeof err.message === 'string' ? err.message : 'WebSocket error';
                devError('WebSocket error:', data.payload);
                set({ connectionError: message });
                break;
              }
              case 'conversation.updated': {
                const updated = data.payload as API.Conversation | null | undefined;
                if (updated && typeof updated.id === 'number') {
                  const patch: Partial<ChatStore> = { lastConversationUpdated: updated };
                  const rawUnread =
                    (updated as { unread_count?: number }).unread_count ??
                    (updated as { unreadCount?: number }).unreadCount;
                  if (typeof rawUnread === 'number') {
                    const unreadByConversationId = {
                      ...get().unreadByConversationId,
                      [updated.id]: Math.max(0, rawUnread),
                    };
                    patch.unreadByConversationId = unreadByConversationId;
                    patch.unreadTotal = sumUnread(unreadByConversationId);
                    if (rawUnread === 0) {
                      patch.notifications = markInboxRead(get().notifications, updated.id);
                    }
                  }
                  set(patch);
                }
                break;
              }
              case 'conversation.removed': {
                const payload = asRecord(data.payload);
                const removedId = payload.id;
                if (typeof removedId === 'number') {
                  const unreadByConversationId = { ...get().unreadByConversationId };
                  delete unreadByConversationId[removedId];
                  set({
                    lastConversationRemovedId: removedId,
                    notifications: markInboxRead(get().notifications, removedId),
                    unreadByConversationId,
                    unreadTotal: sumUnread(unreadByConversationId),
                  });
                }
                break;
              }
              case 'session.replaced':
                import('@/utils/sessionReplaced').then(({ handleSessionReplaced }) => {
                  handleSessionReplaced();
                });
                break;

              default:
                if (!data.type?.startsWith('call.')) {
                  devLog('Unknown message type:', data.type);
                }
            }
          } catch (error) {
            devError('Error parsing WebSocket message:', error);
          }
        };

        ws.onclose = (event) => {
          set({
            isConnected: false,
            isConnecting: false,
            ws: null,
            user: null,
            connectionError:
              event.code !== 1000 && event.code !== 4008
                ? `Connection closed: ${event.reason || 'Unknown error'}`
                : null,
          });
          if (event.code === 4008) {
            import('@/utils/sessionReplaced').then(({ handleSessionReplaced }) => {
              handleSessionReplaced();
            });
          }
        };

        ws.onerror = (error) => {
          devError('WebSocket error:', error);
          set({
            isConnected: false,
            isConnecting: false,
            connectionError: 'Connection failed',
          });
        };
      } catch (error) {
        devError('Failed to connect to WebSocket:', error);
        set({
          isConnecting: false,
          connectionError: error instanceof Error ? error.message : 'Connection failed',
        });
      }
    },

    disconnect: () => {
      const state = get();
      if (state.ws) {
        state.ws.close();
        set({
          ws: null,
          isConnected: false,
          isConnecting: false,
          user: null,
          notifications: [],
          unreadByConversationId: {},
          unreadTotal: 0,
          viewingConversationId: null,
        });
      }
    },

    clearConversationUpdate: () => set({ lastConversationUpdated: null }),
    clearConversationRemoved: () => set({ lastConversationRemovedId: null }),
    setViewingConversationId: (id) => set({ viewingConversationId: id }),
    markConversationInboxRead: (conversationId) => {
      const unreadByConversationId = { ...get().unreadByConversationId, [conversationId]: 0 };
      set({
        notifications: markInboxRead(get().notifications, conversationId),
        unreadByConversationId,
        unreadTotal: sumUnread(unreadByConversationId),
      });
    },
    reconcileInboxWithConversationUnread: (conversations) => {
      const unreadByConversationId: Record<number, number> = {};
      for (const c of conversations) {
        if (typeof c?.id !== 'number') continue;
        const count =
          typeof c.unread_count === 'number'
            ? c.unread_count
            : typeof c.unreadCount === 'number'
              ? c.unreadCount
              : 0;
        unreadByConversationId[c.id] = Number.isFinite(count) ? Math.max(0, count) : 0;
      }
      const next = reconcileInboxWithCounts(get().notifications, unreadByConversationId);
      set({
        notifications: next,
        unreadByConversationId,
        unreadTotal: sumUnread(unreadByConversationId),
      });
    },
  }))
);

// Subscribe to user store changes to handle logout
useUserStore.subscribe((state) => {
  if (!state.isLoggedIn) {
    // Disconnect WebSocket when user logs out
    useChatStore.getState().disconnect();
  }
});

export default useChatStore;
