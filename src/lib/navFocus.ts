import type { SectionKey } from "../i18n.tsx";
import type { ModuleVisibilityMap } from "../shared/types.ts";

export function canAccessSection(
  visibility: ModuleVisibilityMap | null | undefined,
  section: SectionKey
): boolean {
  if (!visibility) return section === "dashboard";
  if (section === "notifications") return true;
  if (section === "recycleBin") return visibility.recycleBin ?? true;
  if (section === "support") return visibility.support ?? true;
  return Boolean(visibility[section as keyof ModuleVisibilityMap]);
}

export function getDefaultAllowedSection(
  visibility: ModuleVisibilityMap | null | undefined
): SectionKey {
  if (!visibility) return "dashboard";
  if (visibility.dashboard) return "dashboard";
  const ordered: SectionKey[] = [
    "candidates",
    "procedures",
    "requests",
    "customers",
    "matching",
    "interviews",
    "finance",
    "reports",
    "office",
    "settings",
    "support",
    "notifications",
  ];
  return ordered.find((sec) => canAccessSection(visibility, sec)) || "dashboard";
}

export type QuantityMetricKey = "orq" | "erq" | "aaq" | "ipq" | "dhq" | "ruq";

export interface NavigationFilter {
  highlight?: string;
  q?: string;
  role?: string;
  roleAliases?: string[];
  metric?: QuantityMetricKey;
  status?: string;
  stage?: string;
  tab?: string;
  chatId?: string;
  phone?: string;
  clientId?: string;
  entityType?: "client" | "candidate";
  entityCode?: string;
  contactName?: string;
  requestId?: string;
  lineItemId?: string;
  action?: "create" | "upload";
  labelAr?: string;
  labelEn?: string;
}

export function hasActiveNavFilter(filter?: NavigationFilter | null): boolean {
  if (!filter) return false;
  return Boolean(
    filter.highlight ||
      filter.q ||
      filter.role ||
      filter.metric ||
      filter.status ||
      filter.stage ||
      filter.tab ||
      filter.chatId ||
      filter.phone ||
      filter.clientId ||
      filter.requestId
  );
}

export function normalizeWhatsAppPhone(raw: string | null | undefined): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("05") && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith("5") && digits.length === 9) return `966${digits}`;
  return digits;
}

export interface PendingWhatsAppCompose {
  phone?: string;
  recipientName?: string;
  entityType?: "client" | "candidate" | "request" | "invoice" | "quote" | "procedure" | "interview";
  entityId?: string;
  entityCode?: string;
  messageText?: string;
  attachmentPdfName?: string;
  attachmentPdfBase64?: string;
  attachment?: {
    fileName: string;
    mimeType: string;
    contentBase64: string;
  };
  invoiceId?: string;
  quoteId?: string;
  originatingModule?: string;
}

const PENDING_WA_KEY = "wasit_pending_wa_compose";

export function setPendingWhatsAppCompose(payload: PendingWhatsAppCompose): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(PENDING_WA_KEY, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent("wasit:whatsapp-compose", { detail: payload }));
  } catch {
    // ignore storage errors
  }
}

export function getPendingWhatsAppCompose(): PendingWhatsAppCompose | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PENDING_WA_KEY);
    return raw ? (JSON.parse(raw) as PendingWhatsAppCompose) : null;
  } catch {
    return null;
  }
}

export function clearPendingWhatsAppCompose(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(PENDING_WA_KEY);
  } catch {
    // ignore
  }
}

export interface OpenWhatsAppChatParams {
  phone?: string | null;
  name?: string | null;
  entityType?: "client" | "candidate";
  entityId?: string | null;
  entityCode?: string | null;
  prefillText?: string;
  invoiceId?: string;
  quoteId?: string;
  attachmentPdfName?: string;
  attachmentPdfBase64?: string;
  onToast?: (tone: "success" | "error" | "info", msg: string) => void;
}

export function openWhatsAppStationChat(params: OpenWhatsAppChatParams): boolean {
  const normalized = normalizeWhatsAppPhone(params.phone);
  if (!normalized) {
    setPendingWhatsAppCompose({
      recipientName: params.name || undefined,
      entityType: params.entityType || "client",
      entityId: params.entityId || undefined,
      entityCode: params.entityCode || undefined,
      messageText: params.prefillText || "",
      invoiceId: params.invoiceId,
      quoteId: params.quoteId,
      attachmentPdfName: params.attachmentPdfName,
      attachmentPdfBase64: params.attachmentPdfBase64,
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("wasit:open-whatsapp-chat", {
          detail: {
            phone: "",
            name: params.name || undefined,
            entityType: params.entityType || "client",
            entityId: params.entityId || undefined,
            entityCode: params.entityCode || undefined,
            prefillText: params.prefillText || undefined,
            missingPhoneCompose: true,
          },
        })
      );
    }
    return true;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("wasit:open-whatsapp-chat", {
        detail: {
          phone: normalized,
          name: params.name || undefined,
          entityType: params.entityType || "client",
          entityId: params.entityId || undefined,
          entityCode: params.entityCode || undefined,
          prefillText: params.prefillText || undefined,
        },
      })
    );
  }
  return true;
}

