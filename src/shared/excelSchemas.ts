import type { ExcelColumnDef } from "./excelEngine";
import { toLatinDigits } from "./latinDigits";

// 1. Candidates
export const CANDIDATE_EXCEL_COLUMNS: ExcelColumnDef<Record<string, unknown>>[] = [
  { key: "code", header: "رمز المرشح", aliases: ["الكود", "Code"], width: 14, sample: "CND-0001" },
  {
    key: "fullName",
    header: "الاسم الكامل",
    aliases: ["الاسم", "اسم المرشح", "Full Name", "Name"],
    width: 26,
    required: true,
    sample: "ماريا سانتوس",
  },
  {
    key: "nationality",
    header: "الجنسية",
    aliases: ["الدولة", "Nationality", "Country"],
    width: 16,
    required: true,
    sample: "الفلبين",
  },
  {
    key: "profession",
    header: "المهنة",
    aliases: ["الوظيفة", "Profession", "Job"],
    width: 18,
    required: true,
    sample: "عاملة منزلية",
  },
  {
    key: "passportNumber",
    header: "رقم الجواز",
    aliases: ["الجواز", "Passport", "Passport Number"],
    width: 18,
    sample: "P1234567A",
    accessor: (row) => String(row.passportNumber ?? row.passportMasked ?? ""),
  },
  {
    key: "phone",
    header: "رقم الجوال",
    aliases: ["الهاتف", "الجوال", "واتساب", "Phone", "Mobile"],
    width: 18,
    sample: "0501234567",
  },
  {
    key: "age",
    header: "العمر",
    aliases: ["السن", "Age"],
    width: 10,
    align: "center",
    sample: 28,
  },
  { key: "religion", header: "الديانة", aliases: ["Religion"], width: 14, sample: "مسلمة" },
  {
    key: "experienceYears",
    header: "سنوات الخبرة",
    aliases: ["الخبرة", "Experience"],
    width: 14,
    align: "center",
    sample: 4,
  },
  {
    key: "salarySar",
    header: "الراتب (ر.س)",
    aliases: ["الراتب", "Salary"],
    width: 14,
    align: "center",
    sample: 1500,
    accessor: (row) => Number(row.salarySar ?? row.expectedSalarySar ?? 0),
  },
  {
    key: "status",
    header: "حالة الترشيح",
    aliases: ["الحالة", "Status"],
    width: 18,
    sample: "AVAILABLE_FOR_MATCHING",
    accessor: (row) => String(row.status ?? ""),
  },
  {
    key: "medicalStatus",
    header: "الحالة الطبية",
    aliases: ["الفحص الطبي", "Medical"],
    width: 14,
    sample: "FIT",
    accessor: (row) => String(row.medicalStatus ?? "PENDING"),
  },
  {
    key: "gccExperience",
    header: "خبرة الخليج",
    aliases: ["خليجية", "GCC"],
    width: 14,
    align: "center",
    sample: "نعم",
    accessor: (row) => (typeof row.gccExperience === "boolean" ? (row.gccExperience ? "نعم" : "لا") : String(row.gccExperience ?? "")),
  },
  {
    key: "pipelineStage",
    header: "المرحلة",
    aliases: ["حالة الملف", "Stage"],
    width: 18,
    sample: "RAW_FILES",
  },
  {
    key: "notes",
    header: "ملاحظات",
    aliases: ["Notes"],
    width: 28,
    sample: "خبرة في الخليج",
    accessor: (row) => String(row.notes ?? row.internalInterviewNotes ?? ""),
  },
];

