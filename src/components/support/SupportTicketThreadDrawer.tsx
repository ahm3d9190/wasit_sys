import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  Eye,
  Link2,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Send,
  UserCheck,
  X,
} from "lucide-react";
import {
  apiRequest,
  ApiError,
  downloadProtectedFile,
  fetchProtectedFileBlob,
  fileToBase64,
} from "../../lib/api.ts";
import { localizeStatus, useI18n } from "../../i18n.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  INPUT_CLS,
  Modal,
  StatusText,
  formatDateTime,
} from "../ui.tsx";
import type {
  PublicUser,
  SupportAttachmentMeta,
  SupportLinkedRecord,
  SupportLinkedRecordType,
  SupportTicket,
} from "../../shared/types.ts";
import { formatFileSize, isSupportedUploadFile, localizeLinkedType } from "./supportNavigation.ts";

export interface SupportCapabilitiesDto {
  canView: boolean;
  canCreate: boolean;
  canReply: boolean;
  canAssign: boolean;
  canClose: boolean;
  canManageGuide: boolean;
  canManageSettings: boolean;
  canReopenClosed: boolean;
}

export interface SupportStaffOption {
  id: string;
  fullName: string;
  roleLabel: string;
}

interface LinkableRecordOption {
  entityType: SupportLinkedRecordType;
  entityId: string;
  code: string;
  label: string;
  sublabel: string;
}

