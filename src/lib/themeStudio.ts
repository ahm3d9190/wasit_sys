import {
  DEFAULT_APPEARANCE_SETTINGS,
  type AppearanceSettings,
  type OfficeProfile,
  type PublicUser,
  type WasitDisplayScale,
  type WasitFontFamily,
  type WasitLayoutDensity,
} from "../shared/types.ts";

export interface CuratedThemePreset {
  id: string;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  mode: "light" | "dark";
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  bgHex: string;
  surfaceHex: string;
}

export const CURATED_THEMES: CuratedThemePreset[] = [
  {
    id: "wasit-classic",
    nameAr: "هوية وسيط التعاون الكلاسيكية",
    nameEn: "WASIT Classic Identity",
    descAr: "الكحلي المؤسسي والأخضر المزرق مع لمسات ذهبية",
    descEn: "Institutional Navy & Teal with warm Gold accents",
    mode: "light",
    primaryColor: "#17243A",
    secondaryColor: "#167D83",
    accentColor: "#D69A36",
    bgHex: "#F2F5F8",
    surfaceHex: "#FFFFFF",
  },
  {
    id: "royal-executive",
    nameAr: "الأزرق الملكي التنفيذي",
    nameEn: "Royal Executive Blue",
    descAr: "أزرق تنفيذي داكن مع سماوي عملي وتفاصيل كهرمانية",
    descEn: "Deep Royal Blue with Crisp Sky & Amber",
    mode: "light",
    primaryColor: "#1E3A8A",
    secondaryColor: "#0284C7",
    accentColor: "#F59E0B",
    bgHex: "#F1F5F9",
    surfaceHex: "#FFFFFF",
  },
  {
    id: "saudi-emerald",
    nameAr: "الأخضر الزمردي السعودي",
    nameEn: "Saudi Emerald Green",
    descAr: "زمردي رسمي متناغم مع درجات الزبرجد والذهبي",
    descEn: "Official Deep Emerald paired with Teal & Gold",
    mode: "light",
    primaryColor: "#064E3B",
    secondaryColor: "#0D9488",
    accentColor: "#D97706",
    bgHex: "#F2F7F5",
    surfaceHex: "#FFFFFF",
  },
  {
    id: "institutional-violet",
    nameAr: "البنفسجي المؤسسي",
    nameEn: "Institutional Violet",
    descAr: "بنفسجي قيادي أنيق مع أرجواني حيوي ولمسة دافئة",
    descEn: "Executive Deep Plum paired with Vivid Violet",
    mode: "light",
    primaryColor: "#3B0764",
    secondaryColor: "#7C3AED",
    accentColor: "#F59E0B",
    bgHex: "#F5F3FF",
    surfaceHex: "#FFFFFF",
  },
  {
    id: "modern-charcoal",
    nameAr: "الرمادي الفحمي الحديث",
    nameEn: "Modern Charcoal Slate",
    descAr: "رمادي فحمي محايد مع فيروزي متزن ومؤشرات ذهبية",
    descEn: "Balanced Charcoal paired with Deep Teal",
    mode: "light",
    primaryColor: "#1F2937",
    secondaryColor: "#0F766E",
    accentColor: "#CA8A04",
    bgHex: "#F3F4F6",
    surfaceHex: "#FFFFFF",
  },
  {
    id: "official-burgundy",
    nameAr: "العنابي الرسمي",
    nameEn: "Official Burgundy",
    descAr: "عنابي دبلوماسي فاخر مع وردي ياقوتي وذهبي هادئ",
    descEn: "Diplomatic Burgundy paired with Crimson Rose & Amber",
    mode: "light",
    primaryColor: "#4C0519",
    secondaryColor: "#BE123C",
    accentColor: "#D97706",
    bgHex: "#FBF5F6",
    surfaceHex: "#FFFFFF",
  },
  {
    id: "dark-slate",
    nameAr: "الوضع الليلي الداكن",
    nameEn: "Dark Night Mode",
    descAr: "أسطح داكنة مريحة للعين ليلاً بتباين عالٍ للنصوص",
    descEn: "Low-glare Slate Surfaces with High-Contrast Text",
    mode: "dark",
    primaryColor: "#0F172A",
    secondaryColor: "#14B8A6",
    accentColor: "#FBBF24",
    bgHex: "#0B1220",
    surfaceHex: "#1E293B",
  },
  {
    id: "bright-daylight",
    nameAr: "الوضع النهاري الفاتح",
    nameEn: "Bright Daylight Mode",
    descAr: "أقصى وضوح نهاري بإضاءة صافية وتفاصيل زرقاء نقية",
    descEn: "High-Clarity Daylight Canvas with Crisp Azure",
    mode: "light",
    primaryColor: "#1E293B",
    secondaryColor: "#0EA5E9",
    accentColor: "#F59E0B",
    bgHex: "#F8FAFC",
    surfaceHex: "#FFFFFF",
  },
];

