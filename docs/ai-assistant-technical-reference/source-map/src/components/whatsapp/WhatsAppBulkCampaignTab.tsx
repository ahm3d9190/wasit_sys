/**
 * WhatsAppBulkCampaignTab.tsx
 * Phase 6 — Controlled Bulk Messaging with Opt-Out filtering,
 * duplicate detection, rate-limit protection, and final confirmation modal.
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Megaphone,
  Play,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import type { WhatsAppBulkCampaign, WhatsAppTemplate } from "../../shared/types.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal } from "../ui.tsx";

interface Props {
  isAr: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  accounts: Array<{ id: string; label: string; status: string }>;
  templates: WhatsAppTemplate[];
}

type SegmentType =
  | "customers"
  | "debtors"
  | "candidates"
  | "upcoming_interviews"
  | "incomplete_requests"
  | "manual";

interface PreviewRecipient {
  phone: string;
  normalized: string;
  displayName: string;
  entityType: "client" | "candidate";
  optedOut: boolean;
}

interface PreviewResponse {
  totalResolved: number;
  eligibleCount: number;
  optOutSkippedCount: number;
  samplePreview: string;
  recipients: PreviewRecipient[];
}

export const WhatsAppBulkCampaignTab: React.FC<Props> = ({
  isAr,
  onToast,
  accounts,
  templates,
}) => {
  const ar = (a: string, b: string) => (isAr ? a : b);

  const [campaigns, setCampaigns] = useState<WhatsAppBulkCampaign[]>([]);
  const [canDispatch, setCanDispatch] = useState(false);
  const [loading, setLoading] = useState(true);

  // Builder state
  const [nameAr, setNameAr] = useState("");
  const [recipientType, setRecipientType] = useState<SegmentType>("customers");
  const [manualPhonesText, setManualPhonesText] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [customBody, setCustomBody] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState(accounts[0]?.id || "wa-main-01");

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ campaigns: WhatsAppBulkCampaign[]; canDispatch: boolean }>(
        "/whatsapp/ops/bulk-campaigns"
      );
      setCampaigns(res.campaigns || []);
      setCanDispatch(Boolean(res.canDispatch));
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const handleSelectTemplate = (tmplId: string) => {
    setSelectedTemplateId(tmplId);
    const tmpl = templates.find((t) => t.id === tmplId);
    if (tmpl) {
      setCustomBody(tmpl.body);
    }
  };

  const manualPhones = manualPhonesText
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const handlePreview = async () => {
    setPreviewing(true);
    try {
      const res = await apiRequest<PreviewResponse>("/whatsapp/ops/bulk-campaigns/preview", {
        method: "POST",
        body: { recipientType, manualPhones, customBody },
      });
      setPreview(res);
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setPreviewing(false);
    }
  };

  const handleCreateAndExecute = async () => {
    if (!nameAr.trim() || !customBody.trim()) {
      onToast("error", ar("يرجى إدخال اسم الحملة ونص الرسالة", "Campaign name and message body are required"));
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiRequest<{
        campaign: WhatsAppBulkCampaign;
        eligibleCount: number;
        optOutSkippedCount: number;
      }>("/whatsapp/ops/bulk-campaigns", {
        method: "POST",
        body: {
          nameAr: nameAr.trim(),
          templateId: selectedTemplateId || null,
          customBody: customBody.trim(),
          recipientType,
          manualPhones,
        },
      });
      setConfirmOpen(false);
      setExecutingId(created.campaign.id);
      const execRes = await apiRequest<{ campaign: WhatsAppBulkCampaign }>(
        `/whatsapp/ops/bulk-campaigns/${created.campaign.id}/execute`,
        {
          method: "POST",
          body: { confirmed: true, accountId: selectedAccountId },
        }
      );
      onToast(
        "success",
        ar(
          `تم تنفيذ الحملة: أُرسل ${toLatinDigits(String(execRes.campaign.sentCount))}، تعذّر ${toLatinDigits(String(execRes.campaign.failedCount))}، مستبعد Opt-Out ${toLatinDigits(String(execRes.campaign.optOutSkippedCount))}`,
          `Campaign executed: ${execRes.campaign.sentCount} sent, ${execRes.campaign.failedCount} failed`
        )
      );
      setNameAr("");
      setCustomBody("");
      setPreview(null);
      await loadCampaigns();
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setSubmitting(false);
      setExecutingId(null);
    }
  };

  const handleExecuteDraft = async (camp: WhatsAppBulkCampaign) => {
    setExecutingId(camp.id);
    try {
      const res = await apiRequest<{ campaign: WhatsAppBulkCampaign }>(
        `/whatsapp/ops/bulk-campaigns/${camp.id}/execute`,
        {
          method: "POST",
          body: { confirmed: true, accountId: selectedAccountId },
        }
      );
      onToast(
        "success",
        ar(
          `تم إرسال ${toLatinDigits(String(res.campaign.sentCount))} رسالة`,
          `Sent ${res.campaign.sentCount} messages`
        )
      );
      await loadCampaigns();
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setExecutingId(null);
    }
  };

  const segments: Array<{ key: SegmentType; labelAr: string; labelEn: string }> = [
    { key: "customers", labelAr: "العملاء", labelEn: "Customers" },
    { key: "debtors", labelAr: "المديونون", labelEn: "Debtors" },
    { key: "candidates", labelAr: "المرشحون", labelEn: "Candidates" },
    { key: "upcoming_interviews", labelAr: "المقابلات القادمة", labelEn: "Upcoming Interviews" },
    { key: "incomplete_requests", labelAr: "الطلبات غير المكتملة", labelEn: "Incomplete Requests" },
    { key: "manual", labelAr: "أرقام يدوية", labelEn: "Manual Numbers" },
  ];

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-[#0F766E]" />
          <h2 className="text-base font-extrabold text-[#0F2933]">
            {ar("الإرسال الجماعي المنضبط", "Controlled Bulk Messaging")}
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] bg-teal-50 text-[#0F766E] border border-[#0F766E]/20 font-bold px-2 py-0.5 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            {ar("ترشيح Opt-Out إلزامي + حدود معدل", "Mandatory Opt-Out & Rate-Limit")}
          </span>
        </div>
        <button className={BTN_SECONDARY} onClick={() => void loadCampaigns()}>
          <RefreshCw className="w-3.5 h-3.5" />
          {ar("تحديث", "Refresh")}
        </button>
      </div>

      {!canDispatch && (
        <div className={`${WASIT_UI_CLASSES.card} p-4 border-s-4 border-amber-500 bg-amber-50/70 text-xs text-amber-900 flex items-center gap-2`}>
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            {ar(
              "تنفيذ الحملات الجماعية مقصور على المالك والمدير العام فقط؛ يمكنك معاينة الشرائح دون إرسال.",
              "Dispatching bulk campaigns is restricted to Owner & General Manager."
            )}
          </span>
        </div>
      )}

      {/* Campaign Builder */}
      <div className={`${WASIT_UI_CLASSES.card} p-4 space-y-4`}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1">{ar("اسم الحملة *", "Campaign Name *")}</label>
            <input
              className={INPUT_CLS}
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              placeholder={ar("مثال: تذكير مواعيد الأسبوع", "e.g. Weekly Interview Reminder")}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{ar("فئة المستلمين", "Target Segment")}</label>
            <select
              className={INPUT_CLS}
              value={recipientType}
              onChange={(e) => {
                setRecipientType(e.target.value as SegmentType);
                setPreview(null);
              }}
            >
              {segments.map((s) => (
                <option key={s.key} value={s.key}>
                  {isAr ? s.labelAr : s.labelEn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{ar("حساب الإرسال", "Sending Account")}</label>
            <select
              className={INPUT_CLS}
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.status})
                </option>
              ))}
            </select>
          </div>
        </div>

        {recipientType === "manual" && (
          <div>
            <label className="block text-xs font-bold mb-1">
              {ar("أرقام الجوال (سطر لكل رقم أو مفصولة بفاصلة)", "Phone numbers (one per line or comma-separated)")}
            </label>
            <textarea
              className={`${INPUT_CLS} h-20 font-mono text-xs`}
              dir="ltr"
              value={manualPhonesText}
              onChange={(e) => setManualPhonesText(toLatinDigits(e.target.value))}
              placeholder="0551234567&#10;966501234567"
            />
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1">{ar("اختيار قالب ذكي (اختياري)", "Smart Template (Optional)")}</label>
            <select
              className={INPUT_CLS}
              value={selectedTemplateId}
              onChange={(e) => handleSelectTemplate(e.target.value)}
            >
              <option value="">{ar("— رسالة مخصصة —", "— Custom Message —")}</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {isAr ? t.nameAr : t.nameEn}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="button"
              className={BTN_SECONDARY}
              onClick={() => void handlePreview()}
              disabled={previewing}
            >
              <Users className="w-3.5 h-3.5" />
              {previewing ? ar("جارٍ الفحص...", "Checking...") : ar("فحص المستلمين وOpt-Out", "Preview & Filter Opt-Out")}
            </button>
            {canDispatch && (
              <button
                type="button"
                className={BTN_TEAL}
                onClick={() => {
                  if (!preview) {
                    void handlePreview();
                  }
                  setConfirmOpen(true);
                }}
                disabled={!nameAr.trim() || !customBody.trim() || submitting}
              >
                <Play className="w-3.5 h-3.5" />
                {ar("اعتماد وإرسال الحملة", "Approve & Dispatch")}
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold mb-1">{ar("نص الرسالة *", "Message Body *")}</label>
          <textarea
            className={`${INPUT_CLS} h-24 resize-none`}
            value={customBody}
            onChange={(e) => setCustomBody(e.target.value)}
            placeholder={ar("اكتب نص الحملة هنا... يمكنك استخدام {customer_name}", "Write campaign message...")}
          />
        </div>

        {/* Preview Summary */}
        {preview && (
          <div className="rounded-xl border border-[#E2E8F0] bg-slate-50 p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              <span className="text-[#0F2933]">
                {ar("إجمالي الأرقام الفريدة:", "Unique Numbers:")} {toLatinDigits(String(preview.totalResolved))}
              </span>
              <span className="text-[#0F766E]">
                {ar("المؤهلون للإرسال:", "Eligible:")} {toLatinDigits(String(preview.eligibleCount))}
              </span>
              <span className="text-red-600">
                {ar("مستبعد Opt-Out:", "Opt-Out Skipped:")} {toLatinDigits(String(preview.optOutSkippedCount))}
              </span>
            </div>
            {preview.samplePreview && (
              <div className="text-xs bg-white border border-[#E2E8F0] rounded-lg p-2.5 text-slate-700">
                <span className="font-bold text-[#0F766E]">{ar("معاينة عينة: ", "Sample: ")}</span>
                {preview.samplePreview}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Campaign History */}
      <div className={`${WASIT_UI_CLASSES.card} overflow-hidden`}>
        <div className="px-4 py-2.5 border-b border-[#E2E8F0] bg-slate-50 flex items-center justify-between">
          <span className="text-xs font-extrabold text-[#0F2933]">
            {ar("سجل الحملات الجماعية", "Bulk Campaigns Audit Log")}
          </span>
          <span className="text-[11px] text-slate-500">{toLatinDigits(String(campaigns.length))}</span>
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">{ar("جار التحميل...", "Loading...")}</div>
        ) : campaigns.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            {ar("لا توجد حملات مسجلة بعد", "No bulk campaigns yet")}
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#0F2933] text-white">
                <th className="px-3 py-2 text-start">{ar("الحملة", "Campaign")}</th>
                <th className="px-3 py-2 text-start">{ar("الفئة", "Segment")}</th>
                <th className="px-3 py-2 text-center">{ar("المستهدفون", "Targets")}</th>
                <th className="px-3 py-2 text-center">{ar("أُرسل", "Sent")}</th>
                <th className="px-3 py-2 text-center">{ar("تعذّر", "Failed")}</th>
                <th className="px-3 py-2 text-center">Opt-Out</th>
                <th className="px-3 py-2 text-center">{ar("الحالة", "Status")}</th>
                <th className="px-3 py-2 text-end">{ar("إجراء", "Action")}</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id} className="border-b border-[#E2E8F0] hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-bold text-[#0F2933]">{c.nameAr}</td>
                  <td className="px-3 py-2.5 text-slate-600">{c.recipientType}</td>
                  <td className="px-3 py-2.5 text-center font-mono">{toLatinDigits(String(c.recipientPhones.length))}</td>
                  <td className="px-3 py-2.5 text-center font-bold text-[#0F766E]">{toLatinDigits(String(c.sentCount))}</td>
                  <td className="px-3 py-2.5 text-center font-bold text-red-600">{toLatinDigits(String(c.failedCount))}</td>
                  <td className="px-3 py-2.5 text-center text-amber-700">{toLatinDigits(String(c.optOutSkippedCount))}</td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                      {c.status === "COMPLETED" && <CheckCircle2 className="w-3 h-3 text-[#0F766E]" />}
                      {c.status === "FAILED" && <XCircle className="w-3 h-3 text-red-600" />}
                      {c.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    {c.status === "DRAFT" && canDispatch && (
                      <button
                        className={`${BTN_PRIMARY} py-1 px-2.5 text-[11px]`}
                        disabled={executingId === c.id}
                        onClick={() => void handleExecuteDraft(c)}
                      >
                        {executingId === c.id ? ar("جار الإرسال...", "Sending...") : ar("تشغيل", "Dispatch")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Final Confirmation Modal */}
      {confirmOpen && (
        <Modal
          open={confirmOpen}
          title={ar("تأكيد إطلاق الحملة الجماعية", "Confirm Bulk Campaign Dispatch")}
          onClose={() => setConfirmOpen(false)}
        >
          <div className="space-y-3 text-xs" dir={isAr ? "rtl" : "ltr"}>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
              <p className="font-bold">{ar("مراجعة نهائية قبل الإرسال الفعلي:", "Final pre-dispatch review:")}</p>
              <p>
                • {ar("الحملة:", "Campaign:")} <strong>{nameAr}</strong>
              </p>
              <p>
                • {ar("عدد المستلمين المؤهلين:", "Eligible recipients:")}{" "}
                <strong>{toLatinDigits(String(preview?.eligibleCount ?? 0))}</strong>
              </p>
              <p>
                • {ar("مستبعدون بسبب Opt-Out:", "Opt-Out excluded:")}{" "}
                <strong>{toLatinDigits(String(preview?.optOutSkippedCount ?? 0))}</strong>
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-[#E2E8F0] whitespace-pre-wrap">
              {preview?.samplePreview || customBody}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => setConfirmOpen(false)}>
                {ar("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                className={BTN_TEAL}
                disabled={submitting}
                onClick={() => void handleCreateAndExecute()}
              >
                {submitting ? ar("جار الإرسال...", "Dispatching...") : ar("تأكيد الإرسال الآن", "Confirm & Send Now")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

