import { useSyncExternalStore } from "react";
import { ApiError, apiRequest } from "./api.ts";
import type { OpsKpiCounters, OpsStationPayload } from "../components/whatsapp/types.ts";
import type {
  WhatsAppInternalNote,
  WhatsAppMessageRecord,
} from "../shared/types.ts";

export const EMPTY_WHATSAPP_KPI: OpsKpiCounters = {
  activeConversations: 0,
  unread: 0,
  unassigned: 0,
  overdue: 0,
  totalDebtors: 0,
  upcomingInterviews: 0,
  incompleteRequests: 0,
  tasksOverdue: 0,
  pendingPromises: 0,
};

const EMPTY_STATION: OpsStationPayload = {
  isAdmin: false,
  accounts: [],
  chats: [],
  approvedCandidates: [],
  clients: [],
  teamMembers: [],
  templates: [],
};

const MAX_CACHED_CHAT_THREADS = 5;
const MAX_MESSAGES_PER_CHAT = 60;
const STATION_FRESH_WINDOW_MS = 4000;
const ERROR_COOLDOWN_MS = 10_000;

export interface SharedWhatsAppState {
  station: OpsStationPayload;
  kpi: OpsKpiCounters;
  activeChatId: string | null;
  selectedAccountId: string;
  messagesByChatId: Record<string, WhatsAppMessageRecord[]>;
  notesByChatId: Record<string, WhatsAppInternalNote[]>;
  loadingStation: boolean;
  loadingChatId: string | null;
  error: string | null;
  lastLoadedAt: number;
  lastErrorAt: number;
  hasLoadedOnce: boolean;
}

let state: SharedWhatsAppState = {
  station: EMPTY_STATION,
  kpi: EMPTY_WHATSAPP_KPI,
  activeChatId: null,
  selectedAccountId: "wa-main-01",
  messagesByChatId: {},
  notesByChatId: {},
  loadingStation: false,
  loadingChatId: null,
  error: null,
  lastLoadedAt: 0,
  lastErrorAt: 0,
  hasLoadedOnce: false,
};

const recentChatOrder: string[] = [];
const listeners = new Set<() => void>();
let inFlightStationPromise: Promise<OpsStationPayload> | null = null;
const inFlightChatMap = new Map<
  string,
  Promise<{ messages: WhatsAppMessageRecord[]; notes: WhatsAppInternalNote[] } | null>
>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

function setState(updater: (prev: SharedWhatsAppState) => SharedWhatsAppState): void {
  state = updater(state);
  emit();
}

function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function rememberChatCache(
  chatId: string,
  messages: WhatsAppMessageRecord[],
  notes?: WhatsAppInternalNote[]
): void {
  const existingIdx = recentChatOrder.indexOf(chatId);
  if (existingIdx !== -1) recentChatOrder.splice(existingIdx, 1);
  recentChatOrder.push(chatId);

  const nextMessages = {
    ...state.messagesByChatId,
    [chatId]: messages.slice(-MAX_MESSAGES_PER_CHAT),
  };
  const nextNotes = { ...state.notesByChatId };
  if (notes !== undefined) {
    nextNotes[chatId] = notes;
  }

  while (recentChatOrder.length > MAX_CACHED_CHAT_THREADS) {
    const evicted = recentChatOrder.shift();
    if (evicted && evicted !== state.activeChatId) {
      delete nextMessages[evicted];
      delete nextNotes[evicted];
    }
  }

  setState((prev) => ({
    ...prev,
    messagesByChatId: nextMessages,
    notesByChatId: nextNotes,
    station: {
      ...prev.station,
      chats: prev.station.chats.map((c) =>
        c.id === chatId ? { ...c, unreadCount: 0 } : c
      ),
    },
  }));
}

export function getSharedWhatsAppState(): SharedWhatsAppState {
  return state;
}

export function subscribeSharedWhatsAppState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSharedWhatsAppState(): SharedWhatsAppState {
  return useSyncExternalStore(
    subscribeSharedWhatsAppState,
    getSharedWhatsAppState,
    getSharedWhatsAppState
  );
}

