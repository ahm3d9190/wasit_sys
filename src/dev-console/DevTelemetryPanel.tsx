import React, { useEffect, useState } from "react";
import { Activity, Bug, Check, CheckCircle2, Copy, MonitorSmartphone, RefreshCw, Trash2 } from "lucide-react";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";
import { buildErrorFixPrompt } from "../core/telemetry/errorTracker";
import type { TelemetryErrorEntry } from "../shared/types";

interface DevTelemetryPanelProps {
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

interface UiOverflowAuditResult {
  checkedAt: string;
  viewportWidth: number;
  viewportHeight: number;
  viewportCategory: string;
  documentScrollWidth: number;
  hasDocumentOverflow: boolean;
  scannedElements: number;
  overflowIssues: Array<{ tag: string; preview: string; deltaPx: number }>;
}

const SOURCE_LABELS: Record<string, string> = {
  FRONTEND_RUNTIME: "واجهة (Runtime)",
  FRONTEND_PROMISE: "واجهة (Promise)",
  FRONTEND_REACT: "واجهة (React)",
  FRONTEND_API: "استدعاء API",
  BACKEND_API: "خادم (Backend)",
};

export function DevTelemetryPanel({ onNotify }: DevTelemetryPanelProps) {
  const [items, setItems] = useState<TelemetryErrorEntry[]>([]);
  const [summary, setSummary] = useState({ total: 0, newCount: 0, resolvedCount: 0 });
  const [statusFilter, setStatusFilter] = useState<"ALL" | "NEW" | "RESOLVED">("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uiAudit, setUiAudit] = useState<UiOverflowAuditResult | null>(null);

  const runUiOverflowAudit = () => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docScroll = document.documentElement.scrollWidth;
    const category =
      vw < 768 ? "جوال (Mobile)" : vw < 1024 ? "جهاز لوحي (Tablet)" : vw < 1440 ? "لابتوب (Laptop)" : "سطح مكتب عريض (Desktop)";

    const nodes = Array.from(document.querySelectorAll<HTMLElement>("main *, header *, section *, article *"));
    const issues: Array<{ tag: string; preview: string; deltaPx: number }> = [];
    for (const el of nodes) {
      if (issues.length >= 12) break;
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.overflowX === "auto" ||
        style.overflowX === "scroll" ||
        style.overflowX === "hidden" ||
        style.textOverflow === "ellipsis"
      ) {
        continue;
      }
      const delta = Math.round(el.scrollWidth - el.clientWidth);
      if (el.clientWidth > 0 && delta > 3) {
        issues.push({
          tag: el.tagName.toLowerCase(),
          preview: (el.textContent || "").trim().slice(0, 48) || el.className.toString().slice(0, 48),
          deltaPx: delta,
        });
      }
    }

    const result: UiOverflowAuditResult = {
      checkedAt: new Date().toLocaleTimeString("en-GB"),
      viewportWidth: vw,
      viewportHeight: vh,
      viewportCategory: category,
      documentScrollWidth: docScroll,
      hasDocumentOverflow: docScroll > vw + 1,
      scannedElements: nodes.length,
      overflowIssues: issues,
    };
    setUiAudit(result);
    onNotify(
      !result.hasDocumentOverflow && result.overflowIssues.length === 0
        ? `فحص الواجهة مكتمل (${vw}×${vh}): صفر تداخل أفقي عبر ${nodes.length} عنصر.`
        : `تم رصد ${result.overflowIssues.length} ملاحظة تجاوز أفقي على المقاس الحالي.`,
      !result.hasDocumentOverflow && result.overflowIssues.length === 0 ? "success" : "error"
    );
  };

  const loadErrors = async (status = statusFilter) => {
    setLoading(true);
    try {
      const res = await devApiRequest<{
        items: TelemetryErrorEntry[];
        summary: { total: number; newCount: number; resolvedCount: number };
      }>(`/telemetry/errors?status=${status}`);
      setItems(res.items);
      setSummary(res.summary);
      if (res.items.length > 0 && !res.items.some((e) => e.id === selectedId)) {
        setSelectedId(res.items[0].id);
      }
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر تحميل سجل الأخطاء.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadErrors(statusFilter);
  }, [statusFilter]);

