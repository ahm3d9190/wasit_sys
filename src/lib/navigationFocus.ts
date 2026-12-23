let activeFocusCleanup: (() => void) | null = null;

/**
 * Universal async-safe scroll, focus, and shadow-highlight navigation engine.
 * Searches for `[data-focus-target]`, `[data-wasit-entity-id]`, `[data-wasit-entity-code]`,
 * `[data-entity-id]`, or `#id`, waiting via MutationObserver + interval up to `timeoutMs` (default 3000ms).
 */
export function scrollAndFocusTarget(
  targetKey?: string | null,
  options?: { timeoutMs?: number }
): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => {};
  const raw = String(targetKey || "").trim();
  if (!raw) return () => {};

  const timeoutMs = options?.timeoutMs ?? 3000;
  const norm = raw.toLowerCase();
  const bareNorm = norm.includes(":") ? norm.slice(norm.indexOf(":") + 1) : norm;

  if (activeFocusCleanup) {
    activeFocusCleanup();
    activeFocusCleanup = null;
  }

  let disposed = false;
  let observer: MutationObserver | null = null;
  let retryTimer: number | null = null;
  let maxTimer: number | null = null;
  let highlightTimer: number | null = null;
  let highlightedEl: HTMLElement | null = null;

  const isVisible = (el: HTMLElement) =>
    el.offsetParent !== null || el.getClientRects().length > 0;

  const findTargetElement = (): HTMLElement | null => {
    const candidates = document.querySelectorAll<HTMLElement>(
      "[data-focus-target], [data-wasit-entity-id], [data-wasit-entity-code], [data-entity-id]"
    );
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const focusAttr = (el.getAttribute("data-focus-target") || "").trim().toLowerCase();
      const idAttr = (el.getAttribute("data-wasit-entity-id") || "").trim().toLowerCase();
      const codeAttr = (el.getAttribute("data-wasit-entity-code") || "").trim().toLowerCase();
      const entityIdAttr = (el.getAttribute("data-entity-id") || "").trim().toLowerCase();
      const focusBare = focusAttr.includes(":")
        ? focusAttr.slice(focusAttr.indexOf(":") + 1)
        : focusAttr;

      if (
        focusAttr === norm ||
        focusBare === bareNorm ||
        idAttr === norm ||
        idAttr === bareNorm ||
        codeAttr === norm ||
        codeAttr === bareNorm ||
        entityIdAttr === norm ||
        entityIdAttr === bareNorm
      ) {
        return el;
      }
    }

    const byId = document.getElementById(raw) || document.getElementById(bareNorm);
    if (byId && isVisible(byId)) return byId;
    return null;
  };

  const applyFocusAndHighlight = (el: HTMLElement) => {
    if (disposed) return;

    document.querySelectorAll<HTMLElement>(".wasit-target-highlight").forEach((prev) => {
      prev.classList.remove("wasit-target-highlight");
    });

    highlightedEl = el;
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });

    const hadTabIndex = el.hasAttribute("tabindex");
    if (!hadTabIndex) {
      el.setAttribute("tabindex", "-1");
      el.addEventListener(
        "blur",
        () => {
          if (!hadTabIndex) el.removeAttribute("tabindex");
        },
        { once: true }
      );
    }
    el.focus({ preventScroll: true });

    void el.offsetWidth;
    el.classList.add("wasit-target-highlight");
    highlightTimer = window.setTimeout(() => {
      el.classList.remove("wasit-target-highlight");
    }, 3800);
  };

  const stopWatching = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (retryTimer !== null) {
      window.clearInterval(retryTimer);
      retryTimer = null;
    }
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
  };

  const tryMatch = (allowFallback = false): boolean => {
    if (disposed) return true;
    const el = findTargetElement();
    if (el) {
      stopWatching();
      applyFocusAndHighlight(el);
      return true;
    }
    if (allowFallback) {
      const container = document.querySelector<HTMLElement>("[data-wasit-results-container='true']");
      if (container && isVisible(container)) {
        stopWatching();
        applyFocusAndHighlight(container);
        return true;
      }
    }
    return false;
  };

  if (!tryMatch(false)) {
    observer = new MutationObserver(() => {
      void tryMatch(false);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "hidden", "data-focus-target", "data-entity-id"],
    });
    retryTimer = window.setInterval(() => {
      void tryMatch(false);
    }, 120);
    maxTimer = window.setTimeout(() => {
      void tryMatch(true);
      stopWatching();
    }, timeoutMs);
  }

  const cleanup = () => {
    disposed = true;
    stopWatching();
    if (highlightTimer !== null) {
      window.clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    if (highlightedEl) {
      highlightedEl.classList.remove("wasit-target-highlight");
      highlightedEl = null;
    }
  };

  activeFocusCleanup = cleanup;
  return cleanup;
}

