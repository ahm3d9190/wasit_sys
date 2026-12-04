import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import type { PermissionCode, RecruitmentRequest } from "../../src/shared/types.ts";
import {
  AppError,
  AuthenticationError,
  AuthorizationError,
  ConcurrencyConflictError,
  CSRF_COOKIE_NAME,
  SESSION_ABSOLUTE_MS,
  SESSION_COOKIE_NAME,
  SESSION_IDLE_MS,
  hashToken,
  parseCookies,
  timingSafeStringEqual,
} from "../security.ts";
import {
  findSessionByTokenHash,
  getStore,
  saveStore,
  toPublicUser,
  type InternalUser,
} from "../store.ts";

export interface AuthContext {
  userId: string;
  sessionId: string;
  csrfToken: string;
  user: InternalUser;
  isOwner: boolean;
  roles: string[];
  permissions: PermissionCode[];
}

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthContext;
  }
}

const COUNTRY_SCOPE_ALIASES: string[][] = [
  ["الفلبين", "فلبين", "فلبينية", "فلبيني", "philippines", "filipino"],
  ["إندونيسيا", "اندونيسيا", "إندونيسية", "اندونيسية", "indonesia", "indonesian"],
  ["أوغندا", "اوغندا", "أوغندية", "اوغندية", "uganda", "ugandan"],
  ["كينيا", "كينية", "كيني", "kenya", "kenyan"],
  ["إثيوبيا", "اثيوبيا", "إثيوبية", "اثيوبية", "ethiopia", "ethiopian"],
  ["بنغلاديش", "بنجلاديش", "بنغلاديشي", "bangladesh", "bangladeshi"],
  ["باكستان", "باكستاني", "pakistan", "pakistani"],
  ["الهند", "هندي", "هندية", "india", "indian"],
  ["سريلانكا", "سيريلانكا", "سريلانكية", "sri lanka", "srilanka"],
  ["نيبال", "نيبالي", "nepal", "nepalese"],
  ["فيتنام", "فيتنامية", "vietnam", "vietnamese"],
  ["السودان", "سوداني", "sudan", "sudanese"],
  ["مصر", "مصري", "egypt", "egyptian"],
  ["اليمن", "يمني", "yemen", "yemeni"],
];

export function normCountryToken(val: string | null | undefined): string {
  return (val || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

export function matchesCountryScope(nationality: string | null | undefined, delegateCountry: string | null | undefined): boolean {
  const a = normCountryToken(nationality);
  const b = normCountryToken(delegateCountry);
  if (!b) return true;
  if (!a) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  for (const group of COUNTRY_SCOPE_ALIASES) {
    const normGroup = group.map(normCountryToken);
    if (normGroup.includes(a) && normGroup.includes(b)) return true;
  }
  return false;
}

export function getEffectiveCountryScope(auth: AuthContext): string | null {
  if (auth.isOwner) return null;
  if (auth.user.countryScopedAccess && auth.user.delegateCountry?.trim()) {
    return auth.user.delegateCountry.trim();
  }
  return null;
}

export function isRequestInCountryScope(reqObj: RecruitmentRequest, auth: AuthContext): boolean {
  const scope = getEffectiveCountryScope(auth);
  if (!scope) return true;
  if (reqObj.lineItems.some((li) => matchesCountryScope(li.nationality, scope))) return true;
  if (reqObj.stageRows?.some((sr) => matchesCountryScope(sr.nationality, scope))) return true;
  return false;
}

export function isCandidateInCountryScope(
  cand: {
    nationality?: string | null;
    uploadedByUserId?: string | null;
    uploadedByDelegateName?: string | null;
  },
  auth: AuthContext
): boolean {
  const scope = getEffectiveCountryScope(auth);
  if (!scope) return true;
  if (cand.uploadedByUserId && cand.uploadedByUserId === auth.userId) return true;
  if (cand.uploadedByDelegateName && cand.uploadedByDelegateName === auth.user.fullName) return true;
  return matchesCountryScope(cand.nationality, scope);
}

export function maskPhoneValue(phone: string | null | undefined): string {
  const clean = (phone || "").trim();
  if (!clean) return "••••••";
  return clean.length > 4 ? `••••••${clean.slice(-2)}` : "••••••";
}

export function getEffectiveFieldMasking(auth: AuthContext): {
  hideFinancialAmounts: boolean;
  hideClientPhones: boolean;
  hideSponsorDetails: boolean;
} {
  if (auth.isOwner) {
    return { hideFinancialAmounts: false, hideClientPhones: false, hideSponsorDetails: false };
  }
  return {
    hideFinancialAmounts: Boolean(auth.user.fieldMasking?.hideFinancialAmounts),
    hideClientPhones: Boolean(auth.user.fieldMasking?.hideClientPhones),
    hideSponsorDetails: Boolean(auth.user.fieldMasking?.hideSponsorDetails),
  };
}

export function getClientIp(req: Request): string {
  // Use Express's trust-proxy-aware client IP so rate limiting and audit logs
  // see the real caller behind Nginx/Railway instead of the proxy address.
  return req.ip || req.socket?.remoteAddress || "127.0.0.1";
}

export function isHttpsRequest(req: Request): boolean {
  const proto = req.headers["x-forwarded-proto"]?.toString().toLowerCase() || "";
  const origin = req.headers.origin?.toString().toLowerCase() || "";
  const referer = req.headers.referer?.toString().toLowerCase() || "";
  return (
    req.secure ||
    proto.includes("https") ||
    origin.startsWith("https://") ||
    referer.startsWith("https://") ||
    process.env.NODE_ENV === "production"
  );
}

function extractSessionCandidates(req: Request): Array<{ token: string; viaCookie: boolean }> {
  const candidates: Array<{ token: string; viaCookie: boolean }> = [];
  const authHeader = req.headers.authorization?.toString() || "";
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) candidates.push({ token: bearer, viaCookie: false });
  }
  // Support token via query string for SSE EventSource connections
  const queryToken = typeof req.query?.token === "string" ? req.query.token.trim() : "";
  if (queryToken && !candidates.some((c) => c.token === queryToken)) {
    candidates.push({ token: queryToken, viaCookie: false });
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken && !candidates.some((c) => c.token === cookieToken)) {
    candidates.push({ token: cookieToken, viaCookie: true });
  }
  return candidates;
}