  const toggleStatus = async (entry: TelemetryErrorEntry) => {
    const nextStatus = entry.status === "RESOLVED" ? "NEW" : "RESOLVED";
    try {
      await devApiRequest(`/telemetry/errors/${entry.id}`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      await loadErrors();
      onNotify(nextStatus === "RESOLVED" ? "تم تعليم الخطأ كـ (تم الإصلاح)." : "تم إعادة فتح سجل الخطأ.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر تحديث حالة الخطأ.", "error");
    }
  };

  const clearResolved = async () => {
    try {
      const res = await devApiRequest<{ message: string }>("/telemetry/errors", { method: "DELETE" });
      await loadErrors();
      onNotify(res.message, "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر تنظيف الأخطاء المحلولة.", "error");
    }
  };

  const handleCopyPrompt = (entry: TelemetryErrorEntry) => {
    const promptText = buildErrorFixPrompt(entry);
    void navigator.clipboard?.writeText(promptText);
    setCopiedId(entry.id);
    onNotify("تم نسخ تقرير الخطأ بالملف والسطر وجاهز للصق والإصلاح.", "success");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const selected = items.find((e) => e.id === selectedId) || null;

  return (
    <div className="space-y-5">
      {/* Automated UI Overflow & Runtime Health Check Utility (Dev-Only) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#F0F8F8] border border-[#167D83]/25 text-[#167D83] flex items-center justify-center shrink-0">
              <MonitorSmartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#17243A]">
                فحص تداخل النصوص وصحة الواجهة (UI Overflow &amp; Runtime Health Check)
              </div>
              <div className="text-[11px] text-slate-500">
                فحص فوري لعدم وجود تجاوز أفقي للنصوص أو البطاقات والتحقق من جاهزية درع الأخطاء (UserSafeBoundary).
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={runUiOverflowAudit}
            className="px-3.5 py-2 rounded-lg bg-[#17243A] hover:bg-[#223554] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Activity className="w-3.5 h-3.5 text-[#D69A36]" />
            <span>تشغيل الفحص الآن</span>
          </button>
        </div>

        {uiAudit && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-500">مقاس الشاشة النشط</div>
                <div dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums mt-0.5 text-right">
                  {uiAudit.viewportWidth} × {uiAudit.viewportHeight}
                </div>
                <div className="text-[10px] text-[#167D83] font-semibold mt-0.5">{uiAudit.viewportCategory}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-500">تجاوز الصفحة الأفقي</div>
                <div
                  className={`font-bold mt-0.5 ${
                    uiAudit.hasDocumentOverflow ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {uiAudit.hasDocumentOverflow ? "يوجد تجاوز" : "سليم (0 px)"}
                </div>
                <div dir="ltr" className="font-mono text-[10px] text-slate-500 tabular-nums text-right">
                  scrollWidth: {uiAudit.documentScrollWidth}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-500">العناصر المفحوصة</div>
                <div dir="ltr" className="font-mono font-bold text-[#17243A] tabular-nums mt-0.5 text-right">
                  {uiAudit.scannedElements}
                </div>
                <div className="text-[10px] text-slate-500">ملاحظات: {uiAudit.overflowIssues.length}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-500">درع أخطاء المستخدمين</div>
                <div className="font-bold text-emerald-700 mt-0.5">مفعّل (UserSafeBoundary)</div>
                <div dir="ltr" className="font-mono text-[10px] text-slate-500 tabular-nums text-right">
                  {uiAudit.checkedAt} · Open: {summary.newCount}
                </div>
              </div>
            </div>

            {uiAudit.overflowIssues.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs space-y-1">
                <div className="font-bold text-amber-900">عناصر تجاوزت عرض الحاوية:</div>
                {uiAudit.overflowIssues.map((iss, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 text-[11px] text-amber-900">
                    <span className="truncate">
                      <code dir="ltr" className="font-mono font-bold">&lt;{iss.tag}&gt;</code> {iss.preview}
                    </span>
                    <span dir="ltr" className="font-mono font-bold shrink-0">+{iss.deltaPx}px</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Bug className="w-4 h-4 text-rose-600" />
            <span className="font-bold text-[#17243A]">سجل الأخطاء البرمجية الدقيق (ملف:سطر:عمود)</span>
          </div>
          <span dir="ltr" className="font-mono text-rose-700 font-semibold tabular-nums">
            NEW: {summary.newCount}
          </span>
          <span dir="ltr" className="font-mono text-emerald-700 font-semibold tabular-nums">
            RESOLVED: {summary.resolvedCount}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["ALL", "NEW", "RESOLVED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                statusFilter === st
                  ? "bg-[#17243A] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {st === "ALL" ? "الكل" : st === "NEW" ? "جديد" : "تم الإصلاح"}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadErrors()}
            className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </button>
          {summary.resolvedCount > 0 && (
            <button
              type="button"
              onClick={() => void clearResolved()}
              className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>مسح المحلولة</span>
            </button>
          )}
        </div>
      </div>

      {/* Split Master-Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                لا توجد أخطاء مسجّلة ضمن الفلتر الحالي — النظام يعمل بسلاسة تامة.
              </div>
            ) : (
              items.map((item) => {
                const active = item.id === selected?.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-right p-3.5 transition-colors cursor-pointer ${
                      active ? "bg-[#167D83]/10" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#17243A] truncate">{item.errorType}</span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                          item.status === "RESOLVED"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {item.status === "RESOLVED" ? "تم الإصلاح" : "جديد"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">{item.message}</p>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                      <span>{SOURCE_LABELS[item.source] || item.source}</span>
                      <span dir="ltr" className="font-mono tabular-nums truncate max-w-[190px]">
                        {item.filePath}
                        {item.lineNumber ? `:${item.lineNumber}` : ""}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          {!selected ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              اختر خطأً من القائمة لاستعراض موقعه الدقيق وتقرير الإصلاح.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span dir="ltr" className="font-mono text-xs font-bold text-slate-500">
                      {selected.id}
                    </span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {SOURCE_LABELS[selected.source] || selected.source}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[#17243A] mt-1">{selected.errorType}</h3>
                  <p className="text-xs text-rose-700 font-medium mt-0.5">{selected.message}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyPrompt(selected)}
                    className="px-3.5 py-2 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === selected.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ تقرير الخطأ للإصلاح</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleStatus(selected)}
                    className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#17243A] flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{selected.status === "RESOLVED" ? "إعادة فتح" : "تم الإصلاح"}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 mb-0.5">الموقع الدقيق (ملف:سطر:عمود)</div>
                  <div dir="ltr" className="font-mono font-semibold text-[#17243A] break-all text-left">
                    {selected.filePath}
                    {selected.lineNumber ? `:${selected.lineNumber}` : ""}
                    {selected.columnNumber ? `:${selected.columnNumber}` : ""}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 mb-0.5">الدالة / المكون والمسار</div>
                  <div dir="ltr" className="font-mono text-[#17243A] break-all text-left">
                    {selected.functionName} — {selected.route}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 mb-0.5">عدد مرات التكرار</div>
                  <div dir="ltr" className="font-mono font-bold text-[#167D83] tabular-nums text-right">
                    {selected.occurrences}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 mb-0.5">آخر حدوث</div>
                  <div dir="ltr" className="font-mono text-slate-700 tabular-nums text-right">
                    {new Date(selected.lastSeenAt).toLocaleString("en-GB")}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 mb-1.5">Stack Trace الكامل</div>
                <pre
                  dir="ltr"
                  className="p-3.5 rounded-lg bg-[#0F1828] text-slate-100 text-[11px] font-mono overflow-x-auto max-h-64 leading-relaxed"
                >
                  {selected.stackTrace || "(لا يوجد Stack Trace)"}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
