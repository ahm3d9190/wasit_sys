import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  X,
  ArrowUpLeft,
  ArrowUpRight,
  Users,
  ClipboardList,
  BriefcaseBusiness,
  PlaneTakeoff,
  Video,
  Wallet,
  Compass,
  Loader2,
} from "lucide-react";
import { apiRequest } from "../lib/api.ts";
import { SECTION_LABELS, useI18n, type SectionKey } from "../i18n.tsx";
import { canAccessSection, type NavigationFilter } from "../lib/navFocus.ts";
import type { ModuleVisibilityMap } from "../shared/types.ts";
import { StatusText, formatDateTime } from "./ui.tsx";

export type GlobalSearchEntityType =
  | "CANDIDATE"
  | "REQUEST"
  | "CUSTOMER"
  | "PROCEDURE"
  | "INTERVIEW"
  | "INVOICE"
  | "SECTION";

export interface GlobalSearchResultItem {
  id: string;
  entityType: GlobalSearchEntityType;
  section: SectionKey;
  code: string;
  title: string;
  subtitle: string;
  meta: string[];
  status?: string;
  highlightId: string;
  highlightCode?: string;
  roleFilter?: string;
}

interface GlobalSearchResponse {
  query: string;
  totalCount: number;
  countsByCategory: Record<string, number>;
  results: GlobalSearchResultItem[];
}

const CATEGORY_TABS: Array<{
  key: "ALL" | GlobalSearchEntityType;
  ar: string;
  en: string;
}> = [
  { key: "ALL", ar: "الكل", en: "All" },
  { key: "CANDIDATE", ar: "المرشحون", en: "Candidates" },
  { key: "REQUEST", ar: "الطلبات", en: "Requests" },
  { key: "CUSTOMER", ar: "العملاء", en: "Customers" },
  { key: "PROCEDURE", ar: "الإجراءات", en: "Procedures" },
  { key: "INTERVIEW", ar: "المقابلات", en: "Interviews" },
  { key: "INVOICE", ar: "الفواتير", en: "Invoices" },
  { key: "SECTION", ar: "الأقسام", en: "Sections" },
];

function getCategoryIcon(type: GlobalSearchEntityType) {
  switch (type) {
    case "CANDIDATE":
      return Users;
    case "REQUEST":
      return ClipboardList;
    case "CUSTOMER":
      return BriefcaseBusiness;
    case "PROCEDURE":
      return PlaneTakeoff;
    case "INTERVIEW":
      return Video;
    case "INVOICE":
      return Wallet;
    default:
      return Compass;
  }
}

function getCategoryLabel(type: GlobalSearchEntityType, lang: "ar" | "en"): string {
  const found = CATEGORY_TABS.find((c) => c.key === type);
  if (!found) return type;
  return lang === "ar" ? found.ar : found.en;
}

function looksLikeIsoTimestamp(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v);
}

function looksLikeLtrToken(v: string): boolean {
  return /^[+\d\s\-()A-Z0-9*._/]+$/i.test(v.trim());
}

