/**
 * Cached Gemini v1beta model resolver.
 *
 * Queries `GET https://generativelanguage.googleapis.com/v1beta/models` once
 * per API key (1h TTL) and picks the newest available `flash` model that
 * supports `generateContent`, unless `process.env.GEMINI_MODEL` is explicitly set.
 */

interface GeminiModelEntry {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface CachedModelSelection {
  model: string;
  fetchedAt: number;
}

const modelCache = new Map<string, CachedModelSelection>();
const CACHE_TTL_MS = 60 * 60 * 1000;

function pickBestFlashModel(models: GeminiModelEntry[]): string | null {
  const usable = models
    .filter(
      (m) =>
        typeof m.name === "string" &&
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent")
    )
    .map((m) => String(m.name).replace(/^models\//, "").trim())
    .filter(
      (id) =>
        id.startsWith("gemini") &&
        !/(tts|image|audio|robotics|computer-use|embedding|aqa|imagen|veo)/i.test(id)
    );

  if (usable.length === 0) return null;

  const priorities: RegExp[] = [
    /^gemini-3(\.\d+)?-flash(?!-lite)/i,
    /^gemini-3.*flash/i,
    /^gemini-2\.5-flash(?!-lite)/i,
    /^gemini-2\.5-flash/i,
    /^gemini-2\.0-flash/i,
    /flash/i,
    /^gemini/i,
  ];

  for (const rx of priorities) {
    const match = usable.find((id) => rx.test(id));
    if (match) return match;
  }

  return usable[0] || null;
}

export async function resolveWorkingGeminiModel(apiKey: string): Promise<string> {
  const explicit = (process.env.GEMINI_MODEL || "").trim().replace(/^models\//, "");
  if (explicit) {
    return explicit;
  }

  const key = (apiKey || "").trim();
  const cached = modelCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.model;
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`ListModels v1beta failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  const json = (await res.json()) as { models?: GeminiModelEntry[] };
  const selected = pickBestFlashModel(json.models || []);
  if (!selected) {
    throw new Error("لم يتم العثور على أي نموذج Gemini يدعم generateContent في v1beta");
  }

  modelCache.set(key, { model: selected, fetchedAt: Date.now() });
  console.log(`[GeminiModelResolver] Auto-selected v1beta model: ${selected}`);
  return selected;
}

