import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Filter,
  GitCompareArrows,
  Globe2,
  Loader2,
  MessageCircle,
  Printer,
  Radar,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { SmartCombobox } from "../components/ui/SmartCombobox.tsx";
import type {
  CancellationReasonCategory,
  InAppNotification,
  MatchSuggestion,
  OfferFeedbackType,
  OfficeProfile,
  PublicUser,
  RecruitmentRequest,
} from "../shared/types.ts";
import { apiRequest, generateIdempotencyKey } from "../lib/api.ts";
import { syncBus } from "../lib/syncBus.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { useTargetLandingHighlight } from "../hooks/useTargetLandingHighlight.ts";
import { scrollAndFocusTarget } from "../lib/navigationFocus.ts";
import { useI18n, type SectionKey } from "../i18n.tsx";
import { navigateToWhatsAppChat, type NavigationFilter } from "../lib/navFocus.ts";
import { BTN_SECONDARY, BTN_TEAL, EmptyState, PageHeader } from "../components/ui.tsx";
import { PrintPreviewModal } from "../components/PrintPreviewModal.tsx";
import { buildCandidateComparisonPrintHtml } from "../lib/printDocument.ts";
import {
  hasScheduledInterview,
  hasVerbalAcceptance,
  matchesOfferFilter,
  matchesReservationFilter,
  parseNaturalMatchingQuery,
  type EnrichedOffer,
  type EnrichedReservation,
  type MatchingRbacInfo,
  type MatchingSmartChip,
  type MatchingSmartPresetKey,
  type RadarItem,
  type RequestMatchContext,
} from "../lib/matchingSmartFilter.ts";
import { SmartAlertsStrip } from "../components/matching/SmartAlertsStrip.tsx";
import { OfferCard } from "../components/matching/OfferCard.tsx";
import { ReservationCard } from "../components/matching/ReservationCard.tsx";
import {
  ApproveCancellationModal,
  CandidateComparisonModal,
  CancellationRequestModal,
  CustomerFeedbackModal,
  SingleOfferWhatsAppModal,
} from "../components/matching/MatchingModals.tsx";

interface EnrichedRequest extends RecruitmentRequest {
  customerName: string;
}

type MatchingTab = "match" | "offers" | "reservations";

