import React, { useEffect, useState } from "react";
import { Check, Plus, Sparkles } from "lucide-react";
import type { ServiceDeliveryType } from "../../shared/types.ts";
import {
  getAllProfessionsCatalog,
  isProfessionKnownInCatalog,
  saveCustomProfession,
  type ReferenceCatalogItem,
} from "../../shared/referenceCatalog.ts";
import {
  SERVICE_DELIVERY_TYPE_OPTIONS,
  getMatchedBeautyProfessions,
} from "../../shared/candidateIntakeCatalog.ts";

/**
 * Reactive hook returning all standard Saudi recruitment & beauty professions
 * merged with user-registered custom professions.
 */
export function useProfessionsCatalog(): ReferenceCatalogItem[] {
  const [catalog, setCatalog] = useState<ReferenceCatalogItem[]>(() =>
    getAllProfessionsCatalog()
  );

  useEffect(() => {
    const sync = () => setCatalog(getAllProfessionsCatalog());
    window.addEventListener("wasit:professions-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("wasit:professions-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return catalog;
}

function splitProfessionEntries(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[،,+|]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

interface BeautyServiceTypeFieldProps {
  profession?: string | null;
  secondaryProfession?: string | null;
  value: "" | ServiceDeliveryType;
  onChange: (next: "" | ServiceDeliveryType) => void;
  lang?: "ar" | "en";
  className?: string;
  hidePrompt?: boolean;
}

/**
 * Smart Beauty & Salon Service Delivery Type Selector + Custom Profession Classifier.
 * Automatically appears whenever ANY selected profession (primary, secondary, or multi)
 * belongs to the Beauty & Salon sector, explicitly naming which profession(s) triggered it.
 * Also allows classifying & saving brand-new professions directly into the shared registry.
 */
export function BeautyServiceTypeField({
  profession,
  secondaryProfession,
  value,
  onChange,
  lang = "ar",
  className = "",
  hidePrompt = false,
}: BeautyServiceTypeFieldProps) {
  const isAr = lang === "ar";
  const [registryTick, setRegistryTick] = useState(0);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [dismissedNames, setDismissedNames] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setRegistryTick((t) => t + 1);
    window.addEventListener("wasit:professions-updated", sync);
    return () => window.removeEventListener("wasit:professions-updated", sync);
  }, []);

  // Recompute reactively when registry changes
  void registryTick;
  const matchedBeauty = getMatchedBeautyProfessions(profession, secondaryProfession);
  const showServiceType = matchedBeauty.length > 0;

  // Detect any brand-new unknown professions typed by user (not in standard or custom registry)
  const allEntries = Array.from(
    new Set([
      ...splitProfessionEntries(profession),
      ...splitProfessionEntries(secondaryProfession),
    ])
  );
  const unknownEntries = hidePrompt
    ? []
    : allEntries.filter(
        (name) =>
          !isProfessionKnownInCatalog(name) && !dismissedNames.includes(name)
      );

  const registerCustom = (name: string, isBeautySalon: boolean) => {
    saveCustomProfession({ name, isBeautySalon });
    setRegistryTick((t) => t + 1);
    setSavedNotice(
      isBeautySalon
        ? isAr
          ? `تم حفظ «${name}» في سجل مهن التجميل والصالونات`
          : `Saved "${name}" to Beauty & Salon registry`
        : isAr
          ? `تم حفظ «${name}» كمهنة عامة في القائمة`
          : `Saved "${name}" as a general profession`
    );
    window.setTimeout(() => setSavedNotice(null), 3200);
  };

  if (!showServiceType && unknownEntries.length === 0 && !savedNotice) {
    return null;
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {/* Saved confirmation */}
      {savedNotice && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Smart New Profession Registry Prompt */}
      {unknownEntries.map((name) => (
        <div
          key={name}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px]"
        >
          <div className="flex items-center gap-1.5 text-amber-950">
            <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              {isAr ? (
                <>
                  مهنة جديدة: <strong>«{name}»</strong> — هل تخص قطاع الصالونات والتجميل؟
                </>
              ) : (
                <>
                  New profession: <strong>"{name}"</strong> — Is it for Beauty & Salon?
                </>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => registerCustom(name, true)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] hover:bg-[#0d645d] text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer transition"
            >
              <Plus className="w-3 h-3" />
              {isAr ? "نعم، أضفها للتجميل والصالونات" : "Yes, Beauty & Salon"}
            </button>
            <button
              type="button"
              onClick={() => registerCustom(name, false)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition"
            >
              {isAr ? "لا، مهنة عامة" : "General Profession"}
            </button>
            <button
              type="button"
              onClick={() => setDismissedNames((prev) => [...prev, name])}
              className="text-[11px] text-slate-500 hover:text-slate-700 px-1 cursor-pointer"
            >
              {isAr ? "لاحقاً" : "Dismiss"}
            </button>
          </div>
        </div>
      ))}

      {/* Service Delivery Type Selector — strictly tied to matched Beauty/Salon profession(s) */}
      {showServiceType && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#0F766E] shrink-0" />
              <span className="text-xs font-extrabold text-[#0F2933]">
                {isAr
                  ? "نوع الخدمة (نطاق العمل لقطاع الصالونات والتجميل)"
                  : "Service Delivery Type (Beauty & Salon Scope)"}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-white px-2 py-0.5 text-[10.5px] font-bold text-[#0F766E]">
              {isAr ? "مرتبط بمهنة:" : "Linked to:"} {matchedBeauty.join(isAr ? "، " : ", ")}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {SERVICE_DELIVERY_TYPE_OPTIONS.map((opt) => {
              const selected = value === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange(selected ? "" : opt.value)}
                  className={`rounded-xl border px-3 py-2.5 text-start transition cursor-pointer ${
                    selected
                      ? "bg-[#0F766E] text-white border-[#0F766E] shadow-sm"
                      : "bg-white text-slate-800 border-slate-200 hover:border-teal-400 hover:bg-teal-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold">
                      {isAr ? opt.labelAr : opt.labelEn}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </div>
                  <div
                    className={`text-[10.5px] mt-0.5 leading-snug ${
                      selected ? "text-teal-50" : "text-slate-500"
                    }`}
                  >
                    {isAr ? opt.descAr : opt.descEn}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
