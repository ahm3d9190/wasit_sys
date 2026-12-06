import React from "react";
import { useI18n, type SectionKey } from "../../i18n.tsx";
import { FloatingAiRobotLauncher } from "./FloatingAiRobotLauncher.tsx";

/**
 * @deprecated Consolidated into `FloatingAiRobotLauncher` so there is a single
 * draggable, hover-nudging floating WASIT AI robot across the workspace.
 * Kept as a thin delegating wrapper solely for backwards import compatibility.
 */
export function BotFloatingLivingWidget({
  visible,
  isOffline,
  onOpenAssistant,
  onHide,
}: {
  visible: boolean;
  isOffline: boolean;
  onOpenAssistant: () => void;
  onNavigate?: (section: SectionKey) => void;
  onHide?: () => void;
}) {
  const { isRtl, t } = useI18n();

  return (
    <FloatingAiRobotLauncher
      visible={visible}
      isRtl={isRtl}
      pendingCount={0}
      t={t}
      isOffline={isOffline}
      onOpenChat={onOpenAssistant}
      onHide={onHide || (() => {})}
    />
  );
}