export function MatchingView({
  currentUser,
  office,
  navFilter,
  onNavigate,
  onUnreadChanged,
  onSubViewChange,
  onToast,
}: {
  currentUser: PublicUser;
  office?: OfficeProfile | null;
  navFilter?: NavigationFilter | null;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  onUnreadChanged?: (count: number) => void;
  onSubViewChange?: (label: string | null) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const [tab, setTab] = useState<MatchingTab>("match");
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<EnrichedRequest[]>([]);
  const [offers, setOffers] = useState<EnrichedOffer[]>([]);
  const [reservations, setReservations] = useState<EnrichedReservation[]>([]);
  const [radarItems, setRadarItems] = useState<RadarItem[]>([]);
  const [smartAlerts, setSmartAlerts] = useState<InAppNotification[]>([]);
  const [offerValidityDays, setOfferValidityDays] = useState<number>(5);
  const [rbac, setRbac] = useState<MatchingRbacInfo>({
    countryScope:
      currentUser.countryScopedAccess && currentUser.delegateCountry
        ? currentUser.delegateCountry
        : null,
    hideClientPhones: Boolean(currentUser.fieldMasking?.hideClientPhones),
    hideFinancialAmounts: Boolean(currentUser.fieldMasking?.hideFinancialAmounts),
    canManageRequests:
      currentUser.isOfficeOwner || currentUser.permissions.includes("requests:manage"),
    canLogFeedback:
      currentUser.isOfficeOwner ||
      currentUser.permissions.includes("customers:manage") ||
      currentUser.permissions.includes("requests:manage"),
  });

  // Tab 1: Smart Matching Engine state
  const [selectedReqId, setSelectedReqId] = useState("");
  const [selectedLineId, setSelectedLineId] = useState("");
  const [suggestions, setSuggestions] = useState<MatchSuggestion[]>([]);
  const [requestContext, setRequestContext] = useState<RequestMatchContext | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [highQualityOnly, setHighQualityOnly] = useState(true);
  const [showPhysicalFilters, setShowPhysicalFilters] = useState(false);
  const [physFilter, setPhysFilter] = useState({
    minHeightCm: "",
    maxHeightCm: "",
    minWeightKg: "",
    maxWeightKg: "",
  });
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [singleWaState, setSingleWaState] = useState<{
    suggestion: MatchSuggestion;
    offerCode?: string;
  } | null>(null);
  const [printPreview, setPrintPreview] = useState<{
    title: string;
    html: string;
    fileName: string;
  } | null>(null);

  // Tab 2 & 3: Unified Search, Smart Presets & Highlight state
  const [searchQuery, setSearchQuery] = useState("");
  const [matchSearch, setMatchSearch] = useState("");
  const [radarFilter, setRadarFilter] = useState<"ALL" | "100" | "85" | "URGENT">("ALL");
  const [smartQueryInput, setSmartQueryInput] = useState("");
  const [activePreset, setActivePreset] = useState<MatchingSmartPresetKey>("ALL");
  const [smartChips, setSmartChips] = useState<MatchingSmartChip[]>([]);
  const [highlightCode, setHighlightCode] = useState<string | null>(null);
  const { containerRef: matchResultsRef, glowActive: matchGlowActive } = useTargetLandingHighlight(navFilter);
  const suggestionsRef = useRef<HTMLDivElement | null>(null);

  // Modals & Action loading states
  const [feedbackOffer, setFeedbackOffer] = useState<EnrichedOffer | null>(null);
  const [cancelReqRv, setCancelReqRv] = useState<EnrichedReservation | null>(null);
  const [approveCancelRv, setApproveCancelRv] = useState<EnrichedReservation | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [savingModal, setSavingModal] = useState(false);

  const selectedReqRef = useRef(selectedReqId);
  selectedReqRef.current = selectedReqId;

  useEffect(() => {
    if (!onSubViewChange) return;
    if (tab === "match") onSubViewChange(t("محرك المطابقة الذكي", "Smart Matching Engine"));
    else if (tab === "offers") onSubViewChange(t("العروض وإفادات العملاء", "Offers & Customer Feedback"));
    else onSubViewChange(t("الحجوزات النشطة والملغاة", "Active & Released Reservations"));
  }, [tab, lang, onSubViewChange, t]);

  const loadAll = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [reqRes, offRes] = await Promise.all([
        apiRequest<{ requests: EnrichedRequest[] }>("/requests"),
        apiRequest<{
          offers: EnrichedOffer[];
          reservations: EnrichedReservation[];
          radarItems?: RadarItem[];
          smartAlerts?: InAppNotification[];
          offerValidityDays?: number;
          rbac?: MatchingRbacInfo;
        }>("/offers"),
      ]);
      const openReqs = (reqRes.requests || []).filter(
        (r) => r.status !== "CANCELLED" && r.lineItems.some((li) => li.quantities.ruq > 0)
      );
      setRequests(openReqs);
      setOffers(offRes.offers || []);
      setReservations(offRes.reservations || []);
      setRadarItems(offRes.radarItems || []);
      setSmartAlerts(offRes.smartAlerts || []);
      if (offRes.offerValidityDays) setOfferValidityDays(offRes.offerValidityDays);
      if (offRes.rbac) setRbac(offRes.rbac);

      if (openReqs.length > 0 && !selectedReqRef.current) {
        const firstReq = openReqs[0];
        const firstLine = firstReq.lineItems.find((li) => li.quantities.ruq > 0);
        setSelectedReqId(firstReq.id);
        setSelectedLineId(firstLine?.id || "");
      }
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useAutoSync(() => void loadAll(true), ["matching", "requests", "candidates", "customers"]);

  // Apply deep-link navFilter from top bell / Notifications / Requests
  useEffect(() => {
    if (!navFilter) return;
    if (navFilter.tab === "offers" || navFilter.tab === "reservations" || navFilter.tab === "match") {
      setTab(navFilter.tab);
    } else if (navFilter.highlight) {
      const h = navFilter.highlight.toUpperCase();
      if (h.startsWith("OFF-")) setTab("offers");
      else if (h.startsWith("RSV-")) setTab("reservations");
      else if (h.startsWith("REQ-")) setTab("match");
    }

    if (navFilter.highlight) {
      setHighlightCode(navFilter.highlight);
      if (navFilter.highlight.toUpperCase().startsWith("REQ-")) {
        const found = requests.find(
          (r) => r.code.toLowerCase() === navFilter.highlight!.toLowerCase()
        );
        if (found) {
          setSelectedReqId(found.id);
          const openLine = found.lineItems.find((li) => li.quantities.ruq > 0) || found.lineItems[0];
          if (openLine) setSelectedLineId(openLine.id);
        }
      }
    }
    if (navFilter.requestId) {
      setSelectedReqId(navFilter.requestId);
      if (navFilter.lineItemId) {
        setSelectedLineId(navFilter.lineItemId);
      }
      if (!navFilter.tab) setTab("match");
    }
    if (navFilter.q) {
      setSearchQuery(navFilter.q);
    }
  }, [navFilter, requests]);

  const currentReq = useMemo(
    () => requests.find((r) => r.id === selectedReqId) || null,
    [requests, selectedReqId]
  );
  const currentLine = useMemo(
    () => currentReq?.lineItems.find((li) => li.id === selectedLineId) || null,
    [currentReq, selectedLineId]
  );

  // Sync physical filters when selected line item changes
  useEffect(() => {
    if (!currentLine) return;
    setPhysFilter({
      minHeightCm: currentLine.minHeightCm != null ? String(currentLine.minHeightCm) : "",
      maxHeightCm: currentLine.maxHeightCm != null ? String(currentLine.maxHeightCm) : "",
      minWeightKg: currentLine.minWeightKg != null ? String(currentLine.minWeightKg) : "",
      maxWeightKg: currentLine.maxWeightKg != null ? String(currentLine.maxWeightKg) : "",
    });
    setSelectedCompareIds([]);
  }, [currentLine?.id]);

  // Fetch matching suggestions
  useEffect(() => {
    if (!selectedReqId || !selectedLineId) {
      setSuggestions([]);
      setRequestContext(null);
      return;
    }
    let cancelled = false;
    setLoadingSuggestions(true);
    const qs = new URLSearchParams();
    if (physFilter.minHeightCm.trim()) qs.set("minHeightCm", physFilter.minHeightCm.trim());
    if (physFilter.maxHeightCm.trim()) qs.set("maxHeightCm", physFilter.maxHeightCm.trim());
    if (physFilter.minWeightKg.trim()) qs.set("minWeightKg", physFilter.minWeightKg.trim());
    if (physFilter.maxWeightKg.trim()) qs.set("maxWeightKg", physFilter.maxWeightKg.trim());
    const querySuffix = qs.toString() ? `?${qs.toString()}` : "";

    apiRequest<{
      suggestions: MatchSuggestion[];
      requestContext?: RequestMatchContext;
    }>(`/matching/suggestions/${selectedReqId}/${selectedLineId}${querySuffix}`)
      .then((res) => {
        if (!cancelled) {
          setSuggestions(res.suggestions || []);
          setRequestContext(res.requestContext || null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) onToast("error", (err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoadingSuggestions(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedReqId,
    selectedLineId,
    physFilter.minHeightCm,
    physFilter.maxHeightCm,
    physFilter.minWeightKg,
    physFilter.maxWeightKg,
    onToast,
  ]);

  const highMatchSuggestions = useMemo(
    () => suggestions.filter((s) => s.matchScore >= 80),
    [suggestions]
  );

  const visibleSuggestions = useMemo(() => {
    const base = highQualityOnly ? highMatchSuggestions : suggestions;
    const q = matchSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((s) =>
      [
        s.candidate.fullName,
        s.candidate.code,
        s.candidate.profession,
        s.candidate.nationality,
        s.candidate.religion,
        ...(s.candidate.skills || []),
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [highQualityOnly, highMatchSuggestions, suggestions, matchSearch]);

  const selectedCompareSuggestions = useMemo(
    () => suggestions.filter((s) => selectedCompareIds.includes(s.candidate.id)),
    [suggestions, selectedCompareIds]
  );

  const toggleCompareCandidate = (candidateId: string) => {
    setSelectedCompareIds((prev) => {
      if (prev.includes(candidateId)) return prev.filter((id) => id !== candidateId);
      if (prev.length >= 3) {
        onToast(
          "info",
          t("يمكنك مقارنة 3 مرشحين كحد أقصى في البطاقة الواحدة", "You can compare up to 3 candidates at a time")
        );
        return prev;
      }
      return [...prev, candidateId];
    });
  };

  // Actions
  const sendOffer = async (suggestion: MatchSuggestion, openWhatsAppAfter = true) => {
    if (!selectedReqId || !selectedLineId) return;
    try {
      setBusyId(suggestion.candidate.id);
      const res = await apiRequest<{ offer: { code: string } }>("/offers", {
        method: "POST",
        body: {
          requestId: selectedReqId,
          lineItemId: selectedLineId,
          candidateId: suggestion.candidate.id,
        },
        offlineLabel: { ar: "إرسال عرض مرشح", en: "Send candidate offer" },
      });
      onToast(
        "success",
        t(
          `تم تسجيل عرض المرشح بنجاح (${res.offer.code})`,
          `Candidate offer registered successfully (${res.offer.code})`
        )
      );
      await loadAll();
      syncBus.emit({ scope: "all", endpoint: "/offers/sync", method: "POST" });
      if (openWhatsAppAfter) {
        setSingleWaState({ suggestion, offerCode: res.offer.code });
      }
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleFeedbackSubmit = async (payload: {
    offerId: string;
    feedbackType: OfferFeedbackType;
    notes: string;
    interviewScheduledAt?: string | null;
    whatsappPhone?: string | null;
    enableSoftHold?: boolean;
  }) => {
    try {
      setSavingModal(true);
      await apiRequest(`/offers/${payload.offerId}/feedback`, {
        method: "POST",
        body: {
          feedbackType: payload.feedbackType,
          notes: payload.notes,
          interviewScheduledAt: payload.interviewScheduledAt,
          whatsappPhone: payload.whatsappPhone,
          enableSoftHold: payload.enableSoftHold,
        },
        offlineLabel: { ar: "تسجيل إفادة عميل", en: "Log customer feedback" },
      });
      onToast(
        "success",
        payload.feedbackType === "ACCEPTED"
          ? t(
              "تم تسجيل الموافقة الشفهية وإشعار مدير الطلبات لاعتماد الحجز الذري.",
              "Verbal approval logged and Request Manager notified for atomic booking."
            )
          : payload.interviewScheduledAt
            ? t(
                "تم جدولة مقابلة واتساب وتفعيل الحجز المبدئي المؤقت (24 ساعة).",
                "WhatsApp interview scheduled with 24-hour temporary soft hold."
              )
            : t("تم تسجيل إفادة العميل في سجل العرض بنجاح.", "Customer feedback logged successfully.")
      );
      setFeedbackOffer(null);
      await loadAll();
      syncBus.emit({ scope: "all", endpoint: "/offers/sync", method: "POST" });
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSavingModal(false);
    }
  };

  const acceptOfferAtomically = async (offer: EnrichedOffer) => {
    try {
      setBusyId(offer.id);
      const res = await apiRequest<{
        reservation: { code: string };
        procedure: { code: string };
        supersededCount?: number;
        autoSupersededCount?: number;
      }>(`/offers/${offer.id}/accept`, {
        method: "POST",
        body: {},
        idempotencyKey: generateIdempotencyKey(),
        offlineLabel: { ar: `اعتماد حجز ذري (${offer.code})`, en: `Atomic booking (${offer.code})` },
      });
      const superseded = res.supersededCount ?? res.autoSupersededCount ?? 0;
      onToast(
        "success",
        t(
          `تم الحجز الذري (${res.reservation.code}) وبدء الإجراء الخارجي (${res.procedure.code})${
            superseded > 0 ? ` — واستبدال ${superseded} عروض منافسة آلياً وإشعار فريقها` : ""
          }`,
          `Atomic reservation (${res.reservation.code}) & procedure (${res.procedure.code}) created${
            superseded > 0 ? ` — ${superseded} competing offer(s) auto-superseded` : ""
          }`
        )
      );
      setHighlightCode(res.reservation.code);
      setTab("reservations");
      await loadAll();
      syncBus.emit({ scope: "all", endpoint: "/offers/sync", method: "POST" });
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const releaseOffer = async (offer: EnrichedOffer) => {
    try {
      setReleasingId(offer.id);
      await apiRequest(`/offers/${offer.id}/release`, {
        method: "POST",
        body: {
          status: offer.isExpired ? "EXPIRED" : "REJECTED_BY_CUSTOMER",
          reason: offer.isExpired
            ? "إغلاق عرض بعد انتهاء مدة الصلاحية"
            : "تحرير عرض غير مؤكد من شاشة المطابقة",
        },
      });
      onToast("success", t(`تم تحرير العرض (${offer.code}) بنجاح.`, `Offer (${offer.code}) released.`));
      await loadAll();
      syncBus.emit({ scope: "all", endpoint: "/offers/sync", method: "POST" });
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setReleasingId(null);
    }
  };

  const handleCancelRequestSubmit = async (payload: {
    reservationId: string;
    reasonCategory: CancellationReasonCategory;
    reason: string;
  }) => {
    try {
      setSavingModal(true);
      await apiRequest(`/reservations/${payload.reservationId}/cancel-request`, {
        method: "POST",
        body: {
          reasonCategory: payload.reasonCategory,
          reason: payload.reason,
        },
      });
      onToast(
        "success",
        t(
          "تم رفع طلب إلغاء الحجز وإشعار مدير الطلبات للمراجعة والاعتماد.",
          "Cancellation request submitted and Request Managers notified."
        )
      );
      setCancelReqRv(null);
      await loadAll();
      syncBus.emit({ scope: "all", endpoint: "/offers/sync", method: "POST" });
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSavingModal(false);
    }
  };

  const handleApproveCancelConfirm = async (payload: {
    reservationId: string;
    reasonCategory: CancellationReasonCategory;
    reason: string;
    returnCandidateToAvailable: boolean;
    jumpToReplacement: boolean;
  }) => {
    try {
      setSavingModal(true);
      const res = await apiRequest<{
        requestId: string;
        lineItemId: string;
        requestCode: string;
      }>(`/reservations/${payload.reservationId}/approve-cancel`, {
        method: "POST",
        body: {
          reasonCategory: payload.reasonCategory,
          reason: payload.reason,
          returnCandidateToAvailable: payload.returnCandidateToAvailable,
        },
      });
      setApproveCancelRv(null);
      await loadAll();
      syncBus.emit({ scope: "all", endpoint: "/offers/sync", method: "POST" });
      if (payload.jumpToReplacement && res.requestId && res.lineItemId) {
        setSelectedReqId(res.requestId);
        setSelectedLineId(res.lineItemId);
        setTab("match");
        onToast(
          "success",
          t(
            `تم تحرير الكمية وتوثيق الإلغاء — تم نقلك مباشرة لترشيح بديل للطلب ${res.requestCode}`,
            `Slot released & logged — switched to Smart Matching for replacement on ${res.requestCode}`
          )
        );
      } else {
        onToast(
          "success",
          t(
            "تم اعتماد الإلغاء وتحرير الكمية في محرك الكميات بنجاح.",
            "Cancellation approved and quantity released in the Quantity Engine."
          )
        );
      }
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setSavingModal(false);
    }
  };

  const markAlertRead = async (alertId: string) => {
    try {
      await apiRequest(`/notifications/${alertId}/read`, { method: "POST", body: {} });
      setSmartAlerts((prev) => {
        const next = prev.map((a) => (a.id === alertId ? { ...a, isRead: true } : a));
        if (onUnreadChanged) {
          apiRequest<{ notifications: InAppNotification[] }>("/notifications")
            .then((r) => onUnreadChanged(r.notifications.filter((n) => !n.isRead).length))
            .catch(() => {});
        }
        return next;
      });
    } catch {
      // Ignore transient mark-read failure
    }
  };

  const handleSmartAlertAction = (alert: InAppNotification) => {
    if (!alert.isRead) void markAlertRead(alert.id);
    const target = alert.actionTarget;
    if (!target) return;

    if (target.section && target.section !== "matching" && onNavigate) {
      onNavigate(target.section as SectionKey, {
        highlight: target.highlight,
        labelAr: alert.titleAr,
        labelEn: alert.titleEn,
      });
      return;
    }

    if (target.tab === "match") {
      setTab("match");
      if (target.requestId) setSelectedReqId(target.requestId);
      if (target.lineItemId) setSelectedLineId(target.lineItemId);
    } else if (target.tab === "offers") {
      setTab("offers");
      setActivePreset("ALL");
      setSearchQuery("");
      setSmartChips([]);
      if (target.highlight) {
        setHighlightCode(target.highlight);
        scrollAndFocusTarget(target.highlight);
      }
    } else if (target.tab === "reservations") {
      setTab("reservations");
      setActivePreset("ALL");
      setSearchQuery("");
      setSmartChips([]);
      if (target.highlight) {
        setHighlightCode(target.highlight);
        scrollAndFocusTarget(target.highlight);
      }
    }
  };

  const applySmartQuery = (raw: string) => {
    const parsed = parseNaturalMatchingQuery(raw);
    if (parsed.preset) setActivePreset(parsed.preset);
    setSmartChips(parsed.chips);
    if (parsed.recommendedTab) setTab(parsed.recommendedTab);
    setSmartQueryInput("");
  };

  const removeSmartChip = (chipId: string) => {
    const target = smartChips.find((c) => c.id === chipId);
    setSmartChips((prev) => prev.filter((c) => c.id !== chipId));
    if (target?.kind === "preset") {
      setActivePreset("ALL");
    }
  };

  const handlePrintComparison = () => {
    if (selectedCompareSuggestions.length < 2 || !currentReq || !currentLine) return;
    const html = buildCandidateComparisonPrintHtml({
      requestCode: currentReq.code,
      customerName: requestContext?.customerName || currentReq.customerName,
      lineItemProfession: currentLine.profession,
      lineItemNationality: currentLine.nationality,
      candidates: selectedCompareSuggestions.map((s) => ({
        code: s.candidate.code,
        fullName: s.candidate.fullName,
        nationality: s.candidate.nationality,
        profession: s.candidate.profession,
        age: s.candidate.age,
        religion: s.candidate.religion,
        experienceYears: s.candidate.experienceYears,
        gccExperience: s.candidate.gccExperience,
        skills: s.candidate.skills,
        expectedSalarySar: s.candidate.expectedSalarySar,
        heightCm: s.candidate.heightCm,
        weightKg: s.candidate.weightKg,
        internalInterviewScore: s.candidate.internalInterviewScore,
        hasVideo: s.candidate.hasVideo,
        matchScore: s.matchScore,
        matchReasonsAr: s.matchReasonsAr,
        matchReasonsEn: s.matchReasonsEn,
      })),
      hideFinancialAmounts: rbac.hideFinancialAmounts,
      office,
      lang,
    });
    setPrintPreview({
      title: t(`بطاقة مقارنة مرشحين — ${currentReq.code}`, `Candidate Comparison — ${currentReq.code}`),
      html,
      fileName: `WASIT_Comparison_${currentReq.code}`,
    });
  };

  // Preset counts
  const presetCounts = useMemo(
    () => ({
      verbalReady: offers.filter(hasVerbalAcceptance).length,
      scheduledInterviews: offers.filter(hasScheduledInterview).length,
      pendingHandover: reservations.filter(
        (rv) => rv.status === "ACTIVE" && rv.procedureStage === "ARRIVED_PENDING_HANDOVER"
      ).length,
      pendingCancels: reservations.filter(
        (rv) => rv.cancellationRequest?.status === "PENDING_APPROVAL"
      ).length,
    }),
    [offers, reservations]
  );

  const filteredOffers = useMemo(() => {
    const base = offers.filter((o) =>
      matchesOfferFilter(o, {
        search: searchQuery,
        preset: activePreset,
        chips: smartChips,
      })
    );
    if (!highlightCode) return base;
    const hl = highlightCode.toLowerCase();
    const isolated = base.filter(
      (o) =>
        o.code.toLowerCase() === hl ||
        o.id.toLowerCase() === hl ||
        o.candidateCode.toLowerCase() === hl ||
        o.requestCode.toLowerCase() === hl
    );
    return isolated.length > 0 ? isolated : base;
  }, [offers, searchQuery, activePreset, smartChips, highlightCode]);

  const filteredReservations = useMemo(() => {
    const base = reservations.filter((rv) =>
      matchesReservationFilter(rv, {
        search: searchQuery,
        preset: activePreset,
        chips: smartChips,
      })
    );
    if (!highlightCode) return base;
    const hl = highlightCode.toLowerCase();
    const isolated = base.filter(
      (rv) =>
        rv.id.toLowerCase() === hl ||
        rv.candidateCode.toLowerCase() === hl ||
        rv.requestCode.toLowerCase() === hl
    );
    return isolated.length > 0 ? isolated : base;
  }, [reservations, searchQuery, activePreset, smartChips, highlightCode]);

  const filteredRadarItems = useMemo(() => {
    const q = matchSearch.trim().toLowerCase();
    return radarItems.filter((item) => {
      if (radarFilter === "100" && item.topScore < 100) return false;
      if (radarFilter === "85" && item.topScore < 85) return false;
      if (radarFilter === "URGENT") {
        const req = requests.find((r) => r.id === item.requestId);
        if (!req || (req.priority !== "URGENT" && req.priority !== "HIGH")) return false;
      }
      if (!q) return true;
      return [
        item.requestCode,
        item.customerName,
        item.profession,
        item.nationality,
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [radarItems, radarFilter, matchSearch, requests]);

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
        <Loader2 className="w-6 h-6 animate-spin text-[#0F766E]" />
        <span>{t("جارٍ تحميل محرك المطابقة والعروض والحجوزات...", "Loading Matching, Offers & Reservations...")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("المطابقة والعروض والحجوزات", "Matching, Offers & Reservations")}
        subtitle={t(
          "بوابة المرشحين المعتمدين فقط · فصل كامل بين إفادة خدمة العملاء والحجز الذري المحمي ضد الازدواجية · إشعارات ذكية فورية.",
          "Approved & Available candidates gate only · Strict separation between CS verbal feedback and atomic duplicate-protected booking · Live Smart Alerts."
        )}
        actions={
          <button type="button" onClick={() => void loadAll()} className={`${BTN_SECONDARY} w-full sm:w-auto`}>
            <RefreshCw className="w-4 h-4 shrink-0" />
            <span>{t("تحديث", "Refresh")}</span>
          </button>
        }
      />

      {/* RBAC Country Scope Banner */}
      {rbac.countryScope && (
        <div className="bg-[#F0FDFA] border border-[#0F766E]/25 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F2933]">
          <div className="flex items-center gap-2 font-semibold">
            <Globe2 className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>
              {t(
                `نطاق جغرافي مقيد نشط: يتم عرض المطابقة والعروض والحجوزات والتنبيهات الخاصة بدولة (${rbac.countryScope}) فقط.`,
                `Country-Scoped RBAC Active: Displaying matching, offers, reservations, and alerts exclusively for (${rbac.countryScope}).`
              )}
            </span>
          </div>
          {(rbac.hideClientPhones || rbac.hideFinancialAmounts) && (
            <span className="text-[11px] text-slate-600">
              {t("حجب تلقائي للبيانات الحساسة وفق صلاحية الحساب", "Sensitive fields masked per role policy")}
            </span>
          )}
        </div>
      )}

      {/* Collapsible Live Smart Alerts Strip */}
      <SmartAlertsStrip
        alerts={smartAlerts}
        onAction={handleSmartAlertAction}
        onMarkRead={(id) => void markAlertRead(id)}
      />

      {/* Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap w-full sm:w-auto">
          <button
            type="button"
            data-guide-id="match-tab-engine"
            onClick={() => setTab("match")}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
              tab === "match"
                ? "bg-teal-700 text-white shadow-sm"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-200"
            }`}
          >
            {t("محرك المطابقة الذكي", "Smart Matching Engine")}
          </button>
          <button
            type="button"
            data-guide-id="match-tab-offers"
            onClick={() => setTab("offers")}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              tab === "offers"
                ? "bg-teal-700 text-white shadow-sm"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-200"
            }`}
          >
            <span>{t("العروض وإفادات العملاء", "Offers & Feedback")}</span>
            <span dir="ltr" className="font-mono tabular-nums opacity-85">
              ({offers.length})
            </span>
            {presetCounts.verbalReady > 0 && (
              <span
                dir="ltr"
                className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 text-[10px] font-mono font-bold tabular-nums"
              >
                {presetCounts.verbalReady}
              </span>
            )}
          </button>
          <button
            type="button"
            data-guide-id="match-tab-reservations"
            onClick={() => setTab("reservations")}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              tab === "reservations"
                ? "bg-teal-700 text-white shadow-sm"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-200"
            }`}
          >
            <span>{t("الحجوزات النشطة والملغاة", "Reservations")}</span>
            <span dir="ltr" className="font-mono tabular-nums opacity-85">
              ({reservations.length})
            </span>
            {presetCounts.pendingCancels > 0 && (
              <span
                dir="ltr"
                className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-700 text-[10px] font-mono font-bold tabular-nums"
              >
                {presetCounts.pendingCancels}
              </span>
            )}
          </button>
        </div>

        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>
            {t(
              `مدة صلاحية العرض المعتمدة: ${offerValidityDays} أيام`,
              `Configured Offer Validity: ${offerValidityDays} days`
            )}
          </span>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: SMART MATCHING ENGINE                                      */}
      {/* ================================================================= */}
      {tab === "match" && (
        <div className="space-y-4">
          {/* Smart Search Bar for Matching & Radar */}
          <div data-guide-id="match-search-bar" className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={matchSearch}
                onChange={(e) => setMatchSearch(e.target.value)}
                placeholder={t(
                  "بحث ذكي في المطابقة والرادار: اسم/رمز المرشح، العميل، رمز REQ-...، المهنة أو الجنسية...",
                  "Smart search: candidate name/code, client, REQ code, profession, or nationality..."
                )}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white ps-9 pe-8 py-2 text-xs text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
              />
              {matchSearch && (
                <button
                  type="button"
                  onClick={() => setMatchSearch("")}
                  className="absolute top-1/2 -translate-y-1/2 end-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {highlightCode && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0F766E]/10 border border-[#0F766E]/30 text-xs font-bold text-[#0F2933]">
                <span>{t(`عرض نتيجة البحث: ${highlightCode}`, `Showing result: ${highlightCode}`)}</span>
                <button
                  type="button"
                  onClick={() => setHighlightCode(null)}
                  className="text-rose-600 hover:underline cursor-pointer"
                >
                  {t("✕ عرض الكل", "✕ Show All")}
                </button>
              </div>
            )}
          </div>

          {/* Enhanced Auto-Match Radar Banner */}
          {radarItems.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F2933]">
                  <Radar className="w-4 h-4 text-[#0F766E]" />
                  <span>
                    {t(
                      `رادار المطابقة التلقائي — ${filteredRadarItems.length} بند جاهز`,
                      `Auto-Match Radar — ${filteredRadarItems.length} ready line(s)`
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
                  {(
                    [
                      { key: "ALL", ar: "الكل", en: "All" },
                      { key: "100", ar: "تطابق 100%", en: "100% Match" },
                      { key: "85", ar: "تطابق ≥ 85%", en: "≥ 85% Match" },
                      { key: "URGENT", ar: "الأكثر استعجالاً", en: "Most Urgent" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setRadarFilter(f.key)}
                      className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-xl sm:rounded-lg text-[11px] font-bold border transition-colors cursor-pointer text-center ${
                        radarFilter === f.key
                          ? "bg-[#0F766E] border-[#0F766E] text-white"
                          : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {lang === "ar" ? f.ar : f.en}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto overscroll-contain pe-0.5">
                {filteredRadarItems.map((item) => {
                  const isSelected =
                    item.requestId === selectedReqId && item.lineItemId === selectedLineId;
                  const reqObj = requests.find((r) => r.id === item.requestId);
                  const lineObj = reqObj?.lineItems.find((li) => li.id === item.lineItemId);
                  const ruq = lineObj?.quantities.ruq;
                  return (
                    <div
                      key={`${item.requestId}-${item.lineItemId}`}
                      className={`p-3 rounded-xl border transition-colors text-xs flex flex-col justify-between gap-2 ${
                        isSelected
                          ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F2933]"
                          : "border-slate-200 bg-slate-50/70 hover:bg-white text-[#0F2933]"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span dir="ltr" className="font-mono font-bold text-[#0F766E] tabular-nums">
                            {item.requestCode}
                          </span>
                          <span
                            dir="ltr"
                            className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-mono text-[11px] font-extrabold tabular-nums"
                          >
                            {item.topScore}%
                          </span>
                        </div>
                        <div className="font-bold text-[#0F2933] mt-1 truncate">{item.customerName}</div>
                        <div className="text-[11px] text-slate-600 truncate">
                          {item.profession} · {item.nationality}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                        <span className="text-[11px] text-slate-500">
                          {ruq != null ? t(`المتبقي: ${ruq} · `, `RUQ: ${ruq} · `) : ""}
                          {item.highMatchCount} {t("مرشح متطابق", "matched")}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedReqId(item.requestId);
                            setSelectedLineId(item.lineItemId);
                            setHighQualityOnly(true);
                            window.setTimeout(() => {
                              suggestionsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }, 120);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#12686D] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                        >
                          {t("عرض المرشحين المطابقين", "Show Matches")}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Request & Line Item Selector + Quality Toggle */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2933] mb-1.5">
                  {t("اختر طلب الاستقدام المفتوح (RUQ > 0)", "Select Open Recruitment Request (RUQ > 0)")}
                </label>
                <SmartCombobox
                  value={selectedReqId}
                  onChange={(nextVal) => {
                    const nextReq = requests.find((r) => r.id === nextVal);
                    setSelectedReqId(nextVal);
                    const firstOpen = nextReq?.lineItems.find((li) => li.quantities.ruq > 0);
                    setSelectedLineId(firstOpen?.id || "");
                  }}
                  options={requests.map((r) => ({
                    value: r.id,
                    label: `${r.code} — ${r.customerName}`,
                    keywords: [r.code, r.customerName],
                  }))}
                  placeholder={
                    requests.length === 0
                      ? t("لا توجد طلبات مفتوحة بكميات متبقية", "No open requests")
                      : t("ابحث برقم الطلب أو اسم العميل أو الجوال...", "Search request code, client, or phone...")
                  }
                  emptyText={t("لا توجد طلبات مفتوحة بكميات متبقية", "No open requests")}
                  inputClassName="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F2933] mb-1.5">
                  {t("اختر البند (المهنة / الجنسية / المتبقي)", "Select Line Item (Profession / Nationality / RUQ)")}
                </label>
                <SmartCombobox
                  value={selectedLineId}
                  onChange={setSelectedLineId}
                  options={(currentReq?.lineItems || [])
                    .filter((li) => li.quantities.ruq > 0)
                    .map((li) => ({
                      value: li.id,
                      label: `${li.profession} (${li.nationality})`,
                      subtitle: `${t("المتبقي RUQ:", "RUQ:")} ${li.quantities.ruq}`,
                      keywords: [li.profession, li.nationality],
                    }))}
                  placeholder={t("اختر البند / المهنة...", "Select line item / profession...")}
                  inputClassName="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            {/* Line Item Summary + Approved Gate + Match Quality Toggle */}
            {currentLine && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
                    <ShieldCheck className="w-4 h-4" />
                    {t("بوابة المعتمد والمتاح للمطابقة فقط", "Approved & Available Pool Only")}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {t("الفعلي", "ERQ")}:{" "}
                    <strong dir="ltr" className="font-mono text-[#0F2933] tabular-nums">
                      {currentLine.quantities.erq}
                    </strong>
                  </span>
                  <span>
                    {t("المحجوز", "AAQ")}:{" "}
                    <strong dir="ltr" className="font-mono text-[#0F2933] tabular-nums">
                      {currentLine.quantities.aaq}
                    </strong>
                  </span>
                  <span>
                    {t("قيد الإجراء", "IPQ")}:{" "}
                    <strong dir="ltr" className="font-mono text-[#0F2933] tabular-nums">
                      {currentLine.quantities.ipq}
                    </strong>
                  </span>
                  <span>
                    {t("المتبقي", "RUQ")}:{" "}
                    <strong dir="ltr" className="font-mono text-emerald-700 tabular-nums">
                      {currentLine.quantities.ruq}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setHighQualityOnly(true)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        highQualityOnly
                          ? "bg-[#0F766E] text-white"
                          : "text-slate-600 hover:text-[#0F2933]"
                      }`}
                    >
                      {t("مطابقة عالية ≥ 80%", "High Match ≥ 80%")}{" "}
                      <span dir="ltr" className="font-mono tabular-nums opacity-90">
                        ({highMatchSuggestions.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHighQualityOnly(false)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        !highQualityOnly
                          ? "bg-teal-700 text-white shadow-sm"
                          : "text-slate-600 hover:text-teal-800"
                      }`}
                    >
                      {t("عرض البدائل القريبة", "Show All Alternatives")}{" "}
                      <span dir="ltr" className="font-mono tabular-nums opacity-90">
                        ({suggestions.length})
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowPhysicalFilters((p) => !p)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      showPhysicalFilters
                        ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{t("الطول والوزن", "Height / Weight")}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible Height / Weight Filter */}
            {currentLine && showPhysicalFilters && (
              <div className="pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[#0F2933]">
                    {t("فلترة الطول (سم) والوزن (كجم)", "Height (cm) & Weight (kg) Criteria")}
                  </span>
                  {(physFilter.minHeightCm ||
                    physFilter.maxHeightCm ||
                    physFilter.minWeightKg ||
                    physFilter.maxWeightKg) && (
                    <button
                      type="button"
                      onClick={() =>
                        setPhysFilter({ minHeightCm: "", maxHeightCm: "", minWeightKg: "", maxWeightKg: "" })
                      }
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      {t("إلغاء الفلترة", "Clear")}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <input
                    type="number"
                    min={100}
                    max={230}
                    dir="ltr"
                    value={physFilter.minHeightCm}
                    onChange={(e) => setPhysFilter({ ...physFilter, minHeightCm: e.target.value })}
                    placeholder={t("أدنى طول (سم)", "Min Height (cm)")}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={100}
                    max={230}
                    dir="ltr"
                    value={physFilter.maxHeightCm}
                    onChange={(e) => setPhysFilter({ ...physFilter, maxHeightCm: e.target.value })}
                    placeholder={t("أعلى طول (سم)", "Max Height (cm)")}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={30}
                    max={180}
                    dir="ltr"
                    value={physFilter.minWeightKg}
                    onChange={(e) => setPhysFilter({ ...physFilter, minWeightKg: e.target.value })}
                    placeholder={t("أدنى وزن (كجم)", "Min Weight (kg)")}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={30}
                    max={180}
                    dir="ltr"
                    value={physFilter.maxWeightKg}
                    onChange={(e) => setPhysFilter({ ...physFilter, maxWeightKg: e.target.value })}
                    placeholder={t("أعلى وزن (كجم)", "Max Weight (kg)")}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Multi-Candidate Comparison Action Strip */}
          {selectedCompareIds.length > 0 && (
            <div className="bg-[#0F2933] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <GitCompareArrows className="w-4 h-4 text-[#C9A227]" />
                <span>
                  {t(
                    `تم تحديد ${selectedCompareIds.length} من 3 مرشحين للمقارنة`,
                    `Selected ${selectedCompareIds.length} of 3 candidates for comparison`
                  )}
                </span>
                {selectedCompareIds.length < 2 && (
                  <span className="text-slate-300 font-normal">
                    ({t("اختر مرشحاً إضافياً لتفعيل بطاقة المقارنة", "Select 1 more candidate to compare")})
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selectedCompareIds.length < 2}
                  onClick={() => setCompareModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t("مقارنة وإرسال واتساب", "Compare & Send WhatsApp")}</span>
                </button>
                <button
                  type="button"
                  disabled={selectedCompareIds.length < 2}
                  onClick={handlePrintComparison}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t("طباعة بطاقة المقارنة", "Print Card")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCompareIds([])}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                  title={t("إلغاء التحديد", "Clear selection")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Suggestions Grid */}
          {loadingSuggestions ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-[#0F766E]" />
              <span>{t("جارٍ حساب نسب التطابق...", "Evaluating candidate matches...")}</span>
            </div>
          ) : visibleSuggestions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
              <EmptyState
                message={
                  highQualityOnly && suggestions.length > 0
                    ? t(
                        `لا توجد مطابقات عالية ≥ 80% حالياً — يتوفر ${suggestions.length} مرشح بديل قريب بنسبة أقل من 80%.`,
                        `No ≥ 80% matches right now — ${suggestions.length} close alternative(s) available.`
                      )
                    : t(
                        `لا يوجد مرشحون متاحون حالياً لمهنة "${currentLine?.profession || "-"}"`,
                        `No available candidates currently match "${currentLine?.profession || "-"}"`
                      )
                }
              />
              {!(highQualityOnly && suggestions.length > 0) && (
                <p className="text-xs text-slate-500">
                  {t(
                    "تُشترط مطابقة المهنة كأولوية أساسية — يمكنك رفع سيرة ذاتية جديدة لهذه المهنة أو مراجعة الملفات الخام.",
                    "Profession match is mandatory — you can upload a new CV for this profession or review raw files."
                  )}
                </p>
              )}
              {highQualityOnly && suggestions.length > 0 && (
                <button type="button" onClick={() => setHighQualityOnly(false)} className={BTN_SECONDARY}>
                  {t(`عرض البدائل القريبة (${suggestions.length})`, `Show Alternatives (${suggestions.length})`)}
                </button>
              )}
            </div>
          ) : (
            <div ref={suggestionsRef} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {visibleSuggestions.map((s) => {
                const isSelected = selectedCompareIds.includes(s.candidate.id);
                const hold = s.activeSoftHold;
                return (
                  <div
                    key={s.candidate.id}
                    data-focus-target={`matching:${s.candidate.id}`}
                    data-entity-id={s.candidate.id}
                    data-wasit-entity-id={s.candidate.code}
                    className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors ${
                      isSelected
                        ? "border-[#0F766E] ring-2 ring-[#0F766E]/15"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleCompareCandidate(s.candidate.id)}
                            aria-label={t("تحديد للمقارنة", "Select for comparison")}
                            className="mt-1 accent-[#0F766E] w-4 h-4 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span dir="ltr" className="font-mono text-xs font-bold text-[#0F766E] tabular-nums">
                                {s.candidate.code}
                              </span>
                              <span className="font-bold text-[#0F2933] text-sm truncate">
                                {s.candidate.fullName}
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                              <span>{s.candidate.profession}</span>
                              <span className="text-slate-300">·</span>
                              <span>{s.candidate.nationality}</span>
                              <span className="text-slate-300">·</span>
                              <span>
                                <span dir="ltr" className="font-mono tabular-nums">{s.candidate.age}</span>{" "}
                                {t("سنة", "yrs")}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span>
                                {t("خبرة", "Exp.")}{" "}
                                <span dir="ltr" className="font-mono tabular-nums">
                                  {s.candidate.experienceYears}
                                </span>{" "}
                                {t("سنوات", "yrs")}
                              </span>
                              {s.candidate.gccExperience && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="text-[#0F766E] font-semibold">
                                    {t("خبرة خليجية", "GCC Exp.")}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                              {typeof s.candidate.internalInterviewScore === "number" && (
                                <span>
                                  {t("التقييم:", "Score:")}{" "}
                                  <strong dir="ltr" className="font-mono text-[#0F2933] tabular-nums">
                                    {s.candidate.internalInterviewScore}/100
                                  </strong>
                                </span>
                              )}
                              {!rbac.hideFinancialAmounts && s.candidate.expectedSalarySar > 0 && (
                                <span>
                                  {t("الراتب:", "Salary:")}{" "}
                                  <strong dir="ltr" className="font-mono text-[#0F2933] tabular-nums">
                                    {s.candidate.expectedSalarySar.toLocaleString("en-US")} SAR
                                  </strong>
                                </span>
                              )}
                              {(s.candidate.heightCm || s.candidate.weightKg) && (
                                <span dir="ltr" className="font-mono tabular-nums">
                                  {s.candidate.heightCm ? `${s.candidate.heightCm}cm` : "—"} /{" "}
                                  {s.candidate.weightKg ? `${s.candidate.weightKg}kg` : "—"}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-center shrink-0">
                          <div
                            dir="ltr"
                            className={`text-xl font-extrabold font-mono tabular-nums leading-none ${
                              s.matchScore >= 80
                                ? "text-emerald-700"
                                : s.matchScore >= 60
                                  ? "text-amber-700"
                                  : "text-rose-700"
                            }`}
                          >
                            {s.matchScore}%
                          </div>
                          <div className="text-[10px] text-slate-400 mt-1">{t("نسبة التطابق", "Match")}</div>
                        </div>
                      </div>

                      {/* 24-Hour Soft Hold Banner */}
                      {hold && (
                        <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-900 flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            <strong>{t("حجز مبدئي للمقابلة (24 ساعة):", "24h Interview Soft Hold:")}</strong>{" "}
                            {t(
                              `العرض ${hold.offerCode} للعميل (${hold.customerName}) حتى`,
                              `Offer ${hold.offerCode} (${hold.customerName}) until`
                            )}{" "}
                            <span dir="ltr" className="font-mono tabular-nums font-semibold">
                              {new Date(hold.until).toLocaleString(
                                lang === "ar" ? "ar-SA-u-nu-latn" : "en-US",
                                { dateStyle: "short", timeStyle: "short" }
                              )}
                            </span>
                          </span>
                        </div>
                      )}

                      {/* Match & Mismatch Reasons */}
                      <div className="space-y-1 text-xs">
                        {(lang === "ar" ? s.matchReasonsAr : s.matchReasonsEn).slice(0, 4).map((r, i) => (
                          <div key={i} className="text-emerald-700 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{r}</span>
                          </div>
                        ))}
                        {(lang === "ar" ? s.mismatchReasonsAr : s.mismatchReasonsEn).map((r, i) => (
                          <div key={i} className="text-amber-700 flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{r}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Action Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setSingleWaState({ suggestion: s })}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{t("معاينة عرض واتساب", "Preview WhatsApp")}</span>
                      </button>

                      {rbac.canManageRequests && (
                        <button
                          type="button"
                          disabled={busyId === s.candidate.id}
                          onClick={() => void sendOffer(s, true)}
                          className={BTN_TEAL}
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {busyId === s.candidate.id
                              ? t("جارٍ الإرسال...", "Sending...")
                              : t("إرسال عرض للعميل", "Send Offer to Client")}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* UNIFIED SEARCH & SMART FILTER BAR (TAB 2 & TAB 3)                 */}
      {/* ================================================================= */}
      {(tab === "offers" || tab === "reservations") && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
          {highlightCode && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0F766E]/10 border border-[#0F766E]/30 text-xs font-bold text-[#0F2933]">
              <span>
                {t(`عرض نتيجة البحث: ${highlightCode}`, `Showing search result: ${highlightCode}`)}
              </span>
              <button
                type="button"
                onClick={() => setHighlightCode(null)}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                {t("✕ عرض الكل", "✕ Show All")}
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* Instant Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(
                  "بحث فوري: OFF-... · RSV-... · REQ-... · اسم المرشح أو العميل · MSN/VSA...",
                  "Instant search: OFF-... · RSV-... · REQ-... · Candidate / Client · MSN/VSA..."
                )}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white ps-9 pe-8 py-2 text-xs text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute top-1/2 -translate-y-1/2 end-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Natural Arabic Smart Query Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (smartQueryInput.trim()) applySmartQuery(smartQueryInput);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Sparkles className="w-4 h-4 text-[#C9A227] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  type="text"
                  value={smartQueryInput}
                  onChange={(e) => setSmartQueryInput(e.target.value)}
                  placeholder={t(
                    "فلتر ذكي بالعربية: مثال «موافقة شفهية الفلبين» أو «طلبات إلغاء معلقة»...",
                    "Smart filter: e.g. 'verbal approval Philippines' or 'pending cancellations'..."
                  )}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white ps-9 pe-3 py-2 text-xs text-[#0F2933] focus:outline-none focus:border-[#0F766E]"
                />
              </div>
              <button type="submit" className={BTN_SECONDARY}>
                <Filter className="w-3.5 h-3.5" />
                <span>{t("تطبيق", "Apply")}</span>
              </button>
            </form>
          </div>

          {/* 4 Smart Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActivePreset("ALL")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activePreset === "ALL"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-200"
              }`}
            >
              {t("الكل", "All")}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("offers");
                setActivePreset(
                  activePreset === "VERBAL_ACCEPTED_READY" ? "ALL" : "VERBAL_ACCEPTED_READY"
                );
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activePreset === "VERBAL_ACCEPTED_READY"
                  ? "bg-[#0F766E] text-white"
                  : "bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>{t("عروض بموافقة شفهية جاهزة للحجز الذري", "Verbal OK Ready to Book")}</span>
              <span dir="ltr" className="font-mono tabular-nums opacity-85">
                ({presetCounts.verbalReady})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("offers");
                setActivePreset(
                  activePreset === "SCHEDULED_INTERVIEWS" ? "ALL" : "SCHEDULED_INTERVIEWS"
                );
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activePreset === "SCHEDULED_INTERVIEWS"
                  ? "bg-[#0F766E] text-white"
                  : "bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>{t("مقابلات مجدولة", "Scheduled Interviews")}</span>
              <span dir="ltr" className="font-mono tabular-nums opacity-85">
                ({presetCounts.scheduledInterviews})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("reservations");
                setActivePreset(activePreset === "PENDING_HANDOVER" ? "ALL" : "PENDING_HANDOVER");
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activePreset === "PENDING_HANDOVER"
                  ? "bg-[#0F766E] text-white"
                  : "bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>{t("حجوزات بانتظار محضر التسليم", "Pending Handover")}</span>
              <span dir="ltr" className="font-mono tabular-nums opacity-85">
                ({presetCounts.pendingHandover})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("reservations");
                setActivePreset(
                  activePreset === "PENDING_CANCELLATIONS" ? "ALL" : "PENDING_CANCELLATIONS"
                );
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activePreset === "PENDING_CANCELLATIONS"
                  ? "bg-rose-600 text-white"
                  : "bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>{t("طلبات إلغاء معلقة", "Pending Cancellations")}</span>
              <span dir="ltr" className="font-mono tabular-nums opacity-85">
                ({presetCounts.pendingCancels})
              </span>
            </button>
          </div>

          {/* Removable Smart Filter Chips */}
          {smartChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {smartChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => removeSmartChip(chip.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F0FDFA] border border-[#0F766E]/30 text-xs font-semibold text-[#0F2933] hover:bg-slate-100 cursor-pointer"
                >
                  <span>{lang === "ar" ? chip.labelAr : chip.labelEn}</span>
                  <X className="w-3 h-3 text-[#0F766E]" />
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSmartChips([]);
                  setActivePreset("ALL");
                  setSearchQuery("");
                }}
                className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                {t("مسح كل الفلاتر", "Reset all")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: OFFERS & CUSTOMER FEEDBACK (COMPACT COLLAPSIBLE CARDS)     */}
      {/* ================================================================= */}
      {tab === "offers" && (
        <div
          ref={matchResultsRef}
          className={`space-y-3 scroll-mt-20 rounded-xl ${matchGlowActive ? "wasit-target-highlight" : ""}`}
        >
          {filteredOffers.length === 0 ? (
            <EmptyState
              message={t(
                "لا توجد عروض مطابقة للبحث أو الفلتر الحالي — جرّب مسح الفلاتر أو إنشاء عرض جديد من محرك المطابقة.",
                "No matching offers found — try clearing filters or sending a new offer from Smart Matching."
              )}
            />
          ) : (
            filteredOffers.map((o) => (
              <OfferCard
                key={o.id}
                offer={o}
                highlighted={Boolean(
                  highlightCode && o.code.toLowerCase() === highlightCode.toLowerCase()
                )}
                canLogFeedback={rbac.canLogFeedback}
                canManageRequests={rbac.canManageRequests}
                officeNameAr={office?.nameAr}
                accepting={busyId === o.id}
                releasing={releasingId === o.id}
                onOpenFeedback={(offer) => setFeedbackOffer(offer)}
                onAcceptAtomic={(offer) => void acceptOfferAtomically(offer)}
                onOpenWhatsAppChat={(offer) =>
                  navigateToWhatsAppChat(onNavigate, offer.customerPhone, {
                    clientId: offer.customerId,
                    clientName: offer.customerName,
                  })
                }
                onReleaseOffer={(offer) => void releaseOffer(offer)}
              />
            ))
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: RESERVATIONS (COMPACT COLLAPSIBLE CARDS)                   */}
      {/* ================================================================= */}
      {tab === "reservations" && (
        <div className="space-y-3">
          {filteredReservations.length === 0 ? (
            <EmptyState
              message={t(
                "لا توجد حجوزات مطابقة للبحث أو الفلتر الحالي.",
                "No matching reservations found."
              )}
            />
          ) : (
            filteredReservations.map((rv) => (
              <ReservationCard
                key={rv.id}
                reservation={rv}
                highlighted={Boolean(
                  highlightCode && rv.code.toLowerCase() === highlightCode.toLowerCase()
                )}
                canLogFeedback={rbac.canLogFeedback}
                canManageRequests={rbac.canManageRequests}
                onRequestCancel={(r) => setCancelReqRv(r)}
                onApproveCancel={(r) => setApproveCancelRv(r)}
                onOpenProcedure={
                  onNavigate
                    ? (procCode) =>
                        onNavigate("procedures", {
                          highlight: procCode,
                          labelAr: `ملف الإجراء الخارجي ${procCode}`,
                          labelEn: `External Procedure ${procCode}`,
                        })
                    : undefined
                }
                onJumpToReplacement={(reqId, lineId) => {
                  setSelectedReqId(reqId);
                  setSelectedLineId(lineId);
                  setTab("match");
                }}
              />
            ))
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALS                                                            */}
      {/* ================================================================= */}
      <CandidateComparisonModal
        open={compareModalOpen}
        onClose={() => setCompareModalOpen(false)}
        suggestions={selectedCompareSuggestions}
        requestContext={requestContext}
        lineItemProfession={currentLine?.profession || ""}
        lineItemNationality={currentLine?.nationality || ""}
        hideFinancialAmounts={rbac.hideFinancialAmounts}
        officeNameAr={office?.nameAr}
        canManageRequests={rbac.canManageRequests}
        onPrintSheet={handlePrintComparison}
        onSendOfferSingle={(candId) => {
          const found = selectedCompareSuggestions.find((s) => s.candidate.id === candId);
          if (found) void sendOffer(found, false);
        }}
      />

      <SingleOfferWhatsAppModal
        open={Boolean(singleWaState)}
        onClose={() => setSingleWaState(null)}
        suggestion={singleWaState?.suggestion || null}
        offerCode={singleWaState?.offerCode}
        requestContext={requestContext}
        hideFinancialAmounts={rbac.hideFinancialAmounts}
        officeNameAr={office?.nameAr}
      />

      <CustomerFeedbackModal
        offer={feedbackOffer}
        onClose={() => setFeedbackOffer(null)}
        saving={savingModal}
        officeNameAr={office?.nameAr}
        onSubmit={handleFeedbackSubmit}
      />

      <CancellationRequestModal
        reservation={cancelReqRv}
        onClose={() => setCancelReqRv(null)}
        saving={savingModal}
        onSubmit={handleCancelRequestSubmit}
      />

      <ApproveCancellationModal
        reservation={approveCancelRv}
        onClose={() => setApproveCancelRv(null)}
        saving={savingModal}
        onConfirm={handleApproveCancelConfirm}
      />

      <PrintPreviewModal
        open={Boolean(printPreview)}
        title={printPreview?.title || ""}
        html={printPreview?.html || ""}
        fileName={printPreview?.fileName || "WASIT_Comparison"}
        onClose={() => setPrintPreview(null)}
      />
    </div>
  );
}
