import React, { useMemo, useState } from "react";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { useI18n } from "../../i18n.tsx";
import { INPUT_CLS } from "../ui.tsx";
import {
  FINANCIAL_ATTRIBUTE_OPTIONS,
  INITIAL_CUSTOMERS_FILTER_STATE,
  OPERATIONAL_STATUS_OPTIONS,
  SMART_PRESET_DEFINITIONS,
  buildActiveFilterChips,
  countActiveStructuredFilters,
  parseNaturalCustomerQuery,
  type CustomerFinancialAttribute,
  type CustomerOperationalStatus,
  type CustomerSmartChip,
  type CustomerSmartPresetKey,
  type CustomersFilterState,
  type CustomersRbacFlags,
} from "../../lib/customersSmartFilter.ts";

interface CustomersSearchFilterBarProps {
  search: string;
  onSearchChange: (val: string) => void;
  filters: CustomersFilterState;
  onFiltersChange: (next: CustomersFilterState) => void;
  smartOriginKeys: Set<string>;
  onSmartOriginKeysChange: (next: Set<string>) => void;
  totalCount: number;
  filteredCount: number;
  cities: string[];
  roles: string[];
  nationalities: string[];
  presetCounts: Record<CustomerSmartPresetKey, number>;
  rbac: CustomersRbacFlags;
  onResetAll: () => void;
}

const NATURAL_EXAMPLES: Array<{
  ar: string;
  en: string;
  requiresFinancialAccess?: boolean;
}> = [
  { ar: "شركات جدة بانتظار الترشيح", en: "Jeddah companies awaiting nomination" },
  {
    ar: "عملاء الرياض لديهم مستحقات",
    en: "Riyadh clients with unpaid dues",
    requiresFinancialAccess: true,
  },
  { ar: "طلب سائق خاص من الفلبين", en: "Private driver request from Philippines" },
  { ar: "أفراد موافقين على واتساب", en: "Individuals with WhatsApp consent" },
  { ar: "عائلة مشتركة", en: "Shared family account" },
];

