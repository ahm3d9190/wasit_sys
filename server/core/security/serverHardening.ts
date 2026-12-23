import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { isProductionRuntime } from "../../security.ts";

/**
 * Server-Side Cybersecurity & API Hardening Middleware
 * - Security response headers (CSP, nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options)
 * - Recursive XSS payload sanitization for incoming JSON text fields
 * - Salted SHA-256 verification with constant-time comparison
 * - IP + account brute-force login rate limiter
 * - Origin/Host validation for state-mutating cookie requests
 */

const DANGEROUS_TAG_RE = /<\s*\/?\s*(script|iframe|object|embed|form|base)[^>]*>/gi;
const INLINE_EVENT_RE = /\bon[a-z]+\s*=\s*(?:(['"]).*?\1|[^\s>]+)/gi;
const JS_PROTO_RE = /javascript\s*:/gi;

const SKIP_SANITIZE_KEYS = new Set([
  "password",
  "newPassword",
  "currentPassword",
  "confirmPassword",
  "contentBase64",
  "dataUrl",
  "avatarDataUrl",
  "logoDataUrl",
  "stampDataUrl",
  "signatureDataUrl",
  "sql",
  "stackTrace",
  "rowsJson",
  "vaultKey",
  "masterRecoveryKey",
  "recoveryKey",
  "challengeToken",
  "resetToken",
  "otpCode",
  "token",
]);

export function sanitizeServerString(value: string): string {
  return value
    .replace(DANGEROUS_TAG_RE, "")
    .replace(INLINE_EVENT_RE, "")
    .replace(JS_PROTO_RE, "");
}

function sanitizeDeep(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.length > 200_000) return value; // Skip huge base64 strings
    return sanitizeServerString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDeep(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = SKIP_SANITIZE_KEYS.has(k) ? v : sanitizeDeep(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function applyServerSecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("X-XSS-Protection", "0");

  // HSTS: instruct browsers to always use HTTPS once the app is served over TLS.
  const forwardedProto = (req.headers["x-forwarded-proto"]?.toString() || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (req.secure || forwardedProto === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }

  // Always block framing on API endpoints; on HTML routes enforce X-Frame-Options: DENY
  // only when ENFORCE_FRAME_DENY=true so AI Studio preview iframe remains functional.
  const blockFraming =
    req.path.startsWith("/api/") || process.env.ENFORCE_FRAME_DENY === "true";
  if (blockFraming) {
    res.setHeader("X-Frame-Options", "DENY");
  }

  // Production CSP no longer allows inline scripts. The built SPA loads only
  // external module bundles, so this closes the main XSS execution vector while
  // keeping the relaxed dev policy required by Vite HMR.
  const isProd = isProductionRuntime();
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      isProd
        ? "script-src 'self' blob:"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https: wss:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      ...(isProd ? ["upgrade-insecure-requests"] : []),
      ...(blockFraming ? ["frame-ancestors 'none'"] : []),
    ].join("; ")
  );

  next();
}

export function applyStrictCorsPolicy(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin?.toString().trim();
  if (!origin) {
    next();
    return;
  }

  const hostHeader = (
    req.headers["x-forwarded-host"]?.toString() ||
    req.headers.host ||
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  let isSameOrigin = false;
  try {
    const parsedOrigin = new URL(origin);
    isSameOrigin = Boolean(hostHeader && parsedOrigin.host.toLowerCase() === hostHeader);
  } catch {
    isSameOrigin = false;
  }

  const allowlist = (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const isAllowlisted = allowlist.includes(origin.toLowerCase());

  if (isSameOrigin || isAllowlisted) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-CSRF-Token, X-Dev-CSRF-Token, X-Dev-Session, Idempotency-Key, X-Client-Timestamp, X-Offline-Queued"
    );
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  if (req.path.startsWith("/api/") || req.method === "OPTIONS") {
    res.status(403).json({
      code: "CORS_ORIGIN_FORBIDDEN",
      error: "تم رفض الطلب: مصدر الاتصال (Origin) غير مصرح به",
    });
    return;
  }

  next();
}

export function sanitizeJsonBodyMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (
    req.body &&
    typeof req.body === "object" &&
    !req.path.startsWith("/dev/sql") &&
    !req.path.startsWith("/api/dev/sql") &&
    !req.path.startsWith("/dev/backup/restore") &&
    !req.path.startsWith("/api/dev/backup/restore")
  ) {
    req.body = sanitizeDeep(req.body);
  }
  next();
}

export function hashSaltedSha256(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = crypto.createHash("sha256").update(`${salt}:${plain}`, "utf8").digest("hex");
  return `sha256$${salt}$${digest}`;
}

export function verifySaltedSha256(plain: string, storedHash: string): boolean {
  if (!storedHash || !plain) return false;

  // Format: sha256$<saltHex>$<digestHex>
  if (storedHash.startsWith("sha256$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const actualHex = crypto.createHash("sha256").update(`${salt}:${plain}`, "utf8").digest("hex");
    try {
      const a = Buffer.from(actualHex, "hex");
      const b = Buffer.from(expectedHex, "hex");
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  // Also support plain 64-char hex sha256 if externally provisioned
  if (/^[a-f0-9]{64}$/i.test(storedHash)) {
    const actualHex = crypto.createHash("sha256").update(plain, "utf8").digest("hex");
    const a = Buffer.from(actualHex, "hex");
    const b = Buffer.from(storedHash.toLowerCase(), "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  return false;
}

export function verifyConstantTimeSecret(plain: string, envSecret: string): boolean {
  if (!plain || !envSecret) return false;
  // Structured hashes must only be verified via verifySaltedSha256
  if (envSecret.startsWith("sha256$") || /^[a-f0-9]{64}$/i.test(envSecret)) {
    return false;
  }
  const a = crypto.createHash("sha256").update(plain, "utf8").digest();
  const b = crypto.createHash("sha256").update(envSecret, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

export function verifySameOriginRequest(req: Request): boolean {
  const origin = req.headers.origin || req.headers.referer;
  const host = (req.headers["x-forwarded-host"] as string) || req.headers.host || "";
  if (!host) return false;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = host.split(",")[0].trim().toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export function getClientIp(req: Request): string {
  // Rely on Express's trust-proxy-validated req.ip rather than raw X-Forwarded-For header
  return req.ip || req.socket?.remoteAddress || "127.0.0.1";
}

export function isBlockedInternalHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host === "0.0.0.0" ||
    host.startsWith("169.254.") ||
    host.startsWith("100.100.100.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host === "::" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("::ffff:127.") ||
    host.startsWith("::ffff:10.") ||
    host.startsWith("::ffff:169.254.") ||
    host.startsWith("::ffff:192.168.")
  ) {
    return true;
  }
  return false;
}

export function isLoopbackHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.startsWith("127.") ||
    host === "::1"
  );
}

export function validateSafeOutboundHttpUrl(
  rawUrl: string,
  options?: { allowHttpLocalhost?: boolean; label?: string }
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL for ${options?.label || "outbound request"}`);
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = isLoopbackHostname(host);
  const allowLocal = Boolean(options?.allowHttpLocalhost);

  if (parsed.username || parsed.password) {
    throw new Error(`Embedded credentials are not allowed in ${options?.label || "URL"}`);
  }

  if (isBlockedInternalHostname(host)) {
    throw new Error(`Private or metadata host blocked for ${options?.label || "outbound request"}`);
  }

  if (isLoopback) {
    if (!allowLocal) {
      throw new Error(`Loopback host blocked for ${options?.label || "outbound request"}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Unsupported protocol for ${options?.label || "outbound request"}`);
    }
    return parsed;
  }

  const isHttps = parsed.protocol === "https:";
  const allowDevHttp = !isProductionRuntime() && allowLocal && parsed.protocol === "http:";
  if (!isHttps && !allowDevHttp) {
    throw new Error(`Outbound URL must use HTTPS for ${options?.label || "security"}`);
  }

  return parsed;
}

interface BruteForceBucket {
  failures: number[];
  lockedUntil: number;
}

export class BruteForceLimiter {
  private buckets = new Map<string, BruteForceBucket>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly lockMs: number;

  constructor(options?: { maxAttempts?: number; windowMs?: number; lockMs?: number }) {
    this.maxAttempts = options?.maxAttempts ?? 5;
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
    this.lockMs = options?.lockMs ?? 15 * 60 * 1000;
  }

  private key(ip: string, identifier: string): string {
    return `${ip.trim().toLowerCase()}|${identifier.trim().toLowerCase()}`;
  }

  check(ip: string, identifier: string): { blocked: boolean; retryAfterSeconds: number; attempts: number } {
    const k = this.key(ip, identifier);
    const now = Date.now();
    const bucket = this.buckets.get(k);
    if (!bucket) return { blocked: false, retryAfterSeconds: 0, attempts: 0 };

    if (bucket.lockedUntil > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.ceil((bucket.lockedUntil - now) / 1000),
        attempts: bucket.failures.length,
      };
    }

    bucket.failures = bucket.failures.filter((ts) => now - ts <= this.windowMs);
    return { blocked: false, retryAfterSeconds: 0, attempts: bucket.failures.length };
  }

  recordFailure(ip: string, identifier: string): { lockedNow: boolean; attempts: number; retryAfterSeconds: number } {
    const k = this.key(ip, identifier);
    const now = Date.now();
    const bucket = this.buckets.get(k) || { failures: [], lockedUntil: 0 };
    bucket.failures = bucket.failures.filter((ts) => now - ts <= this.windowMs);
    bucket.failures.push(now);

    let lockedNow = false;
    if (bucket.failures.length >= this.maxAttempts) {
      bucket.lockedUntil = now + this.lockMs;
      lockedNow = true;
    }
    this.buckets.set(k, bucket);
    return {
      lockedNow,
      attempts: bucket.failures.length,
      retryAfterSeconds: lockedNow ? Math.ceil(this.lockMs / 1000) : 0,
    };
  }

  recordSuccess(ip: string, identifier: string): void {
    this.buckets.delete(this.key(ip, identifier));
  }
}