export function setSharedActiveChatId(chatId: string | null): void {
  if (state.activeChatId === chatId) return;
  setState((prev) => ({ ...prev, activeChatId: chatId }));
}

export function setSharedSelectedAccountId(accountId: string): void {
  if (!accountId || state.selectedAccountId === accountId) return;
  setState((prev) => ({ ...prev, selectedAccountId: accountId }));
}

export function updateSharedStation(
  updater: (prev: OpsStationPayload) => OpsStationPayload
): void {
  setState((prev) => ({ ...prev, station: updater(prev.station) }));
}

export async function loadWhatsAppStation(options?: {
  force?: boolean;
  includeKpi?: boolean;
  silent?: boolean;
  preferredChatId?: string | null;
  skipDefaultChatSelection?: boolean;
  requestFn?: typeof apiRequest;
}): Promise<OpsStationPayload> {
  const req = options?.requestFn ?? apiRequest;
  const force = Boolean(options?.force);
  const now = Date.now();

  if (isBrowserOffline()) {
    if (!state.hasLoadedOnce && !options?.silent) {
      setState((prev) => ({
        ...prev,
        loadingStation: false,
        error: "لا يوجد اتصال بالشبكة حالياً",
      }));
    }
    return state.station;
  }

  if (
    !force &&
    state.hasLoadedOnce &&
    now - state.lastLoadedAt < STATION_FRESH_WINDOW_MS &&
    (!options?.includeKpi || state.kpi.activeConversations > 0 || state.station.chats.length === 0)
  ) {
    return state.station;
  }

  if (!force && state.lastErrorAt > 0 && now - state.lastErrorAt < ERROR_COOLDOWN_MS) {
    return state.station;
  }

  if (inFlightStationPromise) {
    return inFlightStationPromise;
  }

  if (!options?.silent) {
    setState((prev) => ({ ...prev, loadingStation: true, error: null }));
  }

  inFlightStationPromise = (async () => {
    try {
      const stationReq = req<OpsStationPayload>("/whatsapp/ops/station", {
        skipOfflineCache: true,
      });
      const kpiReq = options?.includeKpi
        ? req<OpsKpiCounters>("/whatsapp/ops/kpi", { skipOfflineCache: true })
        : Promise.resolve<OpsKpiCounters | null>(null);

      const [stationRes, kpiRes] = await Promise.all([stationReq, kpiReq]);

      setState((prev) => {
        const nextAccounts = stationRes.accounts || [];
        const nextChats = stationRes.chats || [];
        const nextSelectedAccountId =
          nextAccounts.length > 0
            ? nextAccounts.some((a) => a.id === prev.selectedAccountId)
              ? prev.selectedAccountId
              : nextAccounts[0].id
            : prev.selectedAccountId;

        let nextActiveChatId = prev.activeChatId;
        if (options?.preferredChatId && nextChats.some((c) => c.id === options.preferredChatId)) {
          nextActiveChatId = options.preferredChatId;
        } else if (nextActiveChatId && !nextChats.some((c) => c.id === nextActiveChatId)) {
          nextActiveChatId = nextChats[0]?.id || null;
        } else if (
          !nextActiveChatId &&
          !options?.skipDefaultChatSelection &&
          nextChats.length > 0
        ) {
          nextActiveChatId = nextChats[0].id;
        }

        return {
          ...prev,
          station: stationRes,
          kpi: kpiRes ?? prev.kpi,
          selectedAccountId: nextSelectedAccountId,
          activeChatId: nextActiveChatId,
          loadingStation: false,
          error: null,
          lastLoadedAt: Date.now(),
          lastErrorAt: 0,
          hasLoadedOnce: true,
        };
      });

      return stationRes;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "تعذر الاتصال بخدمة واتساب حالياً";
      const isAuthFailure = err instanceof ApiError && (err.status === 401 || err.status === 403);
      setState((prev) => ({
        ...prev,
        loadingStation: false,
        error: options?.silent && prev.hasLoadedOnce ? prev.error : message,
        lastErrorAt: isAuthFailure ? Date.now() + 60_000 : Date.now(),
      }));
      throw err;
    } finally {
      inFlightStationPromise = null;
    }
  })();

  return inFlightStationPromise;
}

