import type { TelemetryErrorEntry, TelemetryErrorSource } from "../../shared/types.ts";

export interface ParsedStackFrame {
  filePath: string;
  functionName: string;
  lineNumber: number | null;
  columnNumber: number | null;
}

export function parseStackTraceLocation(stack?: string, fallbackFile?: string, fallbackLine?: number, fallbackCol?: number): ParsedStackFrame {
  const defaultFrame: ParsedStackFrame = {
    filePath: fallbackFile || "unknown",
    functionName: "<anonymous>",
    lineNumber: typeof fallbackLine === "number" && Number.isFinite(fallbackLine) ? fallbackLine : null,
    columnNumber: typeof fallbackCol === "number" && Number.isFinite(fallbackCol) ? fallbackCol : null,
  };

  if (!stack || typeof stack !== "string") return defaultFrame;

  const lines = stack
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  for (const line of lines) {
    // Skip internal telemetry frame lines
    if (line.includes("errorTracker.ts")) continue;

    // Chrome / V8 format: at FunctionName (https://host/src/views/Foo.tsx:42:15)
    const v8Match = line.match(/^at\s+(?:(.+?)\s+\()?((?:https?:\/\/[^/]+)?\/?[^():\s]+(?:\.[a-zA-Z0-9]+)?(?:\?[^():\s]+)?):(\d+):(\d+)\)?$/);
    if (v8Match) {
      return {
        functionName: (v8Match[1] || "<anonymous>").trim(),
        filePath: cleanFilePath(v8Match[2]),
        lineNumber: Number(v8Match[3]),
        columnNumber: Number(v8Match[4]),
      };
    }

    // Firefox / Safari format: funcName@https://host/src/App.tsx:120:9
    const ffMatch = line.match(/^([^@]*)@((?:https?:\/\/[^/]+)?\/?[^@:\s]+):(\d+):(\d+)$/);
    if (ffMatch) {
      return {
        functionName: (ffMatch[1] || "<anonymous>").trim(),
        filePath: cleanFilePath(ffMatch[2]),
        lineNumber: Number(ffMatch[3]),
        columnNumber: Number(ffMatch[4]),
      };
    }
  }

  return defaultFrame;
}

function cleanFilePath(raw: string): string {
  return raw
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/\?.*$/, "")
    .replace(/^\/+/, "");
}

const recentFingerprints = new Map<string, number>();
let installed = false;

export interface ClientErrorPayload {
  source: TelemetryErrorSource;
  errorType: string;
  message: string;
  filePath?: string;
  functionName?: string;
  lineNumber?: number | null;
  columnNumber?: number | null;
  route?: string;
  stackTrace?: string;
  meta?: Record<string, unknown>;
}

export function reportClientTelemetryError(payload: ClientErrorPayload): void {
  if (typeof window === "undefined") return;

  const message = (payload.message || "Unknown client error").slice(0, 800);
  // Ignore noisy browser ResizeObserver or aborted HMR WebSocket messages
  if (
    message.includes("ResizeObserver loop") ||
    message.includes("WebSocket closed without opened")
  ) {
    return;
  }

  const parsed = parseStackTraceLocation(
    payload.stackTrace,
    payload.filePath,
    payload.lineNumber ?? undefined,
    payload.columnNumber ?? undefined
  );

  const fingerprint = `${payload.source}|${payload.errorType}|${parsed.filePath}:${parsed.lineNumber}|${message.slice(0, 120)}`;
  const now = Date.now();
  const prev = recentFingerprints.get(fingerprint);
  if (prev && now - prev < 5000) return;
  recentFingerprints.set(fingerprint, now);

  const route =
    payload.route ||
    `${window.location.pathname}${window.location.hash || ""}` ||
    "/";

  const body = JSON.stringify({
    source: payload.source,
    errorType: payload.errorType || "Error",
    message,
    filePath: payload.filePath ? cleanFilePath(payload.filePath) : parsed.filePath,
    functionName: payload.functionName || parsed.functionName,
    lineNumber: payload.lineNumber ?? parsed.lineNumber,
    columnNumber: payload.columnNumber ?? parsed.columnNumber,
    route,
    stackTrace: (payload.stackTrace || "").slice(0, 6000),
    meta: payload.meta,
  });

  try {
    void fetch("/api/telemetry/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {
      // Never cascade telemetry errors into user-visible failures
    });
  } catch {
    // Silently ignore transport failure
  }
}

export function installGlobalErrorTrackers(): () => void {
  if (typeof window === "undefined" || installed) return () => {};
  installed = true;

  const onError = (event: ErrorEvent) => {
    const err = event.error instanceof Error ? event.error : null;
    reportClientTelemetryError({
      source: "FRONTEND_RUNTIME",
      errorType: err?.name || "RuntimeError",
      message: err?.message || event.message || "Unhandled window error",
      filePath: event.filename || undefined,
      lineNumber: event.lineno || undefined,
      columnNumber: event.colno || undefined,
      stackTrace: err?.stack || `${event.filename || "window"}:${event.lineno || 0}:${event.colno || 0}`,
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    // Expected offline queuing is normal operational flow, never a software bug
    if (
      (reason instanceof Error && reason.name === "OfflineQueuedError") ||
      (typeof reason === "object" &&
        reason !== null &&
        (reason as { code?: unknown }).code === "OFFLINE_QUEUED")
    ) {
      return;
    }
    const isErr = reason instanceof Error;
    reportClientTelemetryError({
      source: "FRONTEND_PROMISE",
      errorType: isErr ? reason.name : "UnhandledPromiseRejection",
      message: isErr ? reason.message : typeof reason === "string" ? reason : JSON.stringify(reason || "Promise rejected"),
      stackTrace: isErr ? reason.stack : undefined,
    });
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    installed = false;
  };
}

export function buildErrorFixPrompt(entry: TelemetryErrorEntry): string {
  const location = entry.lineNumber
    ? `${entry.filePath}:${entry.lineNumber}${entry.columnNumber ? `:${entry.columnNumber}` : ""}`
    : entry.filePath;

  return [
    `تقرير إصلاح خطأ برمجي — نظام وسيط التعاون (WASIT)`,
    `================================================`,
    `المصدر: ${entry.source}`,
    `نوع الخطأ: ${entry.errorType}`,
    `الرسالة: ${entry.message}`,
    `الموقع الدقيق (ملف:سطر:عمود): ${location}`,
    `الدالة / المكون: ${entry.functionName}`,
    `المسار النشط: ${entry.route}`,
    `عدد التكرارات: ${entry.occurrences}`,
    `آخر ظهور: ${entry.lastSeenAt}`,
    ``,
    `المطلوب:`,
    `افحص الملف "${entry.filePath}" عند السطر ${entry.lineNumber ?? "غير محدد"} داخل الدالة "${entry.functionName}" وأصلح سبب الخطأ المذكور أعلاه دون كسر الوحدات الأخرى.`,
    ``,
    `Stack Trace:`,
    entry.stackTrace || "(لا يوجد Stack Trace متاح)",
  ].join("\n");
}