export function SupportTicketThreadDrawer({
  ticket,
  currentUser,
  capabilities,
  staffOptions,
  onClose,
  onTicketUpdated,
  onNavigateRecord,
  onToast,
}: {
  ticket: SupportTicket | null;
  currentUser: PublicUser;
  capabilities: SupportCapabilitiesDto;
  staffOptions: SupportStaffOption[];
  onClose: () => void;
  onTicketUpdated: (updated: SupportTicket) => void;
  onNavigateRecord: (record: SupportLinkedRecord) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const [replyText, setReplyText] = useState("");
  const [replyNextStatus, setReplyNextStatus] = useState<"" | SupportTicket["status"]>("");
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [submittingReply, setSubmittingReply] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [reopenPrompt, setReopenPrompt] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [linkQuery, setLinkQuery] = useState("");
  const [linkTypeFilter, setLinkTypeFilter] = useState<SupportLinkedRecordType | "ALL">("ALL");
  const [linkOptions, setLinkOptions] = useState<LinkableRecordOption[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    meta: SupportAttachmentMeta;
    objectUrl: string;
    contentType: string;
  } | null>(null);

  useEffect(() => {
    setReplyText("");
    setReplyNextStatus("");
    setReplyFile(null);
    setReopenPrompt(false);
    setReopenReason("");
    setShowLinkPicker(false);
  }, [ticket?.id]);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) {
        URL.revokeObjectURL(previewDoc.objectUrl);
      }
    };
  }, [previewDoc]);

  useEffect(() => {
    if (!showLinkPicker) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoadingLinks(true);
      try {
        const res = await apiRequest<{ records: LinkableRecordOption[] }>(
          `/support/linkable-records?type=${encodeURIComponent(linkTypeFilter)}&q=${encodeURIComponent(linkQuery)}`
        );
        if (active) setLinkOptions(res.records || []);
      } catch {
        // ignore search debounce errors
      } finally {
        if (active) setLoadingLinks(false);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [showLinkPicker, linkQuery, linkTypeFilter]);

  if (!ticket) return null;

  const canReplyThis = capabilities.canReply || ticket.createdByUserId === currentUser.id;
  const canEditLink =
    capabilities.canAssign || capabilities.canClose || ticket.createdByUserId === currentUser.id;
  const attachments = ticket.attachments || [];
  const replies = ticket.replies || [];

  const handlePreviewAttachment = async (meta: SupportAttachmentMeta) => {
    try {
      const { blob, contentType } = await fetchProtectedFileBlob(`/documents/${meta.id}/download?inline=1`);
      if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewDoc({ meta, objectUrl, contentType });
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر معاينة المرفق", "Failed to preview attachment")
      );
    }
  };

  const handleDownloadAttachment = async (docId: string, fileName: string) => {
    try {
      await downloadProtectedFile(`/documents/${docId}/download`, fileName);
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تحميل المرفق", "Failed to download attachment")
      );
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    setSubmittingReply(true);
    try {
      let attachment: { fileName: string; contentBase64: string } | null = null;
      if (replyFile) {
        const contentBase64 = await fileToBase64(replyFile);
        attachment = { fileName: replyFile.name, contentBase64 };
      }
      const res = await apiRequest<{ ticket: SupportTicket }>(`/support/tickets/${ticket.id}/replies`, {
        method: "POST",
        body: {
          message: replyText.trim(),
          nextStatus: replyNextStatus || undefined,
          attachment,
        },
      });
      setReplyText("");
      setReplyNextStatus("");
      setReplyFile(null);
      onTicketUpdated(res.ticket);
      onToast("success", t("تمت إضافة الرد وتحديث التذكرة", "Reply posted successfully"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إرسال الرد", "Failed to post reply"));
    } finally {
      setSubmittingReply(false);
    }
  };

  const handlePatchTicket = async (
    payload: Record<string, unknown>,
    successMsgAr: string,
    successMsgEn: string
  ) => {
    setBusyAction(true);
    try {
      const res = await apiRequest<{ ticket: SupportTicket }>(`/support/tickets/${ticket.id}`, {
        method: "PATCH",
        body: payload,
      });
      onTicketUpdated(res.ticket);
      onToast("success", t(successMsgAr, successMsgEn));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحديث التذكرة", "Failed to update ticket"));
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(ticket)}
        onClose={onClose}
        title={`${ticket.code} — ${ticket.title}`}
        subtitle={`${ticket.createdByName} · ${localizeStatus(ticket.category, lang)} · ${localizeStatus(
          ticket.priority,
          lang
        )}`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-5">
          {/* Status, Assignment & Escalation Bar */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <StatusText status={ticket.status} />
                <span className="text-xs text-slate-500">
                  {t("أنشئت:", "Created:")}{" "}
                  <span dir="ltr" className="tabular-nums font-medium text-slate-700">
                    {formatDateTime(ticket.createdAt, lang)}
                  </span>
                </span>
                {ticket.updatedAt && ticket.updatedAt !== ticket.createdAt && (
                  <span className="text-xs text-slate-500">
                    {t("آخر تحديث:", "Updated:")}{" "}
                    <span dir="ltr" className="tabular-nums font-medium text-slate-700">
                      {formatDateTime(ticket.updatedAt, lang)}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ticket.priority !== "URGENT" && ticket.status !== "RESOLVED" && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      handlePatchTicket(
                        { priority: "URGENT" },
                        "تم تصعيد التذكرة كعاجلة وإشعار إدارة المكتب",
                        "Ticket escalated to Urgent and management notified"
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{t("تصعيد كعاجلة", "Escalate to Urgent")}</span>
                  </button>
                )}
                {ticket.status === "RESOLVED" && capabilities.canReopenClosed && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setReopenPrompt((v) => !v)}
                    className={BTN_SECONDARY}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t("إعادة فتح التذكرة", "Reopen Ticket")}</span>
                  </button>
                )}
              </div>
            </div>

            {reopenPrompt && ticket.status === "RESOLVED" && (
              <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  className={INPUT_CLS}
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder={t("سبب إعادة فتح التذكرة (اختياري)...", "Reason for reopening (optional)...")}
                />
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    await handlePatchTicket(
                      { status: "IN_PROGRESS", reopenReason: reopenReason.trim() || undefined },
                      "تمت إعادة فتح التذكرة للمتابعة",
                      "Ticket reopened"
                    );
                    setReopenPrompt(false);
                    setReopenReason("");
                  }}
                  className={BTN_PRIMARY}
                >
                  {t("تأكيد الفتح", "Confirm Reopen")}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-200/80">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("إسناد التذكرة إلى موظف / مشرف", "Assign to Staff / Supervisor")}
                </label>
                {capabilities.canAssign ? (
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#167D83] shrink-0" />
                    <select
                      className={INPUT_CLS}
                      disabled={busyAction}
                      value={ticket.assignedToUserId || ""}
                      onChange={(e) =>
                        handlePatchTicket(
                          { assignedToUserId: e.target.value || null },
                          "تم تحديث المسؤول عن التذكرة",
                          "Assignee updated"
                        )
                      }
                    >
                      <option value="">{t("— غير مسندة حالياً —", "— Unassigned —")}</option>
                      {staffOptions.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.fullName} ({st.roleLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-[#17243A] py-1.5">
                    {ticket.assignedToName || t("غير مسندة حالياً", "Unassigned")}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {t("تحديث حالة المعالجة", "Ticket Workflow Status")}
                </label>
                {capabilities.canAssign || capabilities.canClose ? (
                  <select
                    className={INPUT_CLS}
                    disabled={busyAction}
                    value={ticket.status}
                    onChange={(e) => {
                      const next = e.target.value as SupportTicket["status"];
                      if (next === "RESOLVED" && !capabilities.canClose) {
                        onToast("error", t("يتطلب الإغلاق صلاحية إغلاق التذاكر", "Close permission required"));
                        return;
                      }
                      handlePatchTicket(
                        {
                          status: next,
                          resolutionNote:
                            next === "RESOLVED"
                              ? ticket.resolutionNote || t("تمت المعالجة والإغلاق من قبل الإدارة", "Resolved by management")
                              : ticket.resolutionNote,
                        },
                        "تم تحديث حالة التذكرة",
                        "Ticket status updated"
                      );
                    }}
                  >
                    <option value="OPEN">{localizeStatus("OPEN", lang)}</option>
                    <option value="IN_PROGRESS">{localizeStatus("IN_PROGRESS", lang)}</option>
                    <option value="AWAITING_STAFF_REPLY">{localizeStatus("AWAITING_STAFF_REPLY", lang)}</option>
                    {capabilities.canClose && <option value="RESOLVED">{localizeStatus("RESOLVED", lang)}</option>}
                  </select>
                ) : (
                  <div className="text-xs font-semibold text-[#17243A] py-1.5">
                    {localizeStatus(ticket.status, lang)}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Linked System Record */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#17243A]">
                <Link2 className="w-4 h-4 text-[#167D83]" />
                <span>{t("السجل المرتبط بالنظام", "Linked System Record")}</span>
              </div>
              {canEditLink && (
                <button
                  type="button"
                  onClick={() => setShowLinkPicker((v) => !v)}
                  className="text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
                >
                  {ticket.linkedRecord ? t("تغيير الربط", "Change Link") : t("ربط بسجل", "Link Record")}
                </button>
              )}
            </div>

            {ticket.linkedRecord ? (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] border border-slate-200 rounded-lg px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {localizeLinkedType(ticket.linkedRecord.entityType, lang)}
                  </div>
                  <div className="text-xs font-bold text-[#17243A] truncate">
                    <span dir="ltr" className="font-mono text-[#167D83] tabular-nums me-1.5">
                      {ticket.linkedRecord.code}
                    </span>
                    {ticket.linkedRecord.label.replace(`${ticket.linkedRecord.code} — `, "")}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateRecord(ticket.linkedRecord!);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white shadow-sm transition-all duration-150 cursor-pointer"
                  >
                    <span>{t("انتقال مباشر للسجل", "Open Record")}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  {canEditLink && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        handlePatchTicket(
                          { linkedRecord: null },
                          "تم فك ارتباط السجل عن التذكرة",
                          "Record unlinked"
                        )
                      }
                      className="text-xs text-slate-500 hover:text-rose-700 px-1.5 py-1 cursor-pointer"
                      title={t("فك الارتباط", "Unlink")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {t("لا يوجد سجل نظام مرتبط بهذه التذكرة حالياً.", "No system record linked to this ticket yet.")}
              </p>
            )}

            {showLinkPicker && canEditLink && (
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    className={INPUT_CLS}
                    value={linkTypeFilter}
                    onChange={(e) => setLinkTypeFilter(e.target.value as SupportLinkedRecordType | "ALL")}
                  >
                    <option value="ALL">{t("كل السجلات", "All Record Types")}</option>
                    <option value="REQUEST">{t("طلبات الاستقدام (REQ)", "Requests (REQ)")}</option>
                    <option value="INVOICE">{t("الفواتير (INV)", "Invoices (INV)")}</option>
                    <option value="QUOTE">{t("عروض الأسعار (QUO)", "Quotes (QUO)")}</option>
                    <option value="CANDIDATE">{t("المرشحون (CND)", "Candidates (CND)")}</option>
                    <option value="CUSTOMER">{t("العملاء (CUS)", "Customers (CUS)")}</option>
                    <option value="OFFER">{t("العروض (OFF)", "Offers (OFF)")}</option>
                    <option value="PROCEDURE">{t("الإجراءات الخارجية (EXT)", "Procedures (EXT)")}</option>
                  </select>
                  <input
                    type="text"
                    className={`${INPUT_CLS} sm:col-span-2`}
                    value={linkQuery}
                    onChange={(e) => setLinkQuery(e.target.value)}
                    placeholder={t("ابحث برقم السجل أو الاسم...", "Search by code or name...")}
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200 rounded-lg">
                  {loadingLinks ? (
                    <div className="p-3 text-xs text-slate-500 text-center">{t("جارٍ البحث...", "Searching...")}</div>
                  ) : linkOptions.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500 text-center">
                      {t("لا توجد نتائج مطابقة", "No matching records")}
                    </div>
                  ) : (
                    linkOptions.map((opt) => (
                      <button
                        key={`${opt.entityType}-${opt.entityId}`}
                        type="button"
                        disabled={busyAction}
                        onClick={async () => {
                          await handlePatchTicket(
                            { linkedRecord: { entityType: opt.entityType, entityId: opt.entityId } },
                            `تم ربط التذكرة بالسجل ${opt.code}`,
                            `Linked ticket to ${opt.code}`
                          );
                          setShowLinkPicker(false);
                        }}
                        className="w-full text-start px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#17243A] truncate">{opt.label}</div>
                          <div className="text-[11px] text-slate-500 truncate">{opt.sublabel}</div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#167D83] shrink-0">
                          {localizeLinkedType(opt.entityType, lang)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Original Ticket Description & Protected Attachments */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-bold text-[#17243A]">
              {t("وصف التذكرة الأساسي", "Original Description")}
            </div>
            <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">{ticket.description}</p>
            {ticket.resolutionNote && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                <span className="font-bold me-1">{t("ملاحظة المعالجة:", "Resolution Note:")}</span>
                {ticket.resolutionNote}
              </div>
            )}

            {attachments.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Paperclip className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{t(`المرفقات المحمية (${attachments.length})`, `Protected Attachments (${attachments.length})`)}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#17243A] truncate">{att.fileName}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums" dir="ltr">
                          {formatFileSize(att.sizeBytes)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePreviewAttachment(att)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-[#167D83] bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t("معاينة", "Preview")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(att.id, att.fileName)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-[#17243A] bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Threaded Replies */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#17243A]">
              <MessageSquare className="w-4 h-4 text-[#167D83]" />
              <span>
                {t(
                  `سجل الردود والمتابعة داخل التذكرة (${replies.length})`,
                  `Ticket Conversation Thread (${replies.length})`
                )}
              </span>
            </div>

            {replies.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-500 text-center">
                {t("لا توجد ردود مسجلة بعد — أضف أول رد متابعة أدناه.", "No replies yet — post the first update below.")}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pe-1">
                {replies.map((rep) => {
                  const boxCls = rep.isEscalation
                    ? "bg-rose-50/70 border-rose-200"
                    : rep.isStatusChange
                    ? "bg-amber-50/60 border-amber-200"
                    : rep.authorUserId === currentUser.id
                    ? "bg-[#F0F8F8] border-[#167D83]/25"
                    : "bg-white border-slate-200";
                  return (
                    <div key={rep.id} className={`border rounded-xl p-3 space-y-1.5 ${boxCls}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#17243A]">{rep.authorName}</span>
                          <span className="text-slate-500">· {rep.authorRoleLabel}</span>
                        </div>
                        <span dir="ltr" className="text-slate-500 tabular-nums">
                          {formatDateTime(rep.createdAt, lang)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">{rep.message}</p>
                      {rep.attachmentDocumentId && rep.attachmentFileName && (
                        <div className="pt-1 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handlePreviewAttachment({
                                id: rep.attachmentDocumentId!,
                                fileName: rep.attachmentFileName!,
                                mimeType: rep.attachmentMimeType || "application/octet-stream",
                                sizeBytes: rep.attachmentSizeBytes || 0,
                                uploadedByUserId: rep.authorUserId,
                                createdAt: rep.createdAt,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-[#167D83] hover:bg-slate-50 cursor-pointer"
                          >
                            <Paperclip className="w-3 h-3" />
                            <span>{rep.attachmentFileName}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDownloadAttachment(rep.attachmentDocumentId!, rep.attachmentFileName!)
                            }
                            className="text-[11px] font-semibold text-slate-600 hover:underline cursor-pointer"
                          >
                            {t("تنزيل", "Download")}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Reply Composer */}
          {canReplyThis && (
            <form onSubmit={handleSendReply} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
              <div className="text-xs font-bold text-[#17243A]">{t("إضافة رد ومتابعة", "Post Reply / Follow-Up")}</div>
              <textarea
                rows={3}
                required
                minLength={2}
                className={INPUT_CLS}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t("اكتب الرد أو تفاصيل الإجراء المنفذ...", "Write your reply or resolution update...")}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#17243A] hover:bg-slate-100 cursor-pointer">
                    <Paperclip className="w-3.5 h-3.5 text-[#167D83]" />
                    <span>
                      {replyFile ? replyFile.name : t("إرفاق لقطة شاشة أو PDF", "Attach Screenshot / PDF")}
                    </span>
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (!file) {
                          setReplyFile(null);
                          return;
                        }
                        const check = isSupportedUploadFile(file);
                        if (!check.ok) {
                          onToast("error", lang === "ar" ? check.errorAr! : check.errorEn!);
                          e.target.value = "";
                          return;
                        }
                        setReplyFile(file);
                      }}
                    />
                  </label>
                  {replyFile && (
                    <button
                      type="button"
                      onClick={() => setReplyFile(null)}
                      className="text-xs text-rose-700 hover:underline cursor-pointer"
                    >
                      {t("إزالة", "Clear")}
                    </button>
                  )}

                  {(capabilities.canAssign || capabilities.canClose) && (
                    <select
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#17243A]"
                      value={replyNextStatus}
                      onChange={(e) => setReplyNextStatus(e.target.value as "" | SupportTicket["status"])}
                    >
                      <option value="">{t("تحديث الحالة مع الرد (تلقائي)", "Status with reply (Auto)")}</option>
                      <option value="IN_PROGRESS">{localizeStatus("IN_PROGRESS", lang)}</option>
                      <option value="AWAITING_STAFF_REPLY">{localizeStatus("AWAITING_STAFF_REPLY", lang)}</option>
                      {capabilities.canClose && (
                        <option value="RESOLVED">{t("إغلاق كمحلولة", "Mark Resolved")}</option>
                      )}
                    </select>
                  )}
                </div>

                <button type="submit" disabled={submittingReply} className={BTN_TEAL}>
                  <Send className="w-3.5 h-3.5" />
                  <span>{submittingReply ? t("جارٍ الإرسال...", "Sending...") : t("إرسال الرد", "Send Reply")}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* Attachment Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => {
          if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
          setPreviewDoc(null);
        }}
        title={previewDoc?.meta.fileName || ""}
        maxWidth="max-w-3xl"
      >
        {previewDoc && (
          <div className="space-y-3">
            {previewDoc.contentType.includes("pdf") ? (
              <iframe
                title={previewDoc.meta.fileName}
                src={previewDoc.objectUrl}
                className="w-full h-[65vh] border border-slate-200 rounded-lg"
              />
            ) : (
              <div className="flex justify-center bg-slate-50 border border-slate-200 rounded-lg p-3">
                <img
                  src={previewDoc.objectUrl}
                  alt={previewDoc.meta.fileName}
                  className="max-h-[65vh] w-auto object-contain rounded"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleDownloadAttachment(previewDoc.meta.id, previewDoc.meta.fileName)}
                className={BTN_TEAL}
              >
                <Download className="w-4 h-4" />
                <span>{t("تحميل الملف", "Download File")}</span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