export function GlobalSearchModal({
  open,
  visibility,
  onClose,
  onSelectResult,
}: {
  open: boolean;
  visibility?: ModuleVisibilityMap | null;
  onClose: () => void;
  onSelectResult: (section: SectionKey, filter?: NavigationFilter) => void;
}) {
  const { lang, isRtl, t } = useI18n();
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<"ALL" | GlobalSearchEntityType>("ALL");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<GlobalSearchResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setActiveCat("ALL");
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const seq = ++reqSeqRef.current;
    const delay = query.trim() ? 150 : 0;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
        const res = await apiRequest<GlobalSearchResponse>(`/search/global${qs}`, {
          skipOfflineCache: true,
        });
        if (seq === reqSeqRef.current) {
          setData(res);
          setActiveIndex(0);
        }
      } catch {
        if (seq === reqSeqRef.current) {
          setData({ query: query.trim(), totalCount: 0, countsByCategory: {}, results: [] });
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  const visibleResults = useMemo(() => {
    const items = (data?.results || []).filter(
      (item) => !visibility || canAccessSection(visibility, item.section)
    );
    if (activeCat === "ALL") return items;
    return items.filter((item) => item.entityType === activeCat);
  }, [data, activeCat, visibility]);

  useEffect(() => {
    setActiveIndex(0);
  }, [activeCat]);

  const handleChoose = (item: GlobalSearchResultItem) => {
    onClose();
    if (item.entityType === "SECTION") {
      onSelectResult(item.section);
      return;
    }
    const highlightToken = item.highlightCode || item.highlightId || item.code;
    const sectionLbl = SECTION_LABELS[item.section];
    onSelectResult(item.section, {
      highlight: highlightToken,
      q: item.highlightCode || item.title,
      labelAr: `نتيجة البحث: ${item.title}${item.code ? ` (${item.code})` : ""}`,
      labelEn: `Search result: ${item.title}${item.code ? ` (${item.code})` : ""}`,
      ...(item.entityType === "CANDIDATE" && item.roleFilter ? {} : {}),
    });
    void sectionLbl;
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (visibleResults.length ? (prev + 1) % visibleResults.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          visibleResults.length ? (prev - 1 + visibleResults.length) % visibleResults.length : 0
        );
      } else if (e.key === "Enter" && visibleResults[activeIndex]) {
        e.preventDefault();
        handleChoose(visibleResults[activeIndex]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, visibleResults, activeIndex, onClose]);

  if (!open) return null;

  const ArrowIcon = isRtl ? ArrowUpLeft : ArrowUpRight;
  const trimmedQuery = query.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0F2033]/60 backdrop-blur-[1px] p-3 sm:p-6 pt-[6vh] sm:pt-[9vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t("البحث الذكي الشامل", "Global Smart Search")}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Command Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 bg-white">
          {loading ? (
            <Loader2 className="w-5 h-5 text-[#167D83] animate-spin shrink-0" />
          ) : (
            <Search className="w-5 h-5 text-[#167D83] shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(
              "ابحث بأي حرف أو رقم: اسم مرشح، رقم جواز، عميل، رمز طلب (REQ/EXT)، أو اسم قسم...",
              "Search any letter or number: candidate, passport, client, code (REQ/EXT), or section..."
            )}
            className="flex-1 min-w-0 bg-transparent text-sm sm:text-[15px] text-[#17243A] placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label={t("مسح البحث", "Clear search")}
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center px-2 py-1 rounded border border-slate-200 text-[11px] font-mono text-slate-500 hover:bg-slate-50 cursor-pointer"
          >
            ESC
          </button>
        </div>

        {/* Summary Header + Category Filter Strip */}
        <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200/90 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-600 min-w-0">
              {trimmedQuery ? (
                <>
                  <span>{t("نتائج البحث عن:", "Results for:")} </span>
                  <strong className="text-[#17243A] font-bold">«{trimmedQuery}»</strong>
                </>
              ) : (
                <span className="font-medium text-slate-600">
                  {t(
                    "وصول سريع لأقسام النظام — ابدأ الكتابة للبحث الفوري في جميع السجلات",
                    "Quick jump to system sections — start typing to search across all records"
                  )}
                </span>
              )}
            </div>
            <div className="text-slate-500 font-semibold tabular-nums shrink-0">
              {t(
                `${visibleResults.length} من ${data?.totalCount ?? 0} مطابقة`,
                `${visibleResults.length} of ${data?.totalCount ?? 0} matches`
              )}
            </div>
          </div>

          {trimmedQuery && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {CATEGORY_TABS.map((tab) => {
                const count =
                  tab.key === "ALL"
                    ? data?.totalCount ?? 0
                    : data?.countsByCategory?.[tab.key] ?? 0;
                if (tab.key !== "ALL" && count === 0) return null;
                const isActive = activeCat === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveCat(tab.key)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? "bg-teal-700 text-white"
                        : "bg-white border border-slate-200 text-slate-600 hover:border-teal-600 hover:text-teal-800"
                    }`}
                  >
                    <span>{lang === "ar" ? tab.ar : tab.en}</span>
                    <span
                      className={`ms-1.5 font-mono text-[11px] tabular-nums ${
                        isActive ? "text-slate-300" : "text-slate-400"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Results Feed */}
        <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
          {visibleResults.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div className="text-sm font-semibold text-[#17243A]">
                {loading
                  ? t("جارٍ البحث في سجلات النظام...", "Searching system records...")
                  : t("لا توجد نتائج مطابقة لعبارة البحث", "No matching records found")}
              </div>
              {!loading && trimmedQuery && (
                <p className="text-xs text-slate-500 mt-1.5">
                  {t(
                    "جرّب البحث بجزء من الاسم، رقم الجوال، رقم الجواز، أو رمز الطلب مثل REQ أو EXT.",
                    "Try searching by partial name, phone number, passport, or code such as REQ or EXT."
                  )}
                </p>
              )}
            </div>
          ) : (
            visibleResults.map((item, idx) => {
              const Icon = getCategoryIcon(item.entityType);
              const sectionMeta = SECTION_LABELS[item.section];
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleChoose(item)}
                  className={`w-full text-start px-4 py-3 flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? "bg-[#F0F8F8]" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`mt-0.5 p-2 rounded-lg shrink-0 ${
                        isSelected
                          ? "bg-[#167D83] text-white"
                          : "bg-slate-100 text-[#17243A]"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-bold text-[#17243A] truncate">
                          {item.entityType === "SECTION"
                            ? lang === "ar"
                              ? item.title
                              : item.subtitle
                            : item.title}
                        </span>
                        {item.entityType !== "SECTION" && item.code && (
                          <span
                            dir="ltr"
                            className="font-mono text-xs font-semibold text-[#167D83] tabular-nums shrink-0"
                          >
                            {item.code}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 mt-1">
                        <span className="font-semibold text-slate-700">
                          {sectionMeta
                            ? lang === "ar"
                              ? sectionMeta.ar
                              : sectionMeta.en
                            : getCategoryLabel(item.entityType, lang)}
                        </span>
                        {item.entityType !== "SECTION" && item.subtitle && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{item.subtitle}</span>
                          </>
                        )}
                        {item.meta.map((m, mIdx) => {
                          if (!m) return null;
                          const formatted = looksLikeIsoTimestamp(m)
                            ? formatDateTime(m, lang)
                            : m;
                          const isLtr = looksLikeIsoTimestamp(m) || looksLikeLtrToken(m);
                          return (
                            <React.Fragment key={`${item.id}-m-${mIdx}`}>
                              <span aria-hidden="true">·</span>
                              <span
                                dir={isLtr ? "ltr" : undefined}
                                className={`tabular-nums ${isLtr ? "font-mono text-[11px]" : ""}`}
                              >
                                {formatted}
                              </span>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end justify-between gap-1.5 shrink-0">
                    {item.status && <StatusText status={item.status} />}
                    <ArrowIcon
                      className={`w-4 h-4 ${
                        isSelected ? "text-[#167D83]" : "text-slate-300"
                      }`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Concise Keyboard Guidance Footer */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[#17243A]">
                ↑↓
              </kbd>{" "}
              {t("للتنقل", "Navigate")}
            </span>
            <span>
              <kbd className="font-mono px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[#17243A]">
                Enter
              </kbd>{" "}
              {t("للفتح والتمييز", "Open & highlight")}
            </span>
          </div>
          <span className="font-mono text-slate-400" dir="ltr">
            Ctrl + K
          </span>
        </div>
      </div>
    </div>
  );
}