export async function loadWhatsAppChatThread(
  chatId: string,
  options?: { force?: boolean; includeNotes?: boolean; silent?: boolean; requestFn?: typeof apiRequest }
): Promise<{ messages: WhatsAppMessageRecord[]; notes: WhatsAppInternalNote[] } | null> {
  const req = options?.requestFn ?? apiRequest;
  if (!chatId || isBrowserOffline()) return null;

  const existing = inFlightChatMap.get(chatId);
  if (existing && !options?.force) {
    return existing;
  }

  if (!options?.silent) {
    setState((prev) => ({ ...prev, loadingChatId: chatId }));
  }

  const task = (async () => {
    try {
      const msgPromise = req<{
        messages?: WhatsAppMessageRecord[];
      }>(`/whatsapp/chats/${encodeURIComponent(chatId)}/messages`, {
        skipOfflineCache: true,
      });
      const notesPromise = options?.includeNotes
        ? req<{ notes?: WhatsAppInternalNote[] }>(
            `/whatsapp/ops/notes/${encodeURIComponent(chatId)}`,
            { skipOfflineCache: true }
          )
        : Promise.resolve<{ notes?: WhatsAppInternalNote[] } | null>(null);

      const [msgRes, noteRes] = await Promise.all([msgPromise, notesPromise]);
      const msgs = msgRes.messages || [];
      const notes = noteRes ? noteRes.notes || [] : undefined;
      rememberChatCache(chatId, msgs, notes);
      return {
        messages: msgs,
        notes: notes ?? state.notesByChatId[chatId] ?? [],
      };
    } finally {
      inFlightChatMap.delete(chatId);
      setState((prev) =>
        prev.loadingChatId === chatId ? { ...prev, loadingChatId: null } : prev
      );
    }
  })();

  inFlightChatMap.set(chatId, task);
  return task;
}

export async function sendSharedWhatsAppMessage(params: {
  chatId: string;
  phone?: string;
  accountId?: string;
  text?: string;
  vaultDocumentId?: string;
  attachment?: {
    fileName: string;
    mimeType: string;
    contentBase64: string;
  };
  idempotencyKey?: string;
  includeNotes?: boolean;
  requestFn?: typeof apiRequest;
}): Promise<void> {
  const req = params.requestFn ?? apiRequest;
  if (isBrowserOffline()) {
    throw new Error("لا يمكن إرسال رسائل واتساب أثناء انقطاع الشبكة.");
  }

  const connectedAccounts = (state.station.accounts || []).filter(
    (a) => a.status === "CONNECTED"
  );
  if (connectedAccounts.length === 0) {
    throw new Error(
      "لا توجد جلسة واتساب متصلة حالياً — يرجى ربط جهاز واتساب من قسم المقابلات ← مركز عمليات واتساب أولاً."
    );
  }

  const resolvedAccountId =
    params.accountId && connectedAccounts.some((a) => a.id === params.accountId)
      ? params.accountId
      : connectedAccounts.some((a) => a.id === state.selectedAccountId)
        ? state.selectedAccountId
        : connectedAccounts[0].id;

  await req("/whatsapp/send", {
    method: "POST",
    skipOfflineQueue: true,
    body: {
      accountId: resolvedAccountId,
      chatId: params.chatId,
      ...(params.phone ? { phone: params.phone } : {}),
      ...(params.text !== undefined ? { text: params.text } : {}),
      ...(params.vaultDocumentId ? { vaultDocumentId: params.vaultDocumentId } : {}),
      ...(params.attachment ? { attachment: params.attachment } : {}),
      ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    },
  });

  await Promise.all([
    loadWhatsAppChatThread(params.chatId, {
      force: true,
      includeNotes: params.includeNotes,
      silent: true,
      requestFn: params.requestFn,
    }),
    loadWhatsAppStation({
      force: true,
      includeKpi: params.includeNotes,
      silent: true,
      requestFn: params.requestFn,
    }).catch(() => state.station),
  ]);
}