export function navigateToWhatsAppChat(
  onNavigate: ((section: SectionKey, filter?: NavigationFilter) => void) | undefined,
  phone: string | null | undefined,
  options?: {
    clientId?: string | null;
    clientName?: string | null;
    entityType?: "client" | "candidate";
    entityId?: string | null;
    entityCode?: string | null;
    prefillMessage?: string;
    invoiceId?: string;
    quoteId?: string;
    attachmentPdfName?: string;
    attachmentPdfBase64?: string;
    onToast?: (tone: "success" | "error" | "info", msg: string) => void;
  }
): void {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) {
    setPendingWhatsAppCompose({
      recipientName: options?.clientName || undefined,
      entityType: options?.entityType || "client",
      entityId: (options?.entityId || options?.clientId) || undefined,
      entityCode: options?.entityCode || undefined,
      messageText: options?.prefillMessage || "",
      invoiceId: options?.invoiceId,
      quoteId: options?.quoteId,
      attachmentPdfName: options?.attachmentPdfName,
      attachmentPdfBase64: options?.attachmentPdfBase64,
    });
    if (!onNavigate) {
      openWhatsAppStationChat({
        phone: "",
        name: options?.clientName,
        entityType: options?.entityType || "client",
        entityId: options?.entityId || options?.clientId,
        entityCode: options?.entityCode,
        prefillText: options?.prefillMessage,
        invoiceId: options?.invoiceId,
        quoteId: options?.quoteId,
        attachmentPdfName: options?.attachmentPdfName,
        attachmentPdfBase64: options?.attachmentPdfBase64,
        onToast: options?.onToast,
      });
      return;
    }
    onNavigate("interviews", {
      tab: "whatsapp",
      ...(options?.entityId || options?.clientId
        ? { clientId: (options.entityId || options.clientId) as string }
        : {}),
      entityType: options?.entityType || "client",
      ...(options?.entityCode ? { entityCode: options.entityCode } : {}),
      ...(options?.clientName ? { contactName: options.clientName } : {}),
      ...(options?.prefillMessage ? { q: options.prefillMessage } : {}),
      labelAr: "محطة واتساب — إرسال مستند / محادثة جديدة",
      labelEn: "WhatsApp Station — Compose / Send Document",
    });
    return;
  }
  if (!onNavigate) {
    openWhatsAppStationChat({
      phone: normalized,
      name: options?.clientName,
      entityType: options?.entityType || "client",
      entityId: options?.entityId || options?.clientId,
      entityCode: options?.entityCode,
      prefillText: options?.prefillMessage,
      invoiceId: options?.invoiceId,
      quoteId: options?.quoteId,
      attachmentPdfName: options?.attachmentPdfName,
      attachmentPdfBase64: options?.attachmentPdfBase64,
      onToast: options?.onToast,
    });
    return;
  }
  const entType = options?.entityType || "client";
  onNavigate("interviews", {
    tab: "whatsapp",
    phone: normalized,
    ...(options?.entityId || options?.clientId
      ? { clientId: (options.entityId || options.clientId) as string }
      : {}),
    entityType: entType,
    ...(options?.entityCode ? { entityCode: options.entityCode } : {}),
    ...(options?.clientName ? { contactName: options.clientName } : {}),
    ...(options?.prefillMessage ? { q: options.prefillMessage } : {}),
    labelAr: options?.clientName ? `محادثة واتساب: ${options.clientName}` : "محطة واتساب الفورية",
    labelEn: options?.clientName ? `WhatsApp Chat: ${options.clientName}` : "Live WhatsApp Station",
  });
}