export function CustomersSearchFilterBar({
  search,
  onSearchChange,
  filters,
  onFiltersChange,
  smartOriginKeys,
  onSmartOriginKeysChange,
  totalCount,
  filteredCount,
  cities,
  roles,
  nationalities,
  presetCounts,
  rbac,
  onResetAll,
}: CustomersSearchFilterBarProps) {
  const { lang, t } = useI18n();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSmartPanel, setShowSmartPanel] = useState(false);
  const [smartQueryInput, setSmartQueryInput] = useState("");
  const [rbacNotice, setRbacNotice] = useState<string | null>(null);

  const structuredCount = useMemo(() => countActiveStructuredFilters(filters), [filters]);
  const activeChips = useMemo(
    () => buildActiveFilterChips(filters, smartOriginKeys, lang),
    [filters, smartOriginKeys, lang]
  );

  const hasAnyActiveFilter =
    Boolean(search.trim()) ||
    activeChips.length > 0 ||
    Boolean(filters.smartPreset);

  // Detect if the user typed a natural-language Arabic/English intent query right in the main search box
  const inlineSmartPreview = useMemo(() => {
    if (!search.trim() || search.trim().length < 4) return null;
    const parsed = parseNaturalCustomerQuery(search, {
      availableCities: cities,
      availableRoles: roles,
      availableNationalities: nationalities,
      rbac,
    });
    if (!parsed.matchedAnyRule || parsed.chips.filter((c) => c.kind !== "text").length === 0) {
      return null;
    }
    return parsed;
  }, [search, cities, roles, nationalities, rbac]);

  const applyNaturalQuery = (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    const parsed = parseNaturalCustomerQuery(trimmed, {
      availableCities: cities,
      availableRoles: roles,
      availableNationalities: nationalities,
      rbac,
    });

    if (parsed.blockedFinancialByRbac) {
      setRbacNotice(
        t(
          "تم استبعاد معيار المستحقات المالية تلقائياً لأن عرض الأرقام المالية مقيّد وفق صلاحيات حسابك.",
          "Financial criteria were excluded automatically because financial amounts are masked by your role permissions."
        )
      );
    } else {
      setRbacNotice(null);
    }

    if (parsed.matchedAnyRule) {
      const nextFilters: CustomersFilterState = {
        customerType:
          parsed.filters.customerType !== "ALL"
            ? parsed.filters.customerType
            : filters.customerType,
        operationalStatus:
          parsed.filters.operationalStatus !== "ALL"
            ? parsed.filters.operationalStatus
            : filters.operationalStatus,
        city: parsed.filters.city || filters.city,
        role: parsed.filters.role || filters.role,
        nationality: parsed.filters.nationality || filters.nationality,
        attributes: Array.from(
          new Set([...filters.attributes, ...parsed.filters.attributes])
        ),
        smartPreset: parsed.filters.smartPreset || filters.smartPreset,
      };

      const nextOrigin = new Set(smartOriginKeys);
      for (const chip of parsed.chips) {
        if (chip.kind !== "text") nextOrigin.add(chip.id);
      }

      onFiltersChange(nextFilters);
      onSmartOriginKeysChange(nextOrigin);
      onSearchChange(parsed.residualText);
      setSmartQueryInput("");
    } else {
      onSearchChange(trimmed);
      setSmartQueryInput("");
    }
  };

  const toggleAttribute = (attr: CustomerFinancialAttribute) => {
    const exists = filters.attributes.includes(attr);
    let nextAttrs = exists
      ? filters.attributes.filter((a) => a !== attr)
      : [...filters.attributes, attr];

    // Prevent contradictory pairs from being active at the same time
    if (!exists) {
      if (attr === "HAS_DUES") nextAttrs = nextAttrs.filter((a) => a !== "FULLY_PAID");
      if (attr === "FULLY_PAID") nextAttrs = nextAttrs.filter((a) => a !== "HAS_DUES");
      if (attr === "WHATSAPP_CONSENT") {
        nextAttrs = nextAttrs.filter((a) => a !== "WHATSAPP_NO_CONSENT");
      }
      if (attr === "WHATSAPP_NO_CONSENT") {
        nextAttrs = nextAttrs.filter((a) => a !== "WHATSAPP_CONSENT");
      }
    }

    const nextOrigin = new Set(smartOriginKeys);
    nextOrigin.delete(`attr:${attr}`);
    onSmartOriginKeysChange(nextOrigin);
    onFiltersChange({ ...filters, attributes: nextAttrs });
  };

  const togglePreset = (key: CustomerSmartPresetKey) => {
    const nextPreset = filters.smartPreset === key ? null : key;
    onFiltersChange({ ...filters, smartPreset: nextPreset });
  };

  const handleRemoveChip = (chip: CustomerSmartChip) => {
    const nextOrigin = new Set(smartOriginKeys);
    nextOrigin.delete(chip.id);
    onSmartOriginKeysChange(nextOrigin);

    if (chip.kind === "preset") {
      onFiltersChange({ ...filters, smartPreset: null });
    } else if (chip.kind === "type") {
      onFiltersChange({ ...filters, customerType: "ALL" });
    } else if (chip.kind === "status") {
      onFiltersChange({ ...filters, operationalStatus: "ALL" });
    } else if (chip.kind === "city") {
      onFiltersChange({ ...filters, city: "" });
    } else if (chip.kind === "role") {
      onFiltersChange({ ...filters, role: "" });
    } else if (chip.kind === "nationality") {
      onFiltersChange({ ...filters, nationality: "" });
    } else if (chip.kind === "attribute") {
      onFiltersChange({
        ...filters,
        attributes: filters.attributes.filter((a) => a !== chip.value),
      });
    } else if (chip.kind === "text") {
      onSearchChange("");
    }
  };

  const cityOptions = useMemo(() => {
    if (filters.city && !cities.includes(filters.city)) {
      return [filters.city, ...cities];
    }
    return cities;
  }, [cities, filters.city]);

  const roleOptions = useMemo(() => {
    if (filters.role && !roles.includes(filters.role)) {
      return [filters.role, ...roles];
    }
    return roles;
  }, [roles, filters.role]);

  const nationalityOptions = useMemo(() => {
    if (filters.nationality && !nationalities.includes(filters.nationality)) {
      return [filters.nationality, ...nationalities];
    }
    return nationalities;
  }, [nationalities, filters.nationality]);

  const visibleAttributes = useMemo(
    () =>
      FINANCIAL_ATTRIBUTE_OPTIONS.filter(
        (opt) => !(opt.requiresFinancialAccess && rbac.hideFinancialAmounts)
      ),
    [rbac.hideFinancialAmounts]
  );

  const visiblePresets = useMemo(
    () =>
      SMART_PRESET_DEFINITIONS.filter(
        (p) => !(p.requiresFinancialAccess && rbac.hideFinancialAmounts)
      ),
    [rbac.hideFinancialAmounts]
  );

  const visibleExamples = useMemo(
    () =>
      NATURAL_EXAMPLES.filter(
        (ex) => !(ex.requiresFinancialAccess && rbac.hideFinancialAmounts)
      ),
    [rbac.hideFinancialAmounts]
  );

  const getPresetMeta = (key: CustomerSmartPresetKey) => {
    switch (key) {
      case "READY_FOR_NOMINATION":
        return {
          icon: UserCheck,
          activeCls: "border-[#167D83] bg-[#F0F8F8] text-[#17243A] ring-1 ring-[#167D83]/30",
          iconCls: "text-[#167D83] bg-[#167D83]/10",
          badgeCls: "bg-[#167D83] text-white",
        };
      case "AWAITING_CLIENT_REPLY":
        return {
          icon: Clock,
          activeCls: "border-[#D69A36] bg-[#FFFBEB] text-[#17243A] ring-1 ring-[#D69A36]/40",
          iconCls: "text-[#B47A18] bg-[#D69A36]/15",
          badgeCls: "bg-[#D69A36] text-white",
        };
      case "MULTI_OR_CORPORATE":
        return {
          icon: Building2,
          activeCls: "border-[#17243A] bg-slate-100 text-[#17243A] ring-1 ring-[#17243A]/25",
          iconCls: "text-[#17243A] bg-[#17243A]/10",
          badgeCls: "bg-[#17243A] text-white",
        };
      case "PENDING_DUES":
        return {
          icon: Wallet,
          activeCls: "border-rose-500 bg-rose-50/70 text-[#17243A] ring-1 ring-rose-500/30",
          iconCls: "text-rose-700 bg-rose-100",
          badgeCls: "bg-rose-600 text-white",
        };
    }
  };

  return (
    <div className="mb-5 space-y-3">
      {/* Main Search Bar Container */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-3 sm:p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          {/* Instant Multi-Field Search Input */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              className={`${INPUT_CLS} ps-9 ${search ? "pe-9" : ""} bg-slate-50/50 focus:bg-white`}
              placeholder={
                rbac.hideClientPhones
                  ? t(
                      "بحث فوري: الاسم، الكود (CUS/REQ)، الهوية/السجل، المفوض، المدينة، أو المرشح...",
                      "Instant search: Name, code (CUS/REQ), ID/CR, signatory, city, or candidate..."
                    )
                  : t(
                      "بحث فوري: الاسم، الكود (CUS/REQ)، الهوية/السجل، الجوال (05X / +966)، المدينة، المفوض، أو المرشح...",
                      "Instant search: Name, code (CUS/REQ), ID/CR, phone (05X/+966), city, signatory, or candidate..."
                    )
              }
              value={search}
              onChange={(e) => {
                setRbacNotice(null);
                onSearchChange(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && inlineSmartPreview) {
                  e.preventDefault();
                  applyNaturalQuery(search);
                }
              }}
              aria-label={t("بحث شامل في ملفات العملاء", "Search customers")}
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                title={t("مسح البحث", "Clear search")}
                aria-label={t("مسح البحث", "Clear search")}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right Controls: Live Counter + Multi-Criteria Toggle + Smart Filter Toggle */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-between lg:justify-end gap-2 shrink-0 w-full lg:w-auto">
            {/* Live Results Counter */}
            <div
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 rounded-xl sm:rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-[#17243A] tabular-nums"
              aria-live="polite"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#167D83]" />
              <span>
                {t(
                  `عرض ${filteredCount} من أصل ${totalCount} عميل`,
                  `Showing ${filteredCount} of ${totalCount} clients`
                )}
              </span>
            </div>

            {/* Structured Multi-Criteria Filters Toggle */}
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl sm:rounded-lg text-xs font-semibold border transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] ${
                showAdvanced || structuredCount > 0
                  ? "border-[#167D83] bg-[#F0F8F8] text-[#17243A]"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
              <span className="truncate">{t("فلترة متقدمة", "Filters")}</span>
              {structuredCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#167D83] text-white text-[10px] font-bold tabular-nums">
                  {structuredCount}
                </span>
              )}
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
            </button>

            {/* Prominent Smart Filter Toggle */}
            <button
              type="button"
              onClick={() => setShowSmartPanel((v) => !v)}
              className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl sm:rounded-lg text-xs font-bold border transition-all cursor-pointer min-h-[40px] sm:min-h-[38px] ${
                showSmartPanel || Boolean(filters.smartPreset) || smartOriginKeys.size > 0
                  ? "border-[#17243A] bg-[#17243A] text-white shadow-xs"
                  : "border-[#D69A36]/60 bg-[#FFFDF7] text-[#17243A] hover:border-[#D69A36] hover:bg-[#FEF8E8]"
              }`}
            >
              <Sparkles
                className={`w-3.5 h-3.5 shrink-0 ${
                  showSmartPanel || Boolean(filters.smartPreset) || smartOriginKeys.size > 0
                    ? "text-[#D69A36]"
                    : "text-[#D69A36]"
                }`}
              />
              <span className="truncate">{t("فلتر ذكي", "Smart Filter")}</span>
              {(Boolean(filters.smartPreset) || smartOriginKeys.size > 0) && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#D69A36] text-[#17243A] text-[10px] font-extrabold tabular-nums">
                  {(filters.smartPreset ? 1 : 0) + smartOriginKeys.size}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Inline Natural-Query Suggestion Banner when main search contains structured intent */}
        {inlineSmartPreview && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FFFDF6] border border-[#D69A36]/40 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 text-[#17243A] min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[#D69A36] shrink-0" />
              <span className="font-semibold">
                {t("تم اكتشاف معايير ذكية في بحثك:", "Smart criteria detected:")}
              </span>
              {inlineSmartPreview.chips
                .filter((c) => c.kind !== "text")
                .map((chip) => (
                  <span
                    key={chip.id}
                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-[#D69A36]/40 text-[11px] font-semibold text-[#17243A]"
                  >
                    {lang === "ar" ? chip.labelAr : chip.labelEn}
                  </span>
                ))}
            </div>
            <button
              type="button"
              onClick={() => applyNaturalQuery(search)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-[11px] font-bold shadow-sm transition-all duration-150 active:scale-[0.98] cursor-pointer shrink-0"
            >
              <Sparkles className="w-3 h-3 text-[#D69A36]" />
              <span>{t("تطبيق كفلتر ذكي", "Apply Smart Filters")}</span>
            </button>
          </div>
        )}

        {/* RBAC Masking Info Notice (only shown if user tried to query masked financial criteria) */}
        {rbacNotice && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{rbacNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setRbacNotice(null)}
              className="p-0.5 text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
              aria-label={t("إغلاق التنبيه", "Dismiss")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Step 2: Collapsible Structured Multi-Criteria Filters */}
        {showAdvanced && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                <Filter className="w-3.5 h-3.5 text-[#167D83]" />
                <span>{t("فلترة متقدمة قابلة للدمج", "Combined Multi-Criteria Filters")}</span>
              </div>
              {structuredCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onFiltersChange({
                      ...INITIAL_CUSTOMERS_FILTER_STATE,
                      smartPreset: filters.smartPreset,
                    });
                    onSmartOriginKeysChange(new Set());
                  }}
                  className="text-[11px] font-semibold text-[#167D83] hover:underline cursor-pointer"
                >
                  {t("تصفير المعايير المتقدمة", "Clear Structured Filters")}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {/* 1. Client Type */}
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t("نوع العميل", "Client Type")}
                </label>
                <select
                  className={`${INPUT_CLS} text-xs py-2`}
                  value={filters.customerType}
                  onChange={(e) => {
                    const nextType = e.target.value as CustomersFilterState["customerType"];
                    const nextOrigin = new Set(smartOriginKeys);
                    nextOrigin.delete("type:COMPANY");
                    nextOrigin.delete("type:INDIVIDUAL");
                    onSmartOriginKeysChange(nextOrigin);
                    onFiltersChange({ ...filters, customerType: nextType });
                  }}
                >
                  <option value="ALL">{t("الكل", "All Types")}</option>
                  <option value="INDIVIDUAL">{t("أفراد (هوية / إقامة)", "Individuals (ID / Iqama)")}</option>
                  <option value="COMPANY">{t("شركات (سجل تجاري)", "Companies (CR)")}</option>
                </select>
              </div>

              {/* 2. Nomination & Operational Status */}
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t("حالة الترشيح والمعاملات", "Nomination & Ops Status")}
                </label>
                <select
                  className={`${INPUT_CLS} text-xs py-2`}
                  value={filters.operationalStatus}
                  onChange={(e) => {
                    const val = e.target.value as "ALL" | CustomerOperationalStatus;
                    const nextOrigin = new Set(smartOriginKeys);
                    for (const k of Array.from(nextOrigin)) {
                      if (k.startsWith("status:")) nextOrigin.delete(k);
                    }
                    onSmartOriginKeysChange(nextOrigin);
                    onFiltersChange({ ...filters, operationalStatus: val });
                  }}
                >
                  <option value="ALL">{t("الكل", "All Statuses")}</option>
                  {OPERATIONAL_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {lang === "ar" ? opt.ar : opt.en}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Dynamic City Dropdown */}
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t("المدينة", "City")}
                </label>
                <select
                  className={`${INPUT_CLS} text-xs py-2`}
                  value={filters.city}
                  onChange={(e) => {
                    const nextOrigin = new Set(smartOriginKeys);
                    for (const k of Array.from(nextOrigin)) {
                      if (k.startsWith("city:")) nextOrigin.delete(k);
                    }
                    onSmartOriginKeysChange(nextOrigin);
                    onFiltersChange({ ...filters, city: e.target.value });
                  }}
                >
                  <option value="">{t("جميع المدن", "All Cities")}</option>
                  {cityOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4a. Requested Role */}
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t("المهنة المطلوبة (طلب نشط)", "Requested Role (Active)")}
                </label>
                <select
                  className={`${INPUT_CLS} text-xs py-2`}
                  value={filters.role}
                  onChange={(e) => {
                    const nextOrigin = new Set(smartOriginKeys);
                    for (const k of Array.from(nextOrigin)) {
                      if (k.startsWith("role:")) nextOrigin.delete(k);
                    }
                    onSmartOriginKeysChange(nextOrigin);
                    onFiltersChange({ ...filters, role: e.target.value });
                  }}
                >
                  <option value="">{t("جميع المهن", "All Roles")}</option>
                  {roleOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4b. Requested Nationality */}
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t("الجنسية المطلوبة (طلب نشط)", "Requested Nationality")}
                </label>
                <select
                  className={`${INPUT_CLS} text-xs py-2`}
                  value={filters.nationality}
                  onChange={(e) => {
                    const nextOrigin = new Set(smartOriginKeys);
                    for (const k of Array.from(nextOrigin)) {
                      if (k.startsWith("nationality:")) nextOrigin.delete(k);
                    }
                    onSmartOriginKeysChange(nextOrigin);
                    onFiltersChange({ ...filters, nationality: e.target.value });
                  }}
                >
                  <option value="">{t("جميع الجنسيات", "All Nationalities")}</option>
                  {nationalityOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 5. Financial & Account Attributes */}
            <div>
              <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                {t("الحالة المالية والملف", "Financial & Account Attributes")}
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleAttributes.map((attr) => {
                  const active = filters.attributes.includes(attr.value);
                  return (
                    <button
                      key={attr.value}
                      type="button"
                      onClick={() => toggleAttribute(attr.value)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? "border-[#167D83] bg-[#167D83] text-white"
                          : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-[#167D83]/50 hover:bg-[#F0F8F8]"
                      }`}
                    >
                      <span>{lang === "ar" ? attr.ar : attr.en}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Smart Filter Panel (Smart Presets + Natural Arabic Query Parser) */}
        {showSmartPanel && (
          <div className="pt-3 border-t border-slate-100 space-y-3.5">
            {/* Operational Smart Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Sparkles className="w-3.5 h-3.5 text-[#D69A36]" />
                  <span>{t("فلاتر ذكية جاهزة (تشغيلية)", "One-Click Operational Smart Presets")}</span>
                </div>
                {filters.smartPreset && (
                  <button
                    type="button"
                    onClick={() => onFiltersChange({ ...filters, smartPreset: null })}
                    className="text-[11px] font-semibold text-slate-500 hover:text-[#17243A] cursor-pointer"
                  >
                    {t("إلغاء الفلتر الذكي", "Clear Smart Preset")}
                  </button>
                )}
              </div>

              <div
                className={`grid grid-cols-1 sm:grid-cols-2 ${
                  visiblePresets.length >= 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"
                } gap-2.5`}
              >
                {visiblePresets.map((preset) => {
                  const meta = getPresetMeta(preset.key);
                  const Icon = meta.icon;
                  const isActive = filters.smartPreset === preset.key;
                  const count = presetCounts[preset.key] ?? 0;

                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => togglePreset(preset.key)}
                      className={`text-start p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 min-w-0 ${
                        isActive
                          ? meta.activeCls
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${meta.iconCls}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <span
                          className={`inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded-md text-[11px] font-bold tabular-nums ${
                            isActive
                              ? meta.badgeCls
                              : "bg-slate-100 text-[#17243A]"
                          }`}
                        >
                          {count}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#17243A] leading-snug">
                          {lang === "ar" ? preset.ar : preset.en}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          {lang === "ar" ? preset.descAr : preset.descEn}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Natural-Language Smart Search Input */}
            <div className="rounded-xl border border-[#17243A]/15 bg-gradient-to-l from-[#17243A]/[0.03] via-white to-[#D69A36]/[0.06] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Sparkles className="w-3.5 h-3.5 text-[#D69A36]" />
                  <span>{t("بحث ذكي بالوصف العربي الطبيعي", "Natural-Language Smart Search")}</span>
                </div>
                <span className="text-[11px] text-slate-500 hidden sm:inline">
                  {t("يحلّل الوصف تلقائياً ويفعّل الفلاتر المناسبة فوراً", "Automatically parses keywords into active structured filters")}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#D69A36] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    type="text"
                    className={`${INPUT_CLS} ps-9 bg-white text-xs`}
                    placeholder={t(
                      'مثال: "شركات جدة بانتظار الترشيح" أو "طلب سائق خاص من الفلبين" أو "أفراد موافقين على واتساب"...',
                      'Example: "Jeddah companies awaiting nomination" or "Private driver from Philippines"...'
                    )}
                    value={smartQueryInput}
                    onChange={(e) => setSmartQueryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyNaturalQuery(smartQueryInput);
                      }
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => applyNaturalQuery(smartQueryInput)}
                  disabled={!smartQueryInput.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-xs font-bold shadow-sm hover:shadow disabled:opacity-45 disabled:cursor-not-allowed transition-all duration-150 active:scale-[0.98] cursor-pointer shrink-0 min-h-[38px]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D69A36]" />
                  <span>{t("تحليل وتطبيق", "Parse & Apply")}</span>
                </button>
              </div>

              {/* Quick Clickable Natural Arabic Examples */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500">
                  {t("جرّب:", "Try:")}
                </span>
                {visibleExamples.map((ex) => (
                  <button
                    key={ex.ar}
                    type="button"
                    onClick={() => applyNaturalQuery(lang === "ar" ? ex.ar : ex.en)}
                    className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white border border-slate-200 text-[#17243A] hover:border-[#D69A36] hover:bg-[#FFFDF6] transition-colors cursor-pointer"
                  >
                    {lang === "ar" ? ex.ar : ex.en}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Active Filter Badges & Interpreted Smart Chips + One-Click Reset All */}
        {hasAnyActiveFilter && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-semibold text-slate-500">
                {t("الفلاتر النشطة:", "Active Filters:")}
              </span>

              {activeChips.map((chip) => (
                <span
                  key={chip.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                    chip.fromSmartQuery || chip.kind === "preset"
                      ? "bg-[#FFFDF5] border-[#D69A36]/60 text-[#17243A]"
                      : "bg-[#F0F8F8] border-[#167D83]/35 text-[#17243A]"
                  }`}
                >
                  {(chip.fromSmartQuery || chip.kind === "preset") && (
                    <Sparkles className="w-3 h-3 text-[#D69A36] shrink-0" />
                  )}
                  <span>{lang === "ar" ? chip.labelAr : chip.labelEn}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveChip(chip)}
                    title={t("إزالة هذا الفلتر", "Remove filter")}
                    aria-label={t("إزالة هذا الفلتر", "Remove filter")}
                    className="p-0.5 rounded hover:bg-teal-100/80 text-slate-500 hover:text-teal-900 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}

              {search.trim() && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 border border-slate-200 text-[#17243A]">
                  <Search className="w-3 h-3 text-slate-500 shrink-0" />
                  <span>
                    {t(`بحث: ${search.trim()}`, `Search: ${search.trim()}`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    title={t("مسح نص البحث", "Clear search text")}
                    aria-label={t("مسح نص البحث", "Clear search text")}
                    className="p-0.5 rounded hover:bg-teal-100/80 text-slate-500 hover:text-teal-900 transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setRbacNotice(null);
                setSmartQueryInput("");
                onResetAll();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200/80 hover:bg-rose-100 transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t("مسح الفلاتر", "Reset All")}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
