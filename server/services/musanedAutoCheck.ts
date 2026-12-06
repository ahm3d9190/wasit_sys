import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";

export interface MusanedAutoVerifyInput {
  nationalId: string;
  hijriDate: string;
  requestNo: string;
  mode: "visible" | "background";
}

export interface MusanedAutoVerifyResult {
  ok: boolean;
  statusSummary: string;
  rawResultText: string;
  checkedAt: string;
  needsVisibleMode?: boolean;
  errorMessage?: string;
}

const MUSANED_URLS = [
  "https://musaned.com.sa/services/visa-status",
  "https://musaned.gov.sa/ar/visa-status-inquiry",
];

/**
 * Normalizes Hijri date strings into Musaned's required `DD/MM/YYYY` format.
 * Supports `YYYY/MM/DD`, `YYYY-MM-DD`, `DD/MM/YYYY`, and `DD-MM-YYYY`.
 */
export function normalizeHijriDateToDdMmYyyy(raw: string): string {
  const cleaned = raw.trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const parts = cleaned.split(/[\/\-.\s]+/).filter(Boolean);
  if (parts.length !== 3) return cleaned;

  const [p0, p1, p2] = parts;
  if (p0.length === 4) {
    // YYYY/MM/DD -> DD/MM/YYYY
    return `${p2.padStart(2, "0")}/${p1.padStart(2, "0")}/${p0}`;
  }
  if (p2.length === 4) {
    // DD/MM/YYYY
    return `${p0.padStart(2, "0")}/${p1.padStart(2, "0")}/${p2}`;
  }
  return cleaned;
}

