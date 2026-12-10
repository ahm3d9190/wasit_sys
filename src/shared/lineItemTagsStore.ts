const STORAGE_KEY = "wasit_line_item_tags_v1";

export const DEFAULT_LINE_ITEM_TAGS: string[] = [
  "أتعاب استقدام",
  "رسوم تأشيرة",
  "تذكرة طيران",
  "فحص طبي",
  "تصديق وتوثيق عقود",
  "رسوم مساند",
  "باقة استقدام شاملة",
  "دفعة مقدمة",
  "دفعة نهائية عند الوصول",
];

type Listener = (tags: string[]) => void;
const listeners = new Set<Listener>();

function notify(tags: string[]): void {
  for (const l of listeners) {
    try {
      l(tags);
    } catch {
      // ignore listener errors
    }
  }
}

export function getLineItemTags(): string[] {
  if (typeof window === "undefined") return [...DEFAULT_LINE_ITEM_TAGS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_LINE_ITEM_TAGS));
      return [...DEFAULT_LINE_ITEM_TAGS];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_LINE_ITEM_TAGS];
    return parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  } catch {
    return [...DEFAULT_LINE_ITEM_TAGS];
  }
}

function saveTags(tags: string[]): string[] {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const t of tags) {
    const clean = t.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      deduped.push(clean);
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deduped));
    } catch {
      // ignore storage errors
    }
  }
  notify(deduped);
  return deduped;
}

export function addLineItemTag(tag: string): string[] {
  const clean = tag.trim();
  if (!clean) return getLineItemTags();
  const current = getLineItemTags();
  if (current.includes(clean)) return current;
  return saveTags([clean, ...current]);
}

export function addLineItemTagsBatch(tags: string[]): string[] {
  const current = getLineItemTags();
  let changed = false;
  const next = [...current];
  for (const raw of tags) {
    const clean = raw.trim();
    if (clean && !next.includes(clean)) {
      next.unshift(clean);
      changed = true;
    }
  }
  return changed ? saveTags(next) : current;
}

export function removeLineItemTag(tag: string): string[] {
  const clean = tag.trim();
  const next = getLineItemTags().filter((t) => t !== clean);
  return saveTags(next);
}

export function subscribeLineItemTags(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