export function syncUrlWithNavigation(section: SectionKey, filter?: NavigationFilter | null): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    params.delete("section");
    params.delete("highlight");
    params.delete("focusId");
    params.delete("q");
    params.delete("role");
    params.delete("metric");
    params.delete("status");
    params.delete("stage");
    params.delete("tab");
    params.delete("chatId");
    params.delete("phone");
    params.delete("clientId");
    params.delete("entityType");
    params.delete("entityCode");
    params.delete("contactName");

    if (section !== "dashboard") {
      params.set("section", section);
    }
    if (filter?.highlight) {
      params.set("focusId", filter.highlight);
    }
    if (filter?.q) params.set("q", filter.q);
    if (filter?.role) params.set("role", filter.role);
    if (filter?.metric) params.set("metric", filter.metric);
    if (filter?.status) params.set("status", filter.status);
    if (filter?.stage) params.set("stage", filter.stage);
    if (filter?.tab) params.set("tab", filter.tab);
    if (filter?.chatId) params.set("chatId", filter.chatId);
    if (filter?.phone) params.set("phone", filter.phone);
    if (filter?.clientId) params.set("clientId", filter.clientId);
    if (filter?.entityType) params.set("entityType", filter.entityType);
    if (filter?.entityCode) params.set("entityCode", filter.entityCode);
    if (filter?.contactName) params.set("contactName", filter.contactName);

    const qs = params.toString();
    const nextUrl = `${url.pathname}${qs ? `?${qs}` : ""}`;
    window.history.replaceState({}, "", nextUrl);
  } catch {
    // Ignore history restriction in sandboxed iframes
  }
}

export function normalizeRoleText(val: string | null | undefined): string {
  return (val || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[_\-/]+/g, " ")
    .replace(/\s+/g, " ");
}

const CANONICAL_ROLE_GROUPS: RegExp[][] = [
  [/^عامله منزليه$/, /^خادمه منزليه$/, /^housemaid$/i, /^domestic worker$/i, /^maid$/i],
  [/^عامل منزلي$/, /^male domestic worker$/i, /^domestic male worker$/i],
  [/^ربه منزل$/, /^مدبره منزل$/, /^housekeeper$/i, /^homemaker$/i],
  [/^سائق خاص$/, /^سواق خاص$/, /^private driver$/i, /^driver$/i],
  [/^طاهيه منزليه$/, /^طباخه منزليه$/, /^طباخ منزلي$/, /^طباخ$/, /^طاهي$/, /^home cook$/i, /^cook$/i, /^chef$/i],
  [/^ممرضه رعايه منزليه$/, /^ممرضه منزليه$/, /^ممرض منزلي$/, /^home nurse$/i, /^home care nurse$/i, /^nurse$/i],
  [/^مربيه اطفال$/, /^حاضنه اطفال$/, /^nanny$/i, /^babysitter$/i],
  [/^عامل نظافه$/, /^عامله نظافه$/, /^cleaner$/i],
  [/^مقدم طعام$/, /^مقدمه طعام$/, /^waiter$/i, /^waitress$/i, /^server$/i],
  [/^اخصائيه تجميل$/, /^beauty specialist$/i, /^beautician$/i],
  [/^اخصائيه عنايه بالاظافر$/, /^nail care specialist$/i],
  [/^اخصائيه مساج$/, /^massage specialist$/i, /^massage$/i],
  [/^عامل تعبئه وتغليف$/, /^pack(?:ing|aging) worker$/i],
  [/^ميكانيكي سيارات$/, /^auto mechanic$/i],
];

function getCanonicalGroupIndex(normVal: string): number {
  return CANONICAL_ROLE_GROUPS.findIndex((group) => group.some((re) => re.test(normVal)));
}

export function matchesRoleFilter(
  profession: string | null | undefined,
  roleFilter?: string,
  roleAliases?: string[]
): boolean {
  if (!roleFilter && (!roleAliases || roleAliases.length === 0)) return true;
  const a = normalizeRoleText(profession);
  if (!a) return false;
  const aGroup = getCanonicalGroupIndex(a);

  const targets = [
    ...(roleFilter ? [roleFilter] : []),
    ...(roleAliases || []),
  ]
    .map((t) => normalizeRoleText(t))
    .filter(Boolean);

  for (const b of targets) {
    if (a === b) return true;
    const bGroup = getCanonicalGroupIndex(b);
    if (aGroup !== -1 && bGroup !== -1) {
      if (aGroup === bGroup) return true;
      continue;
    }
    if (a.includes(b) || b.includes(a)) return true;
  }
  return false;
}

export function matchesHighlight(
  candidates: Array<string | null | undefined>,
  highlight?: string
): boolean {
  if (!highlight) return false;
  const target = highlight.trim().toLowerCase();
  if (!target) return false;
  return candidates.some((v) => (v || "").trim().toLowerCase() === target);
}

let activeLandingCleanup: (() => void) | null = null;

