import React from "react";
import { ArrowUpRight } from "lucide-react";

export type JumpEntityType =
  | "client"
  | "candidate"
  | "request"
  | "invoice"
  | "quote"
  | "payment"
  | "expense"
  | "procedure"
  | "interview"
  | "employee";

export interface EntityJumpDetail {
  entityType: JumpEntityType;
  entityId: string;
  label?: string;
  subLabel?: string;
}

const ENTITY_CODE_REGEX =
  /\b(INV-\d{4}-\d+|QUO-\d{4}-\d+|REQ-\d{4}-\d+|CND-\d{4}-\d+|CUS-\d{4}-\d+|EXT-\d{4}-\d+|PROC-\d+|INT-\d+|PAY-\d+|EXP-\d+|OP-[A-Z]+-\d+|TRX-\d+|DEL-\d+|EMP-\d+)\b/i;

export function extractEntityTargetFromText(text: string): EntityJumpDetail | null {
  if (!text) return null;
  const m = text.match(ENTITY_CODE_REGEX);
  if (!m) return null;
  const code = m[1].toUpperCase();
  let entityType: JumpEntityType = "request";
  if (code.startsWith("INV-")) entityType = "invoice";
  else if (code.startsWith("QUO-")) entityType = "quote";
  else if (code.startsWith("REQ-")) entityType = "request";
  else if (code.startsWith("CND-")) entityType = "candidate";
  else if (code.startsWith("CUS-")) entityType = "client";
  else if (code.startsWith("EXT-") || code.startsWith("PROC-")) entityType = "procedure";
  else if (code.startsWith("INT-")) entityType = "interview";
  else if (code.startsWith("PAY-") || code.startsWith("OP-") || code.startsWith("TRX-"))
    entityType = "payment";
  else if (code.startsWith("EXP-")) entityType = "expense";
  else if (code.startsWith("EMP-") || code.startsWith("DEL-")) entityType = "employee";

  return {
    entityType,
    entityId: code,
    label: code,
  };
}

export function jumpToEntity(detail: EntityJumpDetail): void {
  if (typeof window === "undefined") return;
  const id = String(detail.entityId || "").trim();
  if (!id) return;
  window.dispatchEvent(
    new CustomEvent<EntityJumpDetail>("wasit:jump-entity", {
      detail: {
        entityType: detail.entityType,
        entityId: id,
        label: detail.label,
        subLabel: detail.subLabel,
      },
    })
  );
}

export interface EntityJumpLinkProps {
  entityType: JumpEntityType;
  entityId: string;
  label: string;
  subLabel?: string;
  className?: string;
}

export const EntityJumpLink: React.FC<EntityJumpLinkProps> = ({
  entityType,
  entityId,
  label,
  subLabel,
  className = "",
}) => {
  if (!entityId) {
    return <span className={className}>{label}</span>;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        jumpToEntity({ entityType, entityId, label, subLabel });
      }}
      data-tooltip={`الانتقال والتركيز على: ${label}`}
      className={`group/jump inline-flex items-center gap-1 text-right font-semibold text-[#0F766E] hover:text-[#115E59] hover:underline underline-offset-2 transition cursor-pointer ${className}`}
    >
      <span>{label}</span>
      {subLabel ? (
        <span className="font-mono text-[11px] text-[#64748B] group-hover/jump:text-[#0F766E]" dir="ltr">
          ({subLabel})
        </span>
      ) : null}
      <ArrowUpRight className="w-3 h-3 shrink-0 opacity-60 group-hover/jump:opacity-100 transition-opacity" />
    </button>
  );
};

