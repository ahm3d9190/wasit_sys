/**
 * WhatsAppIncompleteRequestsTab.tsx
 * Batch 2 — Incomplete Requests tab for WhatsApp Ops Center
 * Shows requests with missing documents; auto-hides when completionPct === 100.
 */
import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, MessageCircle, RefreshCw, Search } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, INPUT_CLS } from "../ui.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";

// ── Types ────────────────────────────────────────────────────────────────────

interface IncompleteItem {
  requestId: string;
  requestCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  requestType: string;
  missingDocs: string[];
  submittedDocs: string[];
  completionPct: number;
  createdAt: string;
  handlerName: string | null;
}

interface Props {
  isAr: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  onOpenChatByPhone: (
    phone: string,
    entityId?: string | null,
    name?: string | null,
    prefill?: string,
    entityType?: "client" | "candidate"
  ) => void;
}

// ── Constants ────────────────────────────────────────────────────────────────

const DOC_LABELS_AR: Record<string, string> = {
  passport: "جواز السفر",
  visa: "التأشيرة",
  contract: "العقد",
  medical: "الفحص الطبي",
  insurance: "التأمين",
  id_card: "الهوية الوطنية",
  photo: "الصورة الشخصية",
  cv: "السيرة الذاتية",
};

// ── Component ─────────────────────────────────────────────────────────────────

