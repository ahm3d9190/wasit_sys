import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, FileWarning, MessageSquare, Search, UserCheck } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";

interface CandidateFollowRow {
  id: string;
  code: string;
  fullName: string;
  phone: string | null;
  nationality: string;
  profession: string;
  status: string;
  scheduledAt: string | null;
  isUpcoming: boolean;
  requestCode: string | null;
}

type CandFilter = "ALL" | "UPCOMING_INTERVIEW" | "AVAILABLE" | "RESERVED";

export function WhatsAppCandidatesTab({
  isAr,
  onToast,
  onOpenChatByPhone,
}: {
  isAr: boolean;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onOpenChatByPhone: (
    phone: string,
    entityId?: string | null,
    name?: string | null,
    prefill?: string,
    entityType?: "client" | "candidate"
  ) => void;
}) {
  const [rows, setRows] = useState<CandidateFollowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<CandFilter>("ALL");
  const [search, setSearch] = useState("");

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ candidates: CandidateFollowRow[] }>(
        "/whatsapp/ops/candidates",
        { skipOfflineCache: true }
      );
      setRows(res.candidates || []);
    } catch (err) {
      onToast("error", (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  const filtered = useMemo(() => {
    const q = toLatinDigits(search.trim().toLowerCase());
    return rows.filter((r) => {
      if (filter === "UPCOMING_INTERVIEW" && !r.isUpcoming) return false;
      if (filter === "AVAILABLE" && r.status !== "AVAILABLE_FOR_MATCHING") return false;
      if (filter === "RESERVED" && r.status !== "RESERVED") return false;
      if (!q) return true;
      return `${r.fullName} ${r.code} ${r.nationality} ${r.profession} ${r.requestCode || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, filter, search]);

  const triggerAction = (row: CandidateFollowRow, msg: string) => {
    if (row.phone) {
      onOpenChatByPhone(row.phone, row.id, row.fullName, msg, "candidate");
    } else {
      openWhatsAppStationChat({
        phone: "",
        name: row.fullName,
        entityType: "candidate",
        entityId: row.id,
        entityCode: row.code,
        prefillText: msg,
      });
    }
  };

  if (loading) {
    return (
      <div className={WASIT_UI_CLASSES.loadingBox}>
        {isAr ? "جارٍ تحميل متابعة المرشحين..." : "Loading candidates..."}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className={`${WASIT_UI_CLASSES.card} p-3 flex flex-wrap items-center justify-between gap-2`}>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["ALL", isAr ? "الكل" : "All"],
              ["UPCOMING_INTERVIEW", isAr ? "مقابلات قادمة" : "Upcoming Interviews"],
              ["AVAILABLE", isAr ? "متاح للترشيح" : "Available"],
              ["RESERVED", isAr ? "محجوز" : "Reserved"],
            ] as Array<[CandFilter, string]>
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                filter === k ? WASIT_UI_CLASSES.pillActive : WASIT_UI_CLASSES.pillInactive
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isAr ? "بحث بالمرشح أو المهنة..." : "Search candidate..."}
            className="rounded-lg border border-[#E2E8F0] ps-8 pe-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      <div className={WASIT_UI_CLASSES.tableWrap}>
        <table className="w-full text-xs">
          <thead className={WASIT_UI_CLASSES.tableHead}>
            <tr>
              <th className="p-3 text-start">{isAr ? "المرشح" : "Candidate"}</th>
              <th className="p-3 text-start">{isAr ? "الجنسية والمهنة" : "Nationality & Role"}</th>
              <th className="p-3 text-start">{isAr ? "موعد المقابلة" : "Interview"}</th>
              <th className="p-3 text-start">{isAr ? "الحالة" : "Status"}</th>
              <th className="p-3 text-end">{isAr ? "إجراءات سريعة" : "Actions"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {filtered.map((c) => (
              <tr key={c.id} className={WASIT_UI_CLASSES.tableRow}>
                <td className="p-3">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#0F2933]">{c.fullName}</span>
                    <EntityJumpLink entityType="candidate" entityId={c.id} label={c.code} />
                  </div>
                  <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                    {toLatinDigits(c.phone || "بدون رقم")}
                  </div>
                </td>
                <td className="p-3">
                  <div className="font-semibold">{c.nationality}</div>
                  <div className="text-[11px] text-slate-500">{c.profession}</div>
                </td>
                <td className="p-3 tabular-nums">
                  {c.scheduledAt ? (
                    <span className={c.isUpcoming ? WASIT_UI_CLASSES.badgeTeal : WASIT_UI_CLASSES.badgeGold}>
                      <CalendarClock className="w-3 h-3" />
                      {toLatinDigits(new Date(c.scheduledAt).toLocaleString("en-GB"))}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="p-3">
                  <span className={WASIT_UI_CLASSES.badgeGold}>{c.status}</span>
                </td>
                <td className="p-3 text-end">
                  <div className="inline-flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        triggerAction(
                          c,
                          `مرحباً ${c.fullName}،\nنذكركم بموعد المقابلة المحدد بخصوص الطلب ${c.requestCode || c.code}. يرجى تأكيد الحضور.`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#115E59]"
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>{isAr ? "تأكيد مقابلة" : "Confirm"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerAction(
                          c,
                          `مرحباً ${c.fullName}،\nيرجى تزويدنا بالمستندات الناقصة لاستكمال ملفكم (${c.code}).`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F2933] hover:bg-amber-50"
                    >
                      <FileWarning className="w-3 h-3 text-[#C9A227]" />
                      <span>{isAr ? "طلب مستندات" : "Missing Docs"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerAction(c, "")}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-bold text-[#0F766E] hover:bg-teal-50"
                    >
                      <MessageSquare className="w-3 h-3" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-400">
                  {isAr ? "لا يوجد مرشحون مطابقون" : "No candidates found"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

