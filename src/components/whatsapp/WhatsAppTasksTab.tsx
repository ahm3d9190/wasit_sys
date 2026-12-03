/**
 * WhatsAppTasksTab.tsx
 * Batch 2 — Follow-ups & Tasks tab for WhatsApp Ops Center
 * Full task lifecycle: PENDING → IN_PROGRESS → COMPLETED / OVERDUE / CANCELLED
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LatinDateInput } from "../ui/LatinDateTimeInput.tsx";
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Clock,
  ListTodo,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  User,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { toLatinDigits } from "../../shared/latinDigits.ts";
import { WASIT_UI_CLASSES } from "../../styles/designTokens.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, INPUT_CLS, Modal } from "../ui.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";

// ── Types ────────────────────────────────────────────────────────────────────

type TaskStatus = "PENDING" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE" | "CANCELLED";

interface TaskRecord {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  dueDate: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  relatedEntityName: string | null;
  chatId: string | null;
  createdAt: string;
  completedAt: string | null;
}

type FilterKey = "today" | "upcoming" | "overdue" | "mine" | "all" | "completed";

interface Props {
  isAr: boolean;
  onToast: (type: "success" | "error" | "info", msg: string) => void;
  currentUserId?: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<TaskStatus, { label: string; labelAr: string; color: string; icon: React.FC<{ className?: string }> }> = {
  PENDING: { label: "Pending", labelAr: "معلّق", color: "bg-slate-100 text-slate-700", icon: Circle },
  IN_PROGRESS: { label: "In Progress", labelAr: "جارٍ", color: "bg-blue-100 text-blue-700", icon: Loader2 },
  COMPLETED: { label: "Completed", labelAr: "مكتمل", color: "bg-teal-100 text-[#0F766E]", icon: CheckCircle2 },
  OVERDUE: { label: "Overdue", labelAr: "متأخر", color: "bg-red-100 text-red-700", icon: AlertCircle },
  CANCELLED: { label: "Cancelled", labelAr: "ملغى", color: "bg-slate-100 text-slate-400 line-through", icon: X },
};

const PRIORITY_CONFIG: Record<string, { label: string; labelAr: string; color: string }> = {
  LOW: { label: "Low", labelAr: "منخفضة", color: "text-slate-400" },
  NORMAL: { label: "Normal", labelAr: "عادية", color: "text-slate-600" },
  HIGH: { label: "High", labelAr: "مرتفعة", color: "text-amber-600" },
  URGENT: { label: "Urgent", labelAr: "عاجلة", color: "text-red-600 font-bold" },
};

const FILTER_TABS: { key: FilterKey; labelAr: string; labelEn: string }[] = [
  { key: "today", labelAr: "اليوم", labelEn: "Today" },
  { key: "upcoming", labelAr: "القادمة", labelEn: "Upcoming" },
  { key: "overdue", labelAr: "المتأخرة", labelEn: "Overdue" },
  { key: "mine", labelAr: "مهامي", labelEn: "Mine" },
  { key: "all", labelAr: "الكل", labelEn: "All" },
  { key: "completed", labelAr: "المكتملة", labelEn: "Completed" },
];

// ── Date helpers ──────────────────────────────────────────────────────────────

const isToday = (d: string) => {
  const t = new Date(d);
  const n = new Date();
  return t.getFullYear() === n.getFullYear() && t.getMonth() === n.getMonth() && t.getDate() === n.getDate();
};
const isFuture = (d: string) => new Date(d) > new Date();
const isPast = (d: string) => new Date(d) < new Date();

const fmtDate = (d: string | null, isAr: boolean) => {
  if (!d) return "—";
  const date = new Date(d);
  const str = date.toLocaleDateString(isAr ? "ar-SA" : "en-GB", { day: "2-digit", month: "short", year: "numeric" });
  return toLatinDigits(str);
};

// ── Empty create form ─────────────────────────────────────────────────────────

const EMPTY_FORM = {
  title: "",
  description: "",
  dueDate: "",
  priority: "NORMAL" as TaskRecord["priority"],
};

// ── Component ─────────────────────────────────────────────────────────────────

export const WhatsAppTasksTab: React.FC<Props> = ({ isAr, onToast, currentUserId }) => {
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>("today");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editTask, setEditTask] = useState<TaskRecord | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [submitting, setSubmitting] = useState(false);

  const ar = (a: string, b: string) => (isAr ? a : b);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ tasks: TaskRecord[] }>("/whatsapp/ops/tasks");
      setTasks(res.tasks ?? []);
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => { void load(); }, [load]);

  // ── Filter logic ───────────────────────────────────────────────────────────

  const filtered = useMemo(() => {
    let list = tasks;

    switch (filter) {
      case "today":
        list = list.filter((t) => t.dueDate && isToday(t.dueDate) && t.status !== "COMPLETED" && t.status !== "CANCELLED");
        break;
      case "upcoming":
        list = list.filter((t) => t.dueDate && isFuture(t.dueDate) && !isToday(t.dueDate) && t.status !== "COMPLETED" && t.status !== "CANCELLED");
        break;
      case "overdue":
        list = list.filter((t) => t.status === "OVERDUE" || (t.dueDate && isPast(t.dueDate) && t.status !== "COMPLETED" && t.status !== "CANCELLED"));
        break;
      case "mine":
        list = list.filter((t) => t.assignedToId === currentUserId && t.status !== "COMPLETED" && t.status !== "CANCELLED");
        break;
      case "completed":
        list = list.filter((t) => t.status === "COMPLETED");
        break;
      case "all":
      default:
        list = list.filter((t) => t.status !== "CANCELLED");
        break;
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.description ?? "").toLowerCase().includes(q) ||
          (t.assignedToName ?? "").toLowerCase().includes(q) ||
          (t.relatedEntityName ?? "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [tasks, filter, search, currentUserId]);

  // ── Status update ──────────────────────────────────────────────────────────

  const updateStatus = async (taskId: string, status: TaskStatus) => {
    try {
      await apiRequest(`/whatsapp/ops/tasks`, {
        method: "PATCH",
        body: { id: taskId, status },
      });
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
      onToast("success", ar("تم تحديث حالة المهمة", "Task status updated"));
    } catch (e) {
      onToast("error", (e as Error).message);
    }
  };

  // ── Create / Edit ──────────────────────────────────────────────────────────

  const openCreate = () => { setForm({ ...EMPTY_FORM }); setCreateOpen(true); };
  const openEdit = (task: TaskRecord) => {
    setEditTask(task);
    setForm({
      title: task.title,
      description: task.description ?? "",
      dueDate: task.dueDate ? task.dueDate.substring(0, 10) : "",
      priority: task.priority,
    });
    setCreateOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSubmitting(true);
    try {
      if (editTask) {
        await apiRequest(`/whatsapp/ops/tasks`, {
          method: "PATCH",
          body: { id: editTask.id, title: form.title, description: form.description || null, dueDate: form.dueDate || null, priority: form.priority },
        });
        onToast("success", ar("تم تحديث المهمة", "Task updated"));
      } else {
        await apiRequest(`/whatsapp/ops/tasks`, {
          method: "POST",
          body: { title: form.title, description: form.description || null, dueDate: form.dueDate || null, priority: form.priority },
        });
        onToast("success", ar("تم إنشاء المهمة", "Task created"));
      }
      setCreateOpen(false);
      setEditTask(null);
      void load();
    } catch (e) {
      onToast("error", (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // ── Next status options ────────────────────────────────────────────────────

  const nextStatuses = (s: TaskStatus): TaskStatus[] => {
    switch (s) {
      case "PENDING": return ["IN_PROGRESS", "CANCELLED"];
      case "IN_PROGRESS": return ["COMPLETED", "PENDING", "CANCELLED"];
      case "OVERDUE": return ["IN_PROGRESS", "COMPLETED", "CANCELLED"];
      default: return [];
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className={`flex flex-col gap-4 ${isAr ? "font-arabic" : ""}`} dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <ListTodo className="w-5 h-5 text-[#0F766E]" />
          <h2 className="text-base font-extrabold text-[#0F2933]">{ar("المتابعات والمهام", "Follow-ups & Tasks")}</h2>
          <span className="text-xs bg-blue-100 text-blue-700 font-bold px-2 py-0.5 rounded-full">
            {toLatinDigits(String(filtered.length))}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <input
              className={`${INPUT_CLS} ps-8 w-48 text-sm`}
              placeholder={ar("بحث بعنوان المهمة...", "Search tasks...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button className={BTN_SECONDARY} onClick={() => void load()}><RefreshCw className="w-3.5 h-3.5" /></button>
          <button className={BTN_PRIMARY} onClick={openCreate}>
            <Plus className="w-3.5 h-3.5" />
            {ar("مهمة جديدة", "New Task")}
          </button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 flex-wrap">
        {FILTER_TABS.map((ft) => {
          const count = tasks.filter((t) => {
            switch (ft.key) {
              case "today": return t.dueDate && isToday(t.dueDate) && t.status !== "COMPLETED" && t.status !== "CANCELLED";
              case "overdue": return t.status === "OVERDUE" || (t.dueDate && isPast(t.dueDate) && t.status !== "COMPLETED" && t.status !== "CANCELLED");
              case "mine": return t.assignedToId === currentUserId && t.status !== "COMPLETED" && t.status !== "CANCELLED";
              case "completed": return t.status === "COMPLETED";
              default: return t.status !== "CANCELLED";
            }
          }).length;
          return (
            <button
              key={ft.key}
              className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors
                ${filter === ft.key
                  ? "bg-[#0F766E] text-white border-[#0F766E]"
                  : "bg-white text-slate-600 border-[#E2E8F0] hover:border-[#0F766E] hover:text-[#0F766E]"
                }`}
              onClick={() => setFilter(ft.key)}
            >
              {isAr ? ft.labelAr : ft.labelEn}
              {count > 0 && (
                <span className={`ms-1 px-1.5 py-0 rounded-full text-xs ${filter === ft.key ? "bg-white/20" : "bg-slate-100"}`}>
                  {toLatinDigits(String(count))}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tasks list */}
      {loading ? (
        <div className="flex items-center justify-center h-32 gap-2 text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin" />{ar("جار التحميل...", "Loading...")}
        </div>
      ) : filtered.length === 0 ? (
        <div className={`${WASIT_UI_CLASSES.card} p-10 text-center`}>
          <ListTodo className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-500">{ar("لا توجد مهام في هذا القسم", "No tasks in this section")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((task) => {
            const sc = STATUS_CONFIG[task.status];
            const pc = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.NORMAL;
            const StatusIcon = sc.icon;
            const isOverdue = task.dueDate && isPast(task.dueDate) && task.status !== "COMPLETED" && task.status !== "CANCELLED";

            return (
              <div
                key={task.id}
                className={`${WASIT_UI_CLASSES.card} p-3 flex items-start gap-3 hover:shadow-md transition-shadow
                  ${isOverdue ? "border-s-4 border-red-400" : "border-s-4 border-[#E2E8F0]"}`}
              >
                {/* Status icon */}
                <div className={`flex-shrink-0 p-1.5 rounded-full ${sc.color}`}>
                  <StatusIcon className="w-3.5 h-3.5" />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-2 flex-wrap">
                    <span className={`font-bold text-sm ${task.status === "COMPLETED" ? "line-through text-slate-400" : "text-[#0F2933]"}`}>
                      {task.title}
                    </span>
                    <span className={`text-xs font-semibold ${pc.color}`}>
                      {isAr ? pc.labelAr : pc.label}
                    </span>
                    <span className={`text-xs px-1.5 py-0.5 rounded font-semibold ${sc.color}`}>
                      {isAr ? sc.labelAr : sc.label}
                    </span>
                  </div>
                  {task.description && (
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{task.description}</p>
                  )}
                  <div className="flex items-center gap-3 mt-1 text-xs text-slate-400 flex-wrap">
                    {task.dueDate && (
                      <span className={`flex items-center gap-1 ${isOverdue ? "text-red-600 font-bold" : ""}`}>
                        <Clock className="w-3 h-3" />
                        {fmtDate(task.dueDate, isAr)}
                      </span>
                    )}
                    {task.assignedToName && (
                      <span className="flex items-center gap-1">
                        <User className="w-3 h-3" />
                        {task.assignedToName}
                      </span>
                    )}
                    {task.relatedEntityId && task.relatedEntityType && (
                      <EntityJumpLink
                        entityType={task.relatedEntityType as "client" | "candidate" | "request"}
                        entityId={task.relatedEntityId!}
                        label={task.relatedEntityName ?? task.relatedEntityId!}
                        className="text-[#0F766E] hover:underline flex items-center gap-1"
                      />
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {nextStatuses(task.status).map((ns) => {
                    const nsc = STATUS_CONFIG[ns];
                    return (
                      <button
                        key={ns}
                        className={`text-xs px-2 py-1 rounded font-semibold border transition-colors
                          ${ns === "COMPLETED" ? "border-[#0F766E] text-[#0F766E] hover:bg-teal-50" :
                            ns === "CANCELLED" ? "border-slate-300 text-slate-500 hover:bg-slate-50" :
                            "border-blue-300 text-blue-600 hover:bg-blue-50"}`}
                        onClick={() => void updateStatus(task.id, ns)}
                        title={isAr ? nsc.labelAr : nsc.label}
                      >
                        {isAr ? nsc.labelAr : nsc.label}
                      </button>
                    );
                  })}
                  <button
                    className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-[#0F766E] transition-colors"
                    onClick={() => openEdit(task)}
                    title={ar("تعديل", "Edit")}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit modal */}
      {createOpen && (
        <Modal
          open={createOpen}
          maxWidth="max-w-xl"
          title={editTask ? ar("تعديل المهمة", "Edit Task") : ar("مهمة جديدة", "New Task")}
          onClose={() => { setCreateOpen(false); setEditTask(null); }}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-bold mb-1">{ar("عنوان المهمة *", "Title *")}</label>
              <input
                className={INPUT_CLS}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={ar("مثال: متابعة ملف المرشح أحمد", "e.g. Follow up with candidate")}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{ar("الوصف", "Description")}</label>
              <textarea
                className={`${INPUT_CLS} h-20 resize-none`}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder={ar("تفاصيل اختيارية...", "Optional details...")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{ar("تاريخ الاستحقاق", "Due Date")}</label>
                <LatinDateInput
                  value={form.dueDate}
                  onChange={(val) => setForm((f) => ({ ...f, dueDate: val }))}
                  isAr={isAr}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{ar("الأولوية", "Priority")}</label>
                <select
                  className={INPUT_CLS}
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as TaskRecord["priority"] }))}
                >
                  {Object.entries(PRIORITY_CONFIG).map(([k, v]) => (
                    <option key={k} value={k}>{isAr ? v.labelAr : v.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => { setCreateOpen(false); setEditTask(null); }}>
                {ar("إلغاء", "Cancel")}
              </button>
              <button type="submit" className={BTN_TEAL} disabled={submitting}>
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                {editTask ? ar("حفظ التعديلات", "Save Changes") : ar("إنشاء المهمة", "Create Task")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