// 2. Customers
export const CUSTOMER_EXCEL_COLUMNS: ExcelColumnDef<Record<string, unknown>>[] = [
  { key: "code", header: "رمز العميل", aliases: ["الكود", "Code"], width: 14, sample: "CUS-0001" },
  {
    key: "fullName",
    header: "اسم العميل",
    aliases: ["الاسم", "الاسم الكامل", "Full Name", "Customer Name"],
    width: 26,
    required: true,
    sample: "عبدالله محمد العتيبي",
  },
  {
    key: "phone",
    header: "رقم الجوال",
    aliases: ["الجوال", "الهاتف", "Phone", "Mobile"],
    width: 18,
    required: true,
    sample: "0551234567",
  },
  {
    key: "customerType",
    header: "نوع العميل",
    aliases: ["النوع", "Type"],
    width: 14,
    sample: "INDIVIDUAL",
    validate: (raw) => {
      const v = raw.trim().toUpperCase();
      if (!v || v === "INDIVIDUAL" || raw.includes("فرد")) return { value: "INDIVIDUAL" };
      if (v === "COMPANY" || raw.includes("شرك") || raw.includes("مؤسس")) return { value: "COMPANY" };
      return { value: "INDIVIDUAL" };
    },
  },
  {
    key: "nationalIdOrIqama",
    header: "الهوية الوطنية / الإقامة",
    aliases: ["الهوية", "رقم الهوية", "National ID", "Iqama"],
    width: 20,
    sample: "1012345678",
  },
  {
    key: "crNumber",
    header: "السجل التجاري",
    aliases: ["رقم السجل", "CR Number"],
    width: 18,
    sample: "",
  },
  { key: "city", header: "المدينة", aliases: ["City"], width: 14, sample: "الرياض" },
  { key: "companyName", header: "اسم الشركة", aliases: ["الشركة", "Company"], width: 22, sample: "" },
  { key: "secondaryPhone", header: "جوال إضافي", aliases: ["هاتف إضافي", "Secondary Phone"], width: 18, sample: "" },
  { key: "taxNumber", header: "الرقم الضريبي", aliases: ["الضريبي", "VAT Number"], width: 18, sample: "" },
  { key: "email", header: "البريد الإلكتروني", aliases: ["البريد", "Email"], width: 22, sample: "" },
  { key: "address", header: "العنوان", aliases: ["Address"], width: 24, sample: "حي الياسمين" },
];

// 3. Requests
export const REQUEST_EXCEL_COLUMNS: ExcelColumnDef<Record<string, unknown>>[] = [
  { key: "code", header: "رقم الطلب", aliases: ["الكود", "Request Code"], width: 14, sample: "REQ-0001" },
  {
    key: "customerName",
    header: "اسم العميل",
    aliases: ["العميل", "الاسم", "Customer Name"],
    width: 24,
    required: true,
    sample: "خالد سعيد القحطاني",
  },
  {
    key: "customerPhone",
    header: "جوال العميل",
    aliases: ["الجوال", "رقم الجوال", "Phone"],
    width: 18,
    sample: "0509876543",
  },
  {
    key: "profession",
    header: "المهنة المطلوبة",
    aliases: ["المهنة", "Profession"],
    width: 18,
    required: true,
    sample: "سائق خاص",
  },
  {
    key: "nationality",
    header: "الجنسية المطلوبة",
    aliases: ["الجنسية", "Nationality"],
    width: 16,
    required: true,
    sample: "الهند",
  },
  {
    key: "quantity",
    header: "العدد المطلوب",
    aliases: ["العدد", "الكمية", "Quantity"],
    width: 14,
    align: "center",
    sample: 1,
    validate: (raw) => {
      const n = Number(toLatinDigits(raw || "1"));
      if (!Number.isFinite(n) || n < 1) return { value: 1, error: "العدد يجب أن يكون 1 على الأقل" };
      return { value: Math.floor(n) };
    },
  },
  {
    key: "salarySar",
    header: "الراتب المقترح (ر.س)",
    aliases: ["الراتب", "Salary"],
    width: 18,
    align: "center",
    sample: 1500,
  },
  { key: "city", header: "المدينة", aliases: ["City"], width: 14, sample: "جدة" },
  { key: "status", header: "الحالة", aliases: ["Status"], width: 14, sample: "OPEN" },
  { key: "notes", header: "ملاحظات", aliases: ["Notes"], width: 26, sample: "خبرة قيادة في السعودية" },
];

