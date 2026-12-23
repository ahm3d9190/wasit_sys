import { useEffect, useRef } from "react";

/**
 * Initializes modal form state ONLY on closed -> open transitions (or when
 * targetKey changes while open), protecting typed user inputs from being
 * overwritten by background SSE / useAutoSync store refreshes.
 */
export function useProtectedModalState(
  isOpen: boolean,
  onInit: () => void,
  targetKey?: string | number | null
): void {
  const wasOpenRef = useRef(false);
  const lastKeyRef = useRef<string | number | null | undefined>(targetKey);
  const onInitRef = useRef(onInit);
  onInitRef.current = onInit;

  useEffect(() => {
    const opening = !wasOpenRef.current && isOpen;
    const targetChanged = isOpen && targetKey !== undefined && targetKey !== lastKeyRef.current;

    if (opening || targetChanged) {
      onInitRef.current();
    }

    wasOpenRef.current = isOpen;
    lastKeyRef.current = targetKey;
  }, [isOpen, targetKey]);
}

