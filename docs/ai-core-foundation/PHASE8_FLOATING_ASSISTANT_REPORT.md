# WASIT ERP — Phase 8: Floating Assistant & Robot UX Report

## 1. Root Cause of Previous Launcher Issues
- `src/App.tsx:2372` passed `floatingHidden={true}` to `AiAssistantDrawer`, suppressing the draggable `FloatingAiRobotLauncher` and rendering a static `BotFloatingLivingWidget` instead.

## 2. Implemented Solution
- Consolidated into the single unified draggable WASIT AI Robot launcher in [`src/components/ai/FloatingAiRobotLauncher.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/FloatingAiRobotLauncher.tsx) using [`WasitRobotAvatar.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/components/ai/WasitRobotAvatar.tsx) (`variant="cutout"`).
- Wired `floatingHidden={floatingAiHidden}` in [`src/App.tsx`](file:///d:/ahmed/wasit-erp-sys-main/src/App.tsx) and removed the duplicate static `BotFloatingLivingWidget` mount.
- Added **Sidebar Hover Nudge + `ALT + Drag`**: detects overlap with `[data-wasit-sidebar="true"]`, nudges away smoothly when hovering sidebar links without mutating saved coordinates, and allows intentional `ALT + Drag` positioning with `ResizeObserver` recalculation.
- Added `visualViewport` + mobile bottom-nav clearance clamping, `>= 6px` drag threshold, bottom-center `"إخفاء المساعد"` trash drop-zone preserving saved position, `motion-reduce:transition-none`, and a header restore button (`إظهار المساعد`) when hidden.

