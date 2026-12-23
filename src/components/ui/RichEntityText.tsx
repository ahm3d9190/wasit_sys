import React from "react";
import { EntityJumpLink, extractEntityTargetFromText } from "./EntityJumpLink.tsx";

const GLOBAL_ENTITY_CODE_REGEX =
  /\b(INV-\d{4}-\d+|QUO-\d{4}-\d+|REQ-\d{4}-\d+|CND-\d{4}-\d+|CUS-\d{4}-\d+|EXT-\d{4}-\d+|PROC-\d+|INT-\d+|PAY-\d+|EXP-\d+|OP-[A-Z]+-\d+|TRX-\d+|DEL-\d+|EMP-\d+)\b/gi;

export interface RichEntityTextProps {
  text: string | null | undefined;
  className?: string;
}

/**
 * Automatically parses any text string for WASIT entity codes (INV-..., QUO-...,
 * REQ-..., CND-..., CUS-..., EXT-..., INT-..., PAY-..., EXP-..., OP-...) and
 * renders each matched code as an interactive 1-click <EntityJumpLink /> chip.
 */
export const RichEntityText: React.FC<RichEntityTextProps> = ({ text, className = "" }) => {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(GLOBAL_ENTITY_CODE_REGEX.source, "gi");

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const code = match[0];
    const target = extractEntityTargetFromText(code);
    if (target) {
      parts.push(
        <EntityJumpLink
          key={`${code}-${match.index}`}
          entityType={target.entityType}
          entityId={target.entityId}
          label={code}
          className="font-mono text-[11px] bg-teal-50/80 border border-teal-200/70 rounded px-1.5 py-0.5 mx-0.5"
        />
      );
    } else {
      parts.push(code);
    }
    lastIndex = match.index + code.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <span className={className}>{parts}</span>;
};