export function extractSessionToken(req: Request): { token: string | null; viaCookie: boolean } {
  const candidates = extractSessionCandidates(req);
  if (candidates.length === 0) return { token: null, viaCookie: false };
  const now = new Date();
  for (const candidate of candidates) {
    const session = findSessionByTokenHash(hashToken(candidate.token));
    if (
      session &&
      !session.isRevoked &&
      now <= new Date(session.expiresAt) &&
      now <= new Date(session.absoluteExpiresAt)
    ) {
      return candidate;
    }
  }
  return candidates[0];
}

export function setAuthCookies(req: Request, res: Response, rawToken: string, csrfToken: string, expiresAt: Date): void {
  const isHttps = isHttpsRequest(req);
  const sameSite = isHttps ? "None" : "Lax";
  const secureFlag = isHttps ? "; Secure; Partitioned" : "";
  const expiresStr = expiresAt.toUTCString();
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=${sameSite}${secureFlag}; Expires=${expiresStr}`,
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; Path=/; SameSite=${sameSite}${secureFlag}; Expires=${expiresStr}`,
  ]);
}

export function clearAuthCookies(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  const sameSite = isHttps ? "None" : "Lax";
  const secureFlag = isHttps ? "; Secure; Partitioned" : "";
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=${sameSite}${secureFlag}; Max-Age=0`,
    `${CSRF_COOKIE_NAME}=; Path=/; SameSite=${sameSite}${secureFlag}; Max-Age=0`,
  ]);
}

export function revokeAllUserSessions(userId: string, exceptSessionId?: string): number {
  const store = getStore();
  let count = 0;
  for (const s of store.sessions) {
    if (s.userId === userId && !s.isRevoked && s.id !== exceptSessionId) {
      s.isRevoked = true;
      count++;
    }
  }
  return count;
}


export function hasAnyPermission(auth: AuthContext, required: PermissionCode[]): boolean {
  if (auth.isOwner) return true;
  const set = new Set(auth.permissions);
  return required.some((p) => set.has(p));
}

export function assertPerm(auth: AuthContext, required: PermissionCode[]): void {
  if (!hasAnyPermission(auth, required)) {
    throw new AuthorizationError(
      `غير مصرح لك بإجراء هذه العملية. الصلاحية المطلوبة: ${required.join(" أو ")}`
    );
  }
}

// ---------------------------------------------------------------------------
// Auth + Rolling Session Cookie Refresh + CSRF Double-Submit Middleware
// ---------------------------------------------------------------------------
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  try {
    const store = getStore();
    const cookies = parseCookies(req.headers.cookie);
    const { token: rawToken, viaCookie } = extractSessionToken(req);
    if (!rawToken) throw new AuthenticationError();

    const tokenHash = hashToken(rawToken);
    const session = findSessionByTokenHash(tokenHash);
    if (!session || session.isRevoked) throw new AuthenticationError();

    const user = store.users.find((u) => u.id === session.userId && !u.deletedAt);
    if (!user || user.status !== "ACTIVE") {
      session.isRevoked = true;
      saveStore();
      clearAuthCookies(req, res);
      throw new AuthenticationError("الحساب غير نشط أو تم تعليقه");
    }

    const now = new Date();
    if (now > new Date(session.absoluteExpiresAt) || now > new Date(session.expiresAt)) {
      session.isRevoked = true;
      saveStore();
      clearAuthCookies(req, res);
      throw new AuthenticationError("انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً");
    }

    // Timing-safe CSRF + Origin/Host validation on all state-changing requests
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const headerCsrf = req.headers["x-csrf-token"]?.toString() || "";
      const cookieCsrf = cookies[CSRF_COOKIE_NAME];
      if (!headerCsrf || !timingSafeStringEqual(headerCsrf, session.csrfToken)) {
        throw new AuthorizationError("فشل التحقق من رمز الحماية CSRF، يرجى تحديث الصفحة");
      }
      if (viaCookie && cookieCsrf && !timingSafeStringEqual(cookieCsrf, session.csrfToken)) {
        throw new AuthorizationError("فشل التحقق من رمز الحماية CSRF، يرجى تحديث الصفحة");
      }
      if (viaCookie || req.headers.origin || req.headers.referer) {
        const expectedHost = (
          req.headers["x-forwarded-host"]?.toString() ||
          req.headers.host ||
          ""
        )
          .split(",")[0]
          .trim()
          .toLowerCase();
        const originHeader = req.headers.origin?.toString() || req.headers.referer?.toString();
        if (originHeader && expectedHost) {
          try {
            const originHost = new URL(originHeader).host.toLowerCase();
            if (originHost !== expectedHost) {
              throw new AuthorizationError("تم رفض الطلب لاختلاف مصدر الاتصال (Origin Mismatch)");
            }
          } catch (originErr) {
            if (originErr instanceof AuthorizationError) throw originErr;
            throw new AuthorizationError("مصدر الطلب غير صالح");
          }
        }
      }
    }

    // Heal stale or missing browser cookie whenever a valid Bearer session is active
    const existingCookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
    const shouldHealCookie = !viaCookie && existingCookieToken && existingCookieToken !== rawToken;

    // Rolling session extension + browser cookie refresh (disabled for strict 15-min Support Access sessions)
    if (!session.isSupportAccess) {
      const userIdleMs =
        user.idleTimeoutMinutes === 0
          ? SESSION_ABSOLUTE_MS
          : typeof user.idleTimeoutMinutes === "number" && [15, 30, 60, 120].includes(user.idleTimeoutMinutes)
            ? user.idleTimeoutMinutes * 60_000
            : SESSION_IDLE_MS;
      const newIdle = new Date(now.getTime() + userIdleMs);
      const absDate = new Date(session.absoluteExpiresAt);
      const capped = newIdle > absDate ? absDate : newIdle;
      if (Math.abs(capped.getTime() - new Date(session.expiresAt).getTime()) > 60_000) {
        session.expiresAt = capped.toISOString();
        saveStore();
        setAuthCookies(req, res, rawToken, session.csrfToken, capped);
      } else if (shouldHealCookie) {
        setAuthCookies(req, res, rawToken, session.csrfToken, new Date(session.expiresAt));
      }
    } else if (shouldHealCookie) {
      setAuthCookies(req, res, rawToken, session.csrfToken, new Date(session.expiresAt));
    }

    const pub = toPublicUser(user, store);
    req.auth = {
      userId: user.id,
      sessionId: session.id,
      csrfToken: session.csrfToken,
      user,
      isOwner: pub.isOfficeOwner,
      roles: pub.roles,
      permissions: pub.permissions,
    };

    const reqFullPath = `${req.baseUrl || ""}${req.path || ""}`;
    const isMutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    const isSseStream = reqFullPath === "/api/events" || req.path === "/events";
    const isLogoutRoute = reqFullPath === "/api/auth/logout" || req.path === "/auth/logout";

    // Enforce systemFrozen lock (423 Locked) for non-Owner REST mutations & SSE while preserving Owner emergency access
    if (store.office?.settings?.systemFrozen && !pub.isOfficeOwner && (isSseStream || (isMutating && !isLogoutRoute))) {
      res.status(423).json({
        code: "SYSTEM_FROZEN",
        error: "النظام مجمّد مؤقتاً — اتصل بالمالك لرفع التجميد",
        message:
          store.office.settings.systemFrozenReason ||
          "تم تجميد النظام مؤقتاً بأمر مالك المكتب",
      });
      return;
    }

    // Universal user-scoped Idempotency-Key protection for all authenticated mutations
    // (guarantees deterministic offline sync replay without duplicate records, stage transitions,
    // automated notifications, or medical exam accounting deductions).
    const rawIdemKey = req.headers["idempotency-key"]?.toString().trim();
    const hasDedicatedIdempotency =
      /^\/api\/offers\/[^/]+\/accept$/.test(reqFullPath) ||
      /^\/api\/finance\/payments$/.test(reqFullPath) ||
      /^\/api\/finance\/payments\/[^/]+\/reverse$/.test(reqFullPath) ||
      /^\/api\/finance\/expenses$/.test(reqFullPath) ||
      /^\/api\/ai\//.test(reqFullPath) ||
      /^\/api\/auth\//.test(reqFullPath);

    if (isMutating && rawIdemKey && !hasDedicatedIdempotency) {
      const idemKey = rawIdemKey.slice(0, 128);
      const endpointKey = `${req.method} ${reqFullPath}`;
      const clientTs = req.headers["x-client-timestamp"]?.toString().slice(0, 64) || null;
      const isOfflineReplay = req.headers["x-offline-queued"]?.toString() === "true";
      const existing = store.idempotencyRecords.find(
        (r) => r.key === idemKey && r.endpoint === endpointKey && r.userId === user.id
      );

      if (existing) {
        if (existing.status === "COMPLETED") {
          res.setHeader("X-Idempotency-Replayed", "true");
          const savedBody =
            existing.responseBody && typeof existing.responseBody === "object" && !Array.isArray(existing.responseBody)
              ? { ...(existing.responseBody as Record<string, unknown>), idempotencyReplayed: true }
              : existing.responseBody;
          res.status(existing.responseCode ?? 200).json(savedBody);
          return;
        }
        const leaseExpired = new Date(existing.leaseExpiresAt) < now;
        if (existing.status === "PROCESSING" && !leaseExpired) {
          throw new ConcurrencyConflictError(
            "العملية قيد التنفيذ حالياً بنفس مفتاح عدم التكرار (Idempotency-Key)"
          );
        }
        existing.status = "PROCESSING";
        existing.leaseExpiresAt = new Date(now.getTime() + 60_000).toISOString();
        existing.clientTimestamp = clientTs || existing.clientTimestamp || null;
        existing.offlineSynced = isOfflineReplay || existing.offlineSynced || false;
        existing.updatedAt = now.toISOString();
        saveStore();
      } else {
        store.idempotencyRecords.unshift({
          key: idemKey,
          endpoint: endpointKey,
          userId: user.id,
          status: "PROCESSING",
          leaseExpiresAt: new Date(now.getTime() + 60_000).toISOString(),
          responseCode: null,
          responseBody: null,
          clientTimestamp: clientTs,
          offlineSynced: isOfflineReplay,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
        if (store.idempotencyRecords.length > 500) store.idempotencyRecords.length = 500;
        saveStore();
      }

      const activeRec = store.idempotencyRecords.find(
        (r) => r.key === idemKey && r.endpoint === endpointKey && r.userId === user.id
      );
      if (activeRec) {
        let finalized = false;
        const origJson = res.json.bind(res);
        res.json = ((body: unknown) => {
          if (!finalized) {
            finalized = true;
            const status = res.statusCode || 200;
            if (status >= 200 && status < 300) {
              activeRec.status = "COMPLETED";
              activeRec.responseCode = status;
              activeRec.responseBody = body;
            } else {
              activeRec.status = "FAILED";
              activeRec.responseCode = status;
              activeRec.responseBody = null;
            }
            activeRec.updatedAt = new Date().toISOString();
            saveStore();
          }
          return origJson(body);
        }) as typeof res.json;

        res.on("finish", () => {
          if (!finalized) {
            finalized = true;
            const status = res.statusCode || 500;
            activeRec.status = status >= 200 && status < 300 ? "COMPLETED" : "FAILED";
            activeRec.responseCode = status;
            activeRec.updatedAt = new Date().toISOString();
            saveStore();
          }
        });
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}