export interface FontOption {
  id: WasitFontFamily;
  labelAr: string;
  labelEn: string;
  stackAr: string;
  stackEn: string;
  sampleAr: string;
  sampleEn: string;
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: "tajawal",
    labelAr: "Tajawal (تجول) — الافتراضي",
    labelEn: "Tajawal (Default)",
    stackAr: '"Tajawal", "Plus Jakarta Sans", system-ui, sans-serif',
    stackEn: '"Plus Jakarta Sans", "Tajawal", system-ui, sans-serif',
    sampleAr: "وسيط التعاون لإدارة عمليات الاستقدام",
    sampleEn: "WASIT Cooperative Recruitment Operations",
  },
  {
    id: "cairo",
    labelAr: "Cairo (القاهرة)",
    labelEn: "Cairo",
    stackAr: '"Cairo", "Plus Jakarta Sans", system-ui, sans-serif',
    stackEn: '"Cairo", "Plus Jakarta Sans", system-ui, sans-serif',
    sampleAr: "وضوح فائق للعناوين والجداول اليومية",
    sampleEn: "Sharp Geometry for Tables & Headings",
  },
  {
    id: "ibm-plex",
    labelAr: "IBM Plex Sans Arabic",
    labelEn: "IBM Plex Sans Arabic",
    stackAr: '"IBM Plex Sans Arabic", "Plus Jakarta Sans", system-ui, sans-serif',
    stackEn: '"Plus Jakarta Sans", "IBM Plex Sans Arabic", system-ui, sans-serif',
    sampleAr: "خط هندسي مؤسسي مثالي للأرقام والتقارير",
    sampleEn: "Enterprise Typography Built for Analytics",
  },
  {
    id: "almarai",
    labelAr: "Almarai (المراعي)",
    labelEn: "Almarai",
    stackAr: '"Almarai", "Plus Jakarta Sans", system-ui, sans-serif',
    stackEn: '"Plus Jakarta Sans", "Almarai", system-ui, sans-serif',
    sampleAr: "قراءة مريحة وسلسة في البطاقات والتنبيهات",
    sampleEn: "Warm Legibility for Daily Workflows",
  },
  {
    id: "noto-kufi",
    labelAr: "Noto Kufi Arabic",
    labelEn: "Noto Kufi Arabic",
    stackAr: '"Noto Kufi Arabic", "Plus Jakarta Sans", system-ui, sans-serif',
    stackEn: '"Plus Jakarta Sans", "Noto Kufi Arabic", system-ui, sans-serif',
    sampleAr: "طابع كوفي رسمي متزن للمستندات واللوحات",
    sampleEn: "Structured Formal Arabic Balance",
  },
  {
    id: "system",
    labelAr: "خط النظام الافتراضي",
    labelEn: "System Default Font",
    stackAr: 'system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif',
    stackEn: 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
    sampleAr: "الخط الأصلي لنظام التشغيل بأعلى سرعة",
    sampleEn: "Native Operating System Rendering",
  },
];

export const SCALE_OPTIONS: Array<{ value: WasitDisplayScale; label: string; descAr: string; descEn: string }> = [
  { value: 0.85, label: "85%", descAr: "مصغّر", descEn: "Compact Zoom" },
  { value: 0.95, label: "95%", descAr: "مضغوط قليلاً", descEn: "Slightly Smaller" },
  { value: 1, label: "100%", descAr: "الافتراضي", descEn: "Default" },
  { value: 1.1, label: "110%", descAr: "مكبّر", descEn: "Large" },
  { value: 1.2, label: "120%", descAr: "وضوح عالٍ", descEn: "Extra Large" },
];

