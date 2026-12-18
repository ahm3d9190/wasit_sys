import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { normalizeArabicSearch, type ReferenceCatalogItem } from "../../shared/referenceCatalog.ts";

export interface SmartComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ReferenceCatalogItem[];
  extraOptions?: ReferenceCatalogItem[];
  placeholder?: string;
  emptyText?: string;
  allowCustom?: boolean;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  className?: string;
  inputClassName?: string;
  dir?: "rtl" | "ltr";
}

export function SmartCombobox({
  value,
  onChange,
  options,
  extraOptions = [],
  placeholder = "ابحث أو اختر...",
  emptyText = "لا توجد نتائج مطابقة",
  allowCustom = false,
  disabled = false,
  required = false,
  id,
  name,
  className = "",
  inputClassName = "",
  dir = "rtl",
}: SmartComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastCommittedValueRef = useRef<string>(value);
  const isUserTypingRef = useRef<boolean>(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  // Only sync external `value` changes when the user is not actively typing
  useEffect(() => {
    if (value !== lastCommittedValueRef.current && !isUserTypingRef.current) {
      lastCommittedValueRef.current = value;
      setQuery("");
    }
  }, [value]);

  const mergedOptions = useMemo(() => {
    const map = new Map<string, ReferenceCatalogItem>();
    for (const o of options) {
      if (o.value) map.set(o.value, o);
    }
    for (const o of extraOptions) {
      if (o.value && !map.has(o.value)) map.set(o.value, o);
    }
    if (value && !map.has(value)) {
      map.set(value, { value, label: value });
    }
    return Array.from(map.values());
  }, [options, extraOptions, value]);

  const selectedOption = useMemo(
    () => mergedOptions.find((o) => o.value === value) || null,
    [mergedOptions, value]
  );

  const filtered = useMemo(() => {
    const nq = normalizeArabicSearch(query);
    if (!nq) return mergedOptions.slice(0, 120);
    return mergedOptions
      .filter((opt) => {
        if (normalizeArabicSearch(opt.label).includes(nq)) return true;
        if (opt.subtitle && normalizeArabicSearch(opt.subtitle).includes(nq)) return true;
        if (opt.value && normalizeArabicSearch(opt.value).includes(nq)) return true;
        if (opt.keywords?.some((kw) => normalizeArabicSearch(kw).includes(nq))) return true;
        return false;
      })
      .slice(0, 120);
  }, [mergedOptions, query]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        isUserTypingRef.current = false;
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const selectValue = (val: string) => {
    // Commit synchronously BEFORE any onBlur runs so background sync or blur never reverts selection
    lastCommittedValueRef.current = val;
    isUserTypingRef.current = false;
    onChange(val);
    setOpen(false);
    setQuery("");
  };

  const canUseCustom =
    allowCustom &&
    query.trim().length > 0 &&
    !filtered.some((o) => normalizeArabicSearch(o.label) === normalizeArabicSearch(query));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(filtered.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIndex]) {
        selectValue(filtered[activeIndex].value);
      } else if (canUseCustom) {
        selectValue(query.trim());
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  };

  const displayText = open ? query : selectedOption?.label || value || "";

  return (
    <div ref={containerRef} className={`relative ${className}`} dir={dir}>
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
        <input
          id={id}
          name={name}
          type="text"
          disabled={disabled}
          required={required && !value}
          value={displayText}
          placeholder={selectedOption ? selectedOption.label : placeholder}
          onFocus={() => {
            if (!disabled) {
              isUserTypingRef.current = true;
              setOpen(true);
              setQuery("");
            }
          }}
          onBlur={() => {
            isUserTypingRef.current = false;
          }}
          onChange={(e) => {
            isUserTypingRef.current = true;
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-lg border border-slate-200 bg-white pr-8 pl-12 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#167D83] focus:outline-none focus:ring-2 focus:ring-[#167D83]/15 disabled:bg-slate-100 disabled:text-slate-400 ${inputClassName}`}
        />
        <div className="absolute left-2 flex items-center gap-1">
          {value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                setQuery("");
              }}
              className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
              aria-label="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </div>

      {open && !disabled && (
        <div className="absolute z-50 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl py-1 text-xs">
          {filtered.length === 0 && !canUseCustom ? (
            <div className="px-3 py-3 text-center text-slate-400">{emptyText}</div>
          ) : (
            <>
              {filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectValue(opt.value);
                    }}
                    className={`w-full text-right px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? "bg-teal-50 text-[#17243A]"
                        : isSelected
                          ? "bg-slate-50 text-[#167D83]"
                          : "hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{opt.label}</div>
                      {opt.subtitle && (
                        <div className="text-[10px] text-slate-500 truncate">{opt.subtitle}</div>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#167D83] shrink-0" />}
                  </button>
                );
              })}
              {canUseCustom && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectValue(query.trim());
                  }}
                  className="w-full text-right px-3 py-2 border-t border-slate-100 text-[#167D83] font-bold hover:bg-teal-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>استخدام &quot;{query.trim()}&quot;</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