/**
 * Universal async-safe landing utility:
 * Waits up to 2.5s via MutationObserver + lightweight polling until the target entity
 * (`[data-wasit-entity-id]` / `[data-wasit-entity-code]`) or fallback `[data-wasit-results-container]`
 * appears in the DOM, smoothly scrolls it into center view, and applies `.wasit-target-highlight` for 2.8s.
 */
export function focusAndHighlightTarget(targetIdOrCode?: string | null): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => {};
  const raw = String(targetIdOrCode || "").trim();
  if (!raw) return () => {};
  const norm = raw.toLowerCase();

  if (activeLandingCleanup) {
    activeLandingCleanup();
    activeLandingCleanup = null;
  }

  let disposed = false;
  let observer: MutationObserver | null = null;
  let retryTimer: number | null = null;
  let maxTimer: number | null = null;
  let highlightTimer: number | null = null;
  let highlightedEl: HTMLElement | null = null;

  const isVisible = (el: HTMLElement) => el.offsetParent !== null || el.getClientRects().length > 0;

  const findEntityElement = (): HTMLElement | null => {
    const candidates = document.querySelectorAll<HTMLElement>(
      "[data-wasit-entity-id], [data-wasit-entity-code]"
    );
    for (const el of candidates) {
      const idAttr = (el.getAttribute("data-wasit-entity-id") || "").trim().toLowerCase();
      const codeAttr = (el.getAttribute("data-wasit-entity-code") || "").trim().toLowerCase();
      if ((idAttr === norm || codeAttr === norm) && isVisible(el)) {
        return el;
      }
    }
    return null;
  };

  const applyHighlight = (el: HTMLElement) => {
    if (disposed) return;
    highlightedEl = el;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("wasit-target-highlight");
    void el.offsetWidth;
    el.classList.add("wasit-target-highlight");
    highlightTimer = window.setTimeout(() => {
      el.classList.remove("wasit-target-highlight");
    }, 2800);
  };

  const stopWatching = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (retryTimer !== null) {
      window.clearInterval(retryTimer);
      retryTimer = null;
    }
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
  };

  const tryMatch = (allowFallback = false): boolean => {
    if (disposed) return true;
    const entityEl = findEntityElement();
    if (entityEl) {
      stopWatching();
      applyHighlight(entityEl);
      return true;
    }
    if (allowFallback) {
      const container = document.querySelector<HTMLElement>("[data-wasit-results-container='true']");
      if (container && isVisible(container)) {
        stopWatching();
        applyHighlight(container);
        return true;
      }
    }
    return false;
  };

  if (!tryMatch(false)) {
    observer = new MutationObserver(() => {
      void tryMatch(false);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    retryTimer = window.setInterval(() => {
      void tryMatch(false);
    }, 150);
    maxTimer = window.setTimeout(() => {
      void tryMatch(true);
      stopWatching();
    }, 2500);
  }

  const cleanup = () => {
    disposed = true;
    stopWatching();
    if (highlightTimer !== null) {
      window.clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    if (highlightedEl) {
      highlightedEl.classList.remove("wasit-target-highlight");
      highlightedEl = null;
    }
  };

  activeLandingCleanup = cleanup;
  return cleanup;
}

export interface PendingOfficialReportDraft {
  handoffId: string;
  title: string;
  subject?: string;
  bodyText: string;
  tables?: Array<{
    title: string;
    headers: string[];
    rows: string[][];
  }>;
  linkedEntityCode?: string | null;
  createdAt: string;
}

let inMemoryReportDraft: PendingOfficialReportDraft | null = null;
const consumedReportHandoffIds = new Set<string>();

export function setPendingOfficialReportDraft(
  draft: Omit<PendingOfficialReportDraft, "handoffId" | "createdAt">
): PendingOfficialReportDraft {
  const full: PendingOfficialReportDraft = {
    ...draft,
    handoffId: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  inMemoryReportDraft = full;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("wasit:official-report-draft", { detail: full }));
  }
  return full;
}

export function peekPendingOfficialReportDraft(): PendingOfficialReportDraft | null {
  if (!inMemoryReportDraft || consumedReportHandoffIds.has(inMemoryReportDraft.handoffId)) {
    return null;
  }
  return inMemoryReportDraft;
}

export function consumePendingOfficialReportDraft(): PendingOfficialReportDraft | null {
  const draft = peekPendingOfficialReportDraft();
  if (!draft) return null;
  consumedReportHandoffIds.add(draft.handoffId);
  inMemoryReportDraft = null;
  return draft;
}
