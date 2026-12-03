# WASIT ERP — Phase 5: AI Decision Quality & False-Positive Control Report

## 1. Reproducible Evaluation Dataset
Evaluated deterministically in [`scripts/verify-phase5-reliability.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase5-reliability.ts) (Scenario I) and [`scripts/verify-phase3-intelligence.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase3-intelligence.ts) across **6 controlled evaluation cases**:
1. **Real Operational Incident (TP)**: Overdue unpaid invoice (`totalAmountSar: 2300`, `paidAmountSar: 0`, `dueDate: -3d`).
2. **Non-Incident (TN)**: Paid invoice (`status: "PAID"`, `dueDate: -10d`).
3. **Non-Incident (TN)**: Future-due issued invoice (`status: "ISSUED"`, `dueDate: +10d`).
4. **Real Operational Incident (TP)**: Overdue employee task (`dueDate: -1d`, `status: "OVERDUE"`).
5. **Duplicate Cycle Replay**: Running `runCentralIntelligenceCycle()` twice consecutively on the same state.
6. **Resolved Incident Verification**: Paying the overdue invoice and clearing the overdue task, then re-running `runCentralIntelligenceCycle()`.

---

## 2. Measured Quality Metrics (Observed on Reproducible Dataset)

| Metric | Measured Value | Notes |
| :--- | :--- | :--- |
| **Precision** | **100%** (2 / 2) | 0 false positives on paid or future-due invoices |
| **Recall** | **100%** (2 / 2) | Both overdue invoice (`FINANCE`) and overdue task (`EMPLOYEE_OPS`) detected |
| **False-Positive Rate** | **0%** (0 / 2) | Paid and future-due records produced 0 incidents |
| **False-Negative Rate** | **0%** (0 / 2) | No missed positive cases within the evaluated batch |
| **Duplicate Incident Rate** | **0%** (0 duplicates) | Repeated intelligence cycles updated existing `dedupKey` without duplicating |
| **Resolution Verification Accuracy** | **100%** (1 / 1 verified) | Cleared overdue invoice transitioned to `RESOLVED` with `verificationResult.verified === true` |

---

## 3. Hypothesis vs Confirmed Fact Governance
- All generated incidents populate `evidence[]` strictly from verified ERP fields (e.g., `المتبقي: 2300 ر.س`, `تاريخ الاستحقاق`).
- Analytical explanations are placed in `rootCauseHypothesisAr` and explicitly prefixed with `"فرضية تحليلية:"` so operators never mistake an inference for a confirmed fact.
- **Limitation**: `runCentralIntelligenceCycle()` inspects `.slice(0, 50)` for invoices and employee tasks per cycle to bound CPU latency; if >50 active records exist simultaneously, records beyond index 50 are not evaluated until earlier ones clear.

