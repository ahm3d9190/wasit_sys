import { useCallback, useEffect, useRef, useState } from "react";
import { deleteDraft, getDraft, putDraft } from "../lib/offlineDb.ts";
import { syncManager, useSyncState } from "../lib/syncManager.ts";

/**
 * Persists in-progress form draft state to user-scoped IndexedDB across
 * network interruptions and page reloads, and clears it cleanly once submitted.
 */
export function useOfflineDraft<T extends Record<string, unknown>>(params: {
  formId: string;
  initialValue: T;
  labelAr: string;
  labelEn: string;
  enabled?: boolean;
}) {
  const { formId, initialValue, labelAr, labelEn, enabled = true } = params;
  const { activeUserId } = useSyncState();
  const initialSerializedRef = useRef<string>(JSON.stringify(initialValue));
  const initialValueRef = useRef<T>(initialValue);
  const [value, setValueState] = useState<T>(initialValue);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  // Hydrate persisted draft from IndexedDB on mount / user switch
  useEffect(() => {
    hydratedRef.current = false;
    if (!enabled || !activeUserId) {
      hydratedRef.current = true;
      return;
    }

    let cancelled = false;
    void getDraft(activeUserId, formId).then((entry) => {
      if (cancelled) return;
      if (entry && entry.data && typeof entry.data === "object") {
        setValueState({ ...initialValueRef.current, ...(entry.data as Partial<T>) });
        setHasRestoredDraft(true);
        setLastSavedAt(entry.updatedAt);
      }
      hydratedRef.current = true;
    });

    return () => {
      cancelled = true;
    };
  }, [activeUserId, formId, enabled]);

  // Debounced IndexedDB persistence on field changes
  useEffect(() => {
    if (!enabled || !activeUserId || !hydratedRef.current) return;

    const serialized = JSON.stringify(value);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (serialized === initialSerializedRef.current) {
      return;
    }

    saveTimerRef.current = window.setTimeout(() => {
      const now = new Date().toISOString();
      void putDraft({
        draftKey: `${activeUserId}:${formId}`,
        userId: activeUserId,
        formId,
        labelAr,
        labelEn,
        data: value,
        updatedAt: now,
      }).then(() => {
        setLastSavedAt(now);
        void syncManager.refreshDrafts();
      });
    }, 350);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [value, activeUserId, formId, labelAr, labelEn, enabled]);

  const setValue = useCallback((updater: T | ((prev: T) => T)) => {
    setValueState(updater);
  }, []);

  const clearDraft = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setValueState(initialValueRef.current);
    setHasRestoredDraft(false);
    setLastSavedAt(null);
    if (activeUserId) {
      await deleteDraft(activeUserId, formId);
      await syncManager.refreshDrafts();
    }
  }, [activeUserId, formId]);

  return {
    value,
    setValue,
    hasRestoredDraft,
    lastSavedAt,
    clearDraft,
  };
}
