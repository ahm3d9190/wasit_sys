import React from "react";
import { UserSafeBoundary } from "./UserSafeBoundary.tsx";

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

/**
 * Backward-compatible wrapper delegating to the unified UserSafeBoundary (scope="app").
 */
export function ErrorBoundary({ children }: ErrorBoundaryProps): React.ReactElement {
  return (
    <UserSafeBoundary scope="app" sectionLabel="legacy-error-boundary">
      {children}
    </UserSafeBoundary>
  );
}
