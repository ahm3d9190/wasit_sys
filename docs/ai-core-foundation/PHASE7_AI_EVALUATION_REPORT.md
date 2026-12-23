# WASIT ERP — Phase 7: Adversarial AI Evaluation Report

## 1. Synthetic vs Real-World Honesty
- **Important Boundary**: This report measures **deterministic rule & pagination correctness** on isolated synthetic fixtures, **not** real-world production accuracy on live human-entered data.
- Expanded deterministic dataset in [`scripts/verify-phase7-ai-adversarial.ts`](file:///d:/ahmed/wasit-erp-sys-main/scripts/verify-phase7-ai-adversarial.ts): **260 scenarios** (`110` TP overdue invoices + `110` TN paid/future invoices + `40` malformed/contradictory records with missing `dueDate`, `INVALID-DATE`, `VOIDED` status, or `0` balance) across **6** paginated cycles.
- **Measured Synthetic Result**: `TP=110`, `TN+Adversarial=150`, `FP=0`, `FN=0`, zero crashes on malformed dates/records, and zero starvation beyond the 50-record page boundary.
- Combined with `verify-phase6-ai-evaluation.ts` (**220 scenarios**), total synthetic evaluation coverage is **480 deterministic scenarios**.