export const DENSITY_OPTIONS: Array<{
  id: WasitLayoutDensity;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}> = [
  {
    id: "compact",
    labelAr: "مضغوط",
    labelEn: "Compact",
    descAr: "عرض صفوف وبيانات أكثر في نفس المساحة",
    descEn: "Fit more rows & metrics in one view",
  },
  {
    id: "balanced",
    labelAr: "متوازن",
    labelEn: "Balanced",
    descAr: "التوازن القياسي المعتمد للنظام",
    descEn: "Standard balanced WASIT spacing",
  },
  {
    id: "spacious",
    labelAr: "واسع",
    labelEn: "Spacious",
    descAr: "مسافات تنفس أوسع وقراءة مريحة",
    descEn: "Extra breathing room between blocks",
  },
];

const APPEARANCE_STORAGE_KEY = "wasit_appearance_v1";

function normalizeHex(hex: string, fallback: string): string {
  const clean = (hex || "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(clean) ? clean.toUpperCase() : fallback;
}

function parseHexRgb(hex: string, fallback = "#17243A"): [number, number, number] {
  const clean = normalizeHex(hex, fallback).slice(1);
  const num = parseInt(clean, 16);
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

function rgbToHex(r: number, g: number, b: number): string {
  const cr = Math.min(255, Math.max(0, Math.round(r)));
  const cg = Math.min(255, Math.max(0, Math.round(g)));
  const cb = Math.min(255, Math.max(0, Math.round(b)));
  return `#${((1 << 24) + (cr << 16) + (cg << 8) + cb).toString(16).slice(1).toUpperCase()}`;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const t = Math.min(1, Math.max(0, ratioB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ensureDarkButtonSurface(hex: string): string {
  let candidate = normalizeHex(hex, "#0F766E");
  for (let i = 0; i < 6 && relativeLuminance(candidate) > 0.21; i += 1) {
    candidate = mixHex(candidate, "#0B1220", 0.22);
  }
  return candidate;
}

export function ensureReadableOnDark(hex: string, minLum = 0.36): string {
  let candidate = normalizeHex(hex, "#2DD4BF");
  for (let i = 0; i < 8 && relativeLuminance(candidate) < minLum; i += 1) {
    candidate = mixHex(candidate, "#FFFFFF", 0.22);
  }
  return candidate;
}

export function ensureReadableOnLight(hex: string, maxLum = 0.23): string {
  let candidate = normalizeHex(hex, "#0F766E");
  for (let i = 0; i < 6 && relativeLuminance(candidate) > maxLum; i += 1) {
    candidate = mixHex(candidate, "#0F172A", 0.2);
  }
  return candidate;
}

export function adjustHexBrightness(hex: string, deltaPercent: number): string {
  const clean = normalizeHex(hex, "#17243A").slice(1);
  const num = parseInt(clean, 16);
  const shift = Math.round((255 * deltaPercent) / 100);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + shift));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + shift));
  const b = Math.min(255, Math.max(0, (num & 0xff) + shift));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase()}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = normalizeHex(hex, "#167D83").slice(1);
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function sanitizeAppearanceSettings(
  input?: Partial<AppearanceSettings> | null
): AppearanceSettings {
  const base = DEFAULT_APPEARANCE_SETTINGS;
  const allowedFonts: WasitFontFamily[] = [
    "tajawal",
    "cairo",
    "ibm-plex",
    "almarai",
    "noto-kufi",
    "system",
  ];
  const allowedScales: WasitDisplayScale[] = [0.85, 0.95, 1, 1.1, 1.2];
  const allowedDensity: WasitLayoutDensity[] = ["compact", "balanced", "spacious"];

  return {
    themeId: (input?.themeId || base.themeId).slice(0, 60),
    mode: input?.mode === "dark" ? "dark" : "light",
    primaryColor: normalizeHex(input?.primaryColor || base.primaryColor, base.primaryColor),
    secondaryColor: normalizeHex(input?.secondaryColor || base.secondaryColor, base.secondaryColor),
    accentColor: normalizeHex(input?.accentColor || base.accentColor, base.accentColor),
    fontFamily: allowedFonts.includes(input?.fontFamily as WasitFontFamily)
      ? (input!.fontFamily as WasitFontFamily)
      : base.fontFamily,
    displayScale: allowedScales.includes(input?.displayScale as WasitDisplayScale)
      ? (input!.displayScale as WasitDisplayScale)
      : base.displayScale,
    density: allowedDensity.includes(input?.density as WasitLayoutDensity)
      ? (input!.density as WasitLayoutDensity)
      : base.density,
    enforceOfficeWide: Boolean(input?.enforceOfficeWide),
    updatedAt: input?.updatedAt,
  };
}

export function applyAppearanceToDocument(raw: AppearanceSettings): AppearanceSettings {
  const cfg = sanitizeAppearanceSettings(raw);
  if (typeof document === "undefined") return cfg;

  const root = document.documentElement;
  const preset = CURATED_THEMES.find((t) => t.id === cfg.themeId);
  const font = FONT_OPTIONS.find((f) => f.id === cfg.fontFamily) || FONT_OPTIONS[0];
  const isDark = cfg.mode === "dark";

  root.classList.toggle("dark", isDark);
  root.setAttribute("data-theme", cfg.themeId);
  root.setAttribute("data-density", cfg.density);

  const primaryBtn = ensureDarkButtonSurface(cfg.primaryColor);
  const secondaryBtn = ensureDarkButtonSurface(cfg.secondaryColor);
  const secondaryInk = isDark
    ? ensureReadableOnDark(cfg.secondaryColor, 0.42)
    : ensureReadableOnLight(cfg.secondaryColor, 0.24);
  const accentInk = isDark
    ? ensureReadableOnDark(cfg.accentColor, 0.55)
    : ensureReadableOnLight(cfg.accentColor, 0.34);

  root.style.setProperty("--wasit-primary", primaryBtn);
  root.style.setProperty("--wasit-primary-dark", adjustHexBrightness(primaryBtn, -8));
  root.style.setProperty("--wasit-primary-hover", adjustHexBrightness(primaryBtn, 9));
  root.style.setProperty("--wasit-secondary", secondaryBtn);
  root.style.setProperty("--wasit-secondary-btn", secondaryBtn);
  root.style.setProperty("--wasit-secondary-hover", adjustHexBrightness(secondaryBtn, -9));
  root.style.setProperty("--wasit-secondary-ink", secondaryInk);
  root.style.setProperty("--wasit-accent", cfg.accentColor);
  root.style.setProperty("--wasit-accent-dark", adjustHexBrightness(cfg.accentColor, -12));
  root.style.setProperty("--wasit-accent-ink", accentInk);
  root.style.setProperty(
    "--wasit-soft-tint",
    isDark ? hexToRgba(secondaryInk, 0.14) : hexToRgba(cfg.secondaryColor, 0.08)
  );

  root.style.setProperty(
    "--wasit-bg",
    isDark ? "#0B1220" : preset?.bgHex || "#F2F5F8"
  );
  root.style.setProperty(
    "--wasit-surface",
    isDark ? "#1E293B" : preset?.surfaceHex || "#FFFFFF"
  );
  root.style.setProperty("--wasit-surface-alt", isDark ? "#162032" : "#F8FAFC");
  root.style.setProperty("--wasit-surface-elevated", isDark ? "#263348" : "#F1F5F9");
  root.style.setProperty("--wasit-text", isDark ? "#F1F5F9" : ensureReadableOnLight(cfg.primaryColor, 0.16));
  root.style.setProperty("--wasit-muted", isDark ? "#94A3B8" : "#64748B");
  root.style.setProperty("--wasit-border", isDark ? "#334155" : "#E2E8F0");

  root.style.setProperty("--wasit-font-ar", font.stackAr);
  root.style.setProperty("--wasit-font-en", font.stackEn);
  root.style.setProperty("--wasit-scale", String(cfg.displayScale));

  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota restrictions
  }
  return cfg;
}