export const WhatsAppIncompleteRequestsTab: React.FC<Props> = ({ isAr, onToast, onOpenChatByPhone }) => {
  const [items, setItems] = useState<IncompleteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const ar = (a: string, b: string) => (isAr ? a : b);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: IncompleteItem[] }>("/whatsapp/ops/incomplete-requests");
      setItems(res.items ?? []);
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  // ── Derived ────────────────────────────────────────────────────────────────

  const filtered = items.filter((it) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      it.requestCode.toLowerCase().includes(q) ||
      it.customerName.toLowerCase().includes(q) ||
      it.requestType.toLowerCase().includes(q)
    );
  });

  const selectedItem = items.find((i) => i.requestId === selectedId) ?? null;

  // ── Helpers ────────────────────────────────────────────────────────────────

  const docLabel = (doc: string) =>
    isAr ? (DOC_LABELS_AR[doc] ?? doc) : doc.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const handleSendMissingDocs = (item: IncompleteItem) => {
    const missingList = item.missingDocs.map(docLabel).join("، ");
    const prefill = isAr
      ? `السلام عليكم ${item.customerName}، نود تذكيركم بأن الطلب رقم ${item.requestCode} يستلزم تقديم المستندات التالية: ${missingList}. يرجى تزويدنا بها في أقرب وقت ممكن. شكراً.`
      : `Dear ${item.customerName}, we'd like to remind you that request #${item.requestCode} requires the following documents: ${missingList}. Please provide them at your earliest convenience.`;

    if (item.customerPhone) {
      onOpenChatByPhone(item.customerPhone, item.customerId, item.customerName, prefill, "client");
    } else {
      openWhatsAppStationChat({
        phone: "",
        entityId: item.customerId,
        entityType: "client",
        name: item.customerName,
        prefillText: prefill,
      });
    }
  };

  // ── Progress bar ───────────────────────────────────────────────────────────

  const ProgressBar: React.FC<{ pct: number }> = ({ pct }) => {
    const color = pct >= 75 ? "#0F766E" : pct >= 40 ? "#C9A227" : "#ef4444";
    return (
      <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden" title={`${toLatinDigits(String(Math.round(pct)))}%`}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    );
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48 gap-2 text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span>{ar("جار التحميل...", "Loading...")}</span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-4 ${isAr ? "font-arabic" : ""}`} dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-[#0F766E]" />
          <h2 className="text-base font-extrabold text-[#0F2933]">
            {ar("الطلبات غير المكتملة", "Incomplete Requests")}
          </h2>
          <span className="text-xs bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded-full">
            {toLatinDigits(String(filtered.length))}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <input
              className={`${INPUT_CLS} ps-8 w-52 text-sm`}
              placeholder={ar("بحث برقم الطلب أو العميل...", "Search by code or customer...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button className={BTN_SECONDARY} onClick={() => void load()} title={ar("تحديث", "Refresh")}>
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={`${WASIT_UI_CLASSES.card} p-10 text-center`}>
          <CheckCircle2 className="w-10 h-10 text-[#0F766E] mx-auto mb-2" />
          <p className="text-sm font-bold text-[#0F2933]">{ar("لا توجد طلبات معلّقة", "No incomplete requests")}</p>
          <p className="text-xs text-slate-500 mt-1">
            {ar("جميع الطلبات مكتملة المستندات", "All requests have complete documentation")}
          </p>
        </div>
      ) : (
        <div className={`${WASIT_UI_CLASSES.card} overflow-hidden`}>
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#0F2933] text-white">
                <th className="px-3 py-2 text-start font-bold">{ar("رقم الطلب", "Request #")}</th>
                <th className="px-3 py-2 text-start font-bold">{ar("العميل", "Customer")}</th>
                <th className="px-3 py-2 text-start font-bold">{ar("النوع", "Type")}</th>
                <th className="px-3 py-2 text-start font-bold w-32">{ar("الإنجاز", "Progress")}</th>
                <th className="px-3 py-2 text-start font-bold">{ar("مستندات ناقصة", "Missing Docs")}</th>
                <th className="px-3 py-2 text-start font-bold">{ar("المسؤول", "Handler")}</th>
                <th className="px-3 py-2 text-start font-bold">{ar("إجراءات", "Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item, idx) => (
                <tr
                  key={item.requestId}
                  className={`border-b border-[#E2E8F0] hover:bg-teal-50 transition-colors cursor-pointer
                    ${idx % 2 === 0 ? "bg-white" : "bg-slate-50"}
                    ${selectedId === item.requestId ? "ring-2 ring-inset ring-[#0F766E]" : ""}`}
                  onClick={() => setSelectedId(selectedId === item.requestId ? null : item.requestId)}
                >
                  <td className="px-3 py-2.5">
                    <EntityJumpLink
                      entityType="request"
                      entityId={item.requestId}
                      label={item.requestCode}
                      className="text-[#0F766E] font-bold hover:underline"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[#0F2933]">{item.customerName}</div>
                    {item.customerPhone && (
                      <div className="text-slate-400 text-xs" dir="ltr">{toLatinDigits(item.customerPhone)}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{item.requestType}</td>
                  <td className="px-3 py-2.5 w-32">
                    <div className="flex items-center gap-1.5">
                      <ProgressBar pct={item.completionPct} />
                      <span className="text-xs font-bold text-slate-600 whitespace-nowrap">
                        {toLatinDigits(String(Math.round(item.completionPct)))}%
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {item.missingDocs.map((doc) => (
                        <span
                          key={doc}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-xs font-semibold"
                        >
                          <AlertCircle className="w-3 h-3" />
                          {docLabel(doc)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-500">{item.handlerName ?? "—"}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        className={`${BTN_PRIMARY} text-xs py-1 px-2`}
                        title={ar("إرسال قائمة المستندات الناقصة عبر واتساب", "Send missing docs via WhatsApp")}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSendMissingDocs(item);
                        }}
                      >
                        <MessageCircle className="w-3 h-3" />
                        {ar("مراسلة", "Message")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Expanded detail panel */}
      {selectedItem && (
        <div className={`${WASIT_UI_CLASSES.card} p-4 border-l-4 border-[#C9A227]`}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-[#0F2933] text-sm">
              {ar("تفاصيل الطلب", "Request Details")} — {selectedItem.requestCode}
            </h3>
            <button className="text-slate-400 hover:text-slate-600" onClick={() => setSelectedId(null)}>✕</button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-bold text-slate-500 mb-1.5">{ar("مستندات ناقصة", "Missing Documents")}</p>
              <ul className="space-y-1">
                {selectedItem.missingDocs.map((doc) => (
                  <li key={doc} className="flex items-center gap-2 text-xs text-red-700">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                    {docLabel(doc)}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 mb-1.5">{ar("مستندات مقدّمة", "Submitted Documents")}</p>
              <ul className="space-y-1">
                {selectedItem.submittedDocs.length === 0 ? (
                  <li className="text-xs text-slate-400">{ar("لا توجد مستندات", "None submitted yet")}</li>
                ) : (
                  selectedItem.submittedDocs.map((doc) => (
                    <li key={doc} className="flex items-center gap-2 text-xs text-[#0F766E]">
                      <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                      {docLabel(doc)}
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              className={`${BTN_PRIMARY} text-xs py-1 px-3`}
              onClick={() => handleSendMissingDocs(selectedItem)}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              {ar("إرسال قائمة المستندات الناقصة عبر واتساب", "Send Missing Docs via WhatsApp")}
            </button>
            <EntityJumpLink
              entityType="request"
              entityId={selectedItem.requestId}
              label={isAr ? "فتح الطلب" : "Open Request"}
              className={`${BTN_SECONDARY} text-xs py-1 px-3 no-underline`}
            />
          </div>
        </div>
      )}
    </div>
  );
};