// 4. Finance Expenses Import
export const EXPENSE_IMPORT_COLUMNS: ExcelColumnDef<Record<string, unknown>>[] = [
  {
    key: "category",
    header: "تصنيف المصروف",
    aliases: ["التصنيف", "البند", "Category"],
    width: 20,
    required: true,
    sample: "تذاكر سفر",
  },
  {
    key: "description",
    header: "البيان / الوصف",
    aliases: ["الوصف", "البيان", "التفاصيل", "Description"],
    width: 30,
    required: true,
    sample: "تذكرة طيران قدوم مرشح",
  },
  {
    key: "amountSar",
    header: "المبلغ (ر.س)",
    aliases: ["المبلغ", "القيمة", "Amount"],
    width: 16,
    required: true,
    align: "center",
    sample: 1250,
    validate: (raw) => {
      const n = Number(toLatinDigits(raw));
      if (!Number.isFinite(n) || n <= 0) return { value: 0, error: "المبلغ يجب أن يكون أكبر من 0" };
      return { value: n };
    },
  },
  {
    key: "method",
    header: "طريقة الدفع",
    aliases: ["الطريقة", "Method"],
    width: 16,
    sample: "CASH",
    validate: (raw) => {
      const s = raw.trim().toUpperCase();
      if (s.includes("بنك") || s.includes("تحويل") || s === "BANK_TRANSFER") return { value: "BANK_TRANSFER" };
      if (s.includes("نقد") || s === "CASH") return { value: "CASH" };
      return { value: "OTHER" };
    },
  },
  {
    key: "referenceNo",
    header: "رقم المرجع",
    aliases: ["المرجع", "Reference"],
    width: 18,
    sample: "REF-1001",
  },
];

// 5. Procedures Bulk Update Import
export const PROCEDURE_EXCEL_COLUMNS: ExcelColumnDef<Record<string, unknown>>[] = [
  {
    key: "code",
    header: "رمز الإجراء",
    aliases: ["الكود", "رقم الإجراء", "Procedure Code"],
    width: 16,
    required: true,
    sample: "PRC-0001",
  },
  { key: "customerName", header: "العميل", aliases: ["اسم العميل", "Customer"], width: 24, sample: "" },
  { key: "candidateName", header: "المرشح", aliases: ["اسم المرشح", "Candidate"], width: 24, sample: "" },
  { key: "nationality", header: "الجنسية", aliases: ["Nationality"], width: 16, sample: "" },
  { key: "stage", header: "المرحلة الحالية", aliases: ["المرحلة", "Stage"], width: 18, sample: "VISA_ISSUANCE" },
  {
    key: "musanedContractNo",
    header: "رقم عقد مساند",
    aliases: ["عقد مساند", "Musaned Contract"],
    width: 18,
    sample: "MS-998811",
  },
  {
    key: "musanedRequestNo",
    header: "رقم طلب مساند",
    aliases: ["طلب مساند", "Musaned Request"],
    width: 18,
    sample: "REQ-776655",
  },
  {
    key: "visaNumber",
    header: "رقم التأشيرة",
    aliases: ["التأشيرة", "Visa Number"],
    width: 18,
    sample: "1902345678",
  },
  {
    key: "flightNumber",
    header: "رقم الرحلة",
    aliases: ["الرحلة", "Flight"],
    width: 16,
    sample: "SV861",
  },
  {
    key: "arrivalDate",
    header: "تاريخ الوصول",
    aliases: ["الوصول", "Arrival Date"],
    width: 16,
    sample: "2026-12-10",
  },
  { key: "note", header: "ملاحظة التحديث", aliases: ["ملاحظات", "Note"], width: 24, sample: "تم التحديث عبر Excel" },
];