export function loadStoredAppearance(): AppearanceSettings {
  if (typeof window === "undefined") return DEFAULT_APPEARANCE_SETTINGS;
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE_SETTINGS;
    return sanitizeAppearanceSettings(JSON.parse(raw) as Partial<AppearanceSettings>);
  } catch {
    return DEFAULT_APPEARANCE_SETTINGS;
  }
}

export function resolveEffectiveAppearance(
  office?: OfficeProfile | null,
  user?: PublicUser | null
): AppearanceSettings {
  const officeApp = office?.settings?.appearanceSettings;
  if (officeApp?.enforceOfficeWide) {
    return sanitizeAppearanceSettings(officeApp);
  }
  if (user?.appearancePrefs) {
    return sanitizeAppearanceSettings(user.appearancePrefs);
  }
  if (officeApp) {
    return sanitizeAppearanceSettings(officeApp);
  }
  return loadStoredAppearance();
}

export function parseUserAgentLabel(
  uaRaw: string | null | undefined,
  lang: "ar" | "en" = "ar"
): {
  deviceType: "mobile" | "tablet" | "desktop";
  label: string;
} {
  const ua = (uaRaw || "").trim();
  if (!ua || ua.toLowerCase() === "unknown") {
    return {
      deviceType: "desktop",
      label: lang === "ar" ? "جهاز غير محدد · متصفح ويب" : "Unknown Device · Web Browser",
    };
  }

  const lower = ua.toLowerCase();
  let deviceType: "mobile" | "tablet" | "desktop" = "desktop";
  let osLabelAr = "حاسب مكتبي";
  let osLabelEn = "Desktop";

  if (/ipad|tablet|playbook|silk/i.test(ua)) {
    deviceType = "tablet";
    osLabelAr = /ipad/i.test(ua) ? "جهاز iPad" : "جهاز لوحي Android";
    osLabelEn = /ipad/i.test(ua) ? "iPad Tablet" : "Android Tablet";
  } else if (/iphone/i.test(ua)) {
    deviceType = "mobile";
    osLabelAr = "هاتف iPhone";
    osLabelEn = "iPhone (iOS)";
  } else if (/android/i.test(ua)) {
    deviceType = /mobile/i.test(ua) ? "mobile" : "tablet";
    osLabelAr = deviceType === "mobile" ? "هاتف Android" : "لوحي Android";
    osLabelEn = deviceType === "mobile" ? "Android Phone" : "Android Tablet";
  } else if (/windows nt/i.test(ua)) {
    osLabelAr = "جهاز Windows";
    osLabelEn = "Windows PC";
  } else if (/macintosh|mac os x/i.test(ua)) {
    osLabelAr = "جهاز Mac";
    osLabelEn = "macOS Device";
  } else if (/linux|x11|cros/i.test(lower)) {
    osLabelAr = /cros/i.test(lower) ? "جهاز Chromebook" : "جهاز Linux";
    osLabelEn = /cros/i.test(lower) ? "Chromebook" : "Linux Workstation";
  }

  let browserAr = "متصفح ويب";
  let browserEn = "Web Browser";
  if (/edg\//i.test(ua)) {
    browserAr = "متصفح Edge";
    browserEn = "Microsoft Edge";
  } else if (/opr\//i.test(ua) || /opera/i.test(lower)) {
    browserAr = "متصفح Opera";
    browserEn = "Opera";
  } else if (/firefox|fxios/i.test(lower)) {
    browserAr = "متصفح Firefox";
    browserEn = "Firefox";
  } else if (/chrome|crios/i.test(lower) && !/edg\//i.test(ua)) {
    browserAr = "متصفح Chrome";
    browserEn = "Google Chrome";
  } else if (/safari/i.test(lower)) {
    browserAr = "متصفح Safari";
    browserEn = "Safari";
  } else if (/curl|postman|insomnia|node-fetch/i.test(lower)) {
    browserAr = "عميل واجهة برمجية (API)";
    browserEn = "API Client";
  }

  return {
    deviceType,
    label: lang === "ar" ? `${osLabelAr} · ${browserAr}` : `${osLabelEn} · ${browserEn}`,
  };
}