async function launchSystemBrowser(headless: boolean): Promise<Browser> {
  const launchAttempts: Array<{ channel?: "msedge" | "chrome"; executablePath?: string }> = [
    { channel: "msedge" },
    { channel: "chrome" },
  ];

  const windowsPaths = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const exePath of windowsPaths) {
    if (fs.existsSync(exePath)) {
      launchAttempts.push({ executablePath: exePath });
    }
  }

  let lastErr: unknown = null;
  for (const attempt of launchAttempts) {
    try {
      return await chromium.launch({
        headless,
        ...attempt,
        args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `تعذر تشغيل متصفح Edge أو Chrome المحلي للتحقق من مساند: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`
  );
}

async function hasCaptchaOrWafGate(page: Page): Promise<boolean> {
  try {
    const bodyText = await page.evaluate(() => (document.body?.innerText || "").toLowerCase());
    const hasCaptchaFrame = await page
      .locator(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], [class*="captcha"], #cf-challenge-running'
      )
      .count();
    if (hasCaptchaFrame > 0) return true;
    return (
      bodyText.includes("verify you are human") ||
      bodyText.includes("cloudflare") ||
      bodyText.includes("access denied") ||
      bodyText.includes("captcha") ||
      bodyText.includes("تحقق أنك إنسان")
    );
  } catch {
    return false;
  }
}

async function fillRobustInput(
  page: Page,
  selectors: string[],
  value: string
): Promise<boolean> {
  for (const selector of selectors) {
    const loc = page.locator(selector).first();
    try {
      if ((await loc.count()) > 0 && (await loc.isVisible())) {
        await loc.click({ timeout: 3000 });
        await loc.fill("");
        await loc.type(value, { delay: 25 });
        await loc.dispatchEvent("input");
        await loc.dispatchEvent("change");
        await loc.dispatchEvent("blur");
        return true;
      }
    } catch {
      // try next selector
    }
  }
  return false;
}

/**
 * Runs automatic Musaned Visa Status Inquiry using the local Windows Edge/Chrome browser.
 * In `visible` mode, keeps the browser open up to 90s if Captcha appears so the user can complete it.
 */
export async function runMusanedAutoVerify(
  input: MusanedAutoVerifyInput
): Promise<MusanedAutoVerifyResult> {
  const checkedAt = new Date().toISOString();
  const nationalId = input.nationalId.trim();
  const requestNo = input.requestNo.trim();
  const hijriDate = normalizeHijriDateToDdMmYyyy(input.hijriDate);

  if (!nationalId || !hijriDate || !requestNo) {
    return {
      ok: false,
      statusSummary: "يرجى تعبئة الحقول الثلاثة المطلوبة (رقم الهوية، التاريخ الهجري، رقم طلب مساند)",
      rawResultText: "",
      checkedAt,
      errorMessage: "حقول التحقق غير مكتملة",
    };
  }

  if (/^REQ-/i.test(requestNo)) {
    return {
      ok: false,
      statusSummary:
        "رقم طلب مساند يجب أن يكون رقم الطلب في منصة مساند وليس رمز الطلب الداخلي REQ-...",
      rawResultText: "",
      checkedAt,
      errorMessage:
        "رقم طلب مساند يجب أن يكون رقم الطلب في منصة مساند وليس رمز الطلب الداخلي REQ-...",
    };
  }

  const isBackground = input.mode === "background";
  let browser: Browser | null = null;

  try {
    browser = await launchSystemBrowser(isBackground);
    const context = await browser.newContext({
      locale: "ar-SA",
      viewport: { width: 1280, height: 840 },
    });
    const page = await context.newPage();

    let loaded = false;
    for (const url of MUSANED_URLS) {
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
        loaded = true;
        break;
      } catch {
        // try fallback URL
      }
    }

    if (!loaded) {
      return {
        ok: false,
        statusSummary: "تعذر الوصول إلى صفحة الاستعلام في منصة مساند",
        rawResultText: "",
        checkedAt,
        errorMessage: "تعذر فتح رابط مساند",
      };
    }

    await page.waitForTimeout(1500);

    if (isBackground && (await hasCaptchaOrWafGate(page))) {
      return {
        ok: false,
        needsVisibleMode: true,
        statusSummary:
          "تتطلب منصة مساند تحقق أمان (Captcha) — يرجى الضغط على «تحقق أوتوماتيكي (مشاهدة العملية)» لإتمام التحقق.",
        rawResultText: "",
        checkedAt,
      };
    }

    const idFilled = await fillRobustInput(
      page,
      [
        'input[placeholder*="الهوية"]',
        'input[placeholder*="الإقامة"]',
        'input[placeholder*="National"]',
        'input[placeholder*="ID"]',
        'input[name*="id" i]',
        'input[name*="identity" i]',
        'input[formcontrolname*="id" i]',
        "form input:nth-of-type(1)",
      ],
      nationalId
    );

    const dateFilled = await fillRobustInput(
      page,
      [
        'input[placeholder*="تاريخ"]',
        'input[placeholder*="الميلاد"]',
        'input[placeholder*="DD/MM/YYYY"]',
        'input[placeholder*="Date"]',
        'input[name*="birth" i]',
        'input[name*="date" i]',
        'input[formcontrolname*="date" i]',
        "form input:nth-of-type(2)",
      ],
      hijriDate
    );

    const reqFilled = await fillRobustInput(
      page,
      [
        'input[placeholder*="رقم الطلب"]',
        'input[placeholder*="Request"]',
        'input[name*="request" i]',
        'input[name*="order" i]',
        'input[formcontrolname*="request" i]',
        "form input:nth-of-type(3)",
      ],
      requestNo
    );

    if (!idFilled || !dateFilled || !reqFilled) {
      if (isBackground) {
        return {
          ok: false,
          needsVisibleMode: true,
          statusSummary:
            "لم تظهر حقول الاستعلام في الخلفية (قد يتطلب الموقع تحقق Captcha) — جرّب «مشاهدة العملية».",
          rawResultText: "",
          checkedAt,
        };
      }
    }

    const submitSelectors = [
      'button:has-text("بحث")',
      'button:has-text("استعلام")',
      'button:has-text("Search")',
      'button[type="submit"]',
      'input[type="submit"]',
    ];
    for (const sel of submitSelectors) {
      const btn = page.locator(sel).first();
      if ((await btn.count()) > 0 && (await btn.isVisible())) {
        await btn.click({ timeout: 4000 }).catch(() => {});
        break;
      }
    }

    const maxWaitMs = isBackground ? 20_000 : 90_000;
    const pollIntervalMs = 1500;
    const deadline = Date.now() + maxWaitMs;
    let extractedText = "";

    while (Date.now() < deadline) {
      await page.waitForTimeout(pollIntervalMs);

      if (isBackground && (await hasCaptchaOrWafGate(page))) {
        return {
          ok: false,
          needsVisibleMode: true,
          statusSummary:
            "تتطلب منصة مساند تحقق أمان (Captcha) — يرجى الضغط على «تحقق أوتوماتيكي (مشاهدة العملية)».",
          rawResultText: "",
          checkedAt,
        };
      }

      const candidateText = await page.evaluate(() => {
        const resultSelectors = [
          '[class*="result" i]',
          '[class*="status" i]',
          '[class*="alert" i]',
          '[role="alert"]',
          ".visa-status",
          "table",
        ];
        for (const sel of resultSelectors) {
          const el = document.querySelector(sel);
          const txt = el?.textContent?.replace(/\s+/g, " ").trim() || "";
          if (
            txt.length > 8 &&
            (txt.includes("التأشيرة") ||
              txt.includes("صادرة") ||
              txt.includes("سارية") ||
              txt.includes("لا توجد بيانات") ||
              txt.includes("غير موجود") ||
              txt.includes("قيد") ||
              txt.includes("ملغ") ||
              txt.includes("Visa") ||
              txt.includes("Status") ||
              txt.includes("No data"))
          ) {
            return txt.slice(0, 800);
          }
        }
        return "";
      });

      if (candidateText) {
        extractedText = candidateText;
        break;
      }
    }

    if (!extractedText) {
      return {
        ok: false,
        needsVisibleMode: isBackground,
        statusSummary: isBackground
          ? "انتهت مهلة الانتظار في الخلفية — جرّب «مشاهدة العملية» للتحقق مباشرة."
          : "لم يتم رصد نتيجة واضحة من مساند خلال المهلة المحددة.",
        rawResultText: "",
        checkedAt,
      };
    }

    return {
      ok: true,
      statusSummary: extractedText,
      rawResultText: extractedText,
      checkedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "تعذر إتمام التحقق الأوتوماتيكي من مساند";
    return {
      ok: false,
      statusSummary: msg,
      rawResultText: "",
      checkedAt,
      errorMessage: msg,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

