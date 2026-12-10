import express from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { requireAuth } from "../middleware/auth.ts";
import { AuthorizationError, decryptSensitiveField, encryptSensitiveField } from "../security.ts";
import { getStore, saveStore } from "../store.ts";

function assertManagerOrOwner(req: express.Request): void {
  const isGm = req.auth?.roles?.includes("General Manager");
  if (!req.auth?.isOwner && !isGm) {
    throw new AuthorizationError("غير مصرح لك بتعديل إعدادات ربط Google Drive");
  }
}

const GOOGLE_DRIVE_SCOPE =
  "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email";
const GOOGLE_DRIVE_CALLBACK_PATH = "/api/integrations/google-drive/callback";
const OAUTH_STATE_TTL_MS = 10 * 60_000;
const EPHEMERAL_OAUTH_STATE_SECRET = crypto.randomBytes(32).toString("hex");

interface PendingDriveOAuthState {
  userId: string;
  redirectUri: string;
  createdAt: number;
}

interface SignedOAuthStatePayload {
  sid: string;
  uid: string;
  ruri: string;
  exp: number;
}

const pendingOAuthStates = new Map<string, PendingDriveOAuthState>();
const consumedOAuthStates = new Map<string, number>();

function cleanExpiredStates(): void {
  const now = Date.now();
  const cutoff = now - OAUTH_STATE_TTL_MS;
  for (const [key, val] of pendingOAuthStates) {
    if (val.createdAt < cutoff) pendingOAuthStates.delete(key);
  }
  for (const [sid, exp] of consumedOAuthStates) {
    if (exp < now) consumedOAuthStates.delete(sid);
  }
}

function ensureGoogleEnvLoaded(): void {
  if (
    !process.env.GOOGLE_CLIENT_ID ||
    !process.env.GOOGLE_CLIENT_SECRET ||
    !process.env.GOOGLE_REDIRECT_URI
  ) {
    const envLocal = path.resolve(process.cwd(), ".env.local");
    if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal, override: true });
  }
}

function getOAuthStateSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    EPHEMERAL_OAUTH_STATE_SECRET
  );
}

function resolveRequestOrigin(req: express.Request): string {
  const forwardedHost = req.headers["x-forwarded-host"]?.toString().split(",")[0].trim();
  const rawHost = (forwardedHost || req.get("host") || req.headers.host || "localhost:3000")
    .split(",")[0]
    .trim();

  const forwardedProto = req.headers["x-forwarded-proto"]
    ?.toString()
    .split(",")[0]
    .trim()
    .toLowerCase();
  let proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : req.secure
        ? "https"
        : (req.protocol || "http").toLowerCase();

  // Guard against proxies that omit x-forwarded-proto when the browser itself is on HTTPS
  if (!forwardedProto) {
    const candidateHeader = req.headers.origin?.toString().trim() || req.headers.referer?.toString().trim();
    if (candidateHeader) {
      try {
        const parsed = new URL(candidateHeader);
        if (parsed.protocol === "https:" && parsed.host.toLowerCase() === rawHost.toLowerCase()) {
          proto = "https";
        }
      } catch {
        // ignore malformed Origin/Referer header
      }
    }
  }

  const hostnameOnly = rawHost.replace(/:\d+$/, "").toLowerCase();
  const isLocalHost =
    hostnameOnly === "localhost" ||
    hostnameOnly === "127.0.0.1" ||
    hostnameOnly === "::1" ||
    hostnameOnly === "[::1]" ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostnameOnly);
  if (!forwardedProto && !isLocalHost && proto === "http") {
    proto = "https";
  }

  const normalizedHost =
    proto === "https"
      ? rawHost.replace(/:443$/, "")
      : proto === "http"
        ? rawHost.replace(/:80$/, "")
        : rawHost;

  return `${proto}://${normalizedHost}`.replace(/\/+$/, "");
}

function resolveGoogleRedirectUri(req: express.Request): string {
  const configured = (process.env.GOOGLE_REDIRECT_URI || "").trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return configured.replace(/\/+$/, "");
      }
    } catch {
      // Ignore invalid GOOGLE_REDIRECT_URI and fall back to the actual request origin
    }
  }
  return `${resolveRequestOrigin(req)}${GOOGLE_DRIVE_CALLBACK_PATH}`;
}

function createSignedOAuthState(userId: string, redirectUri: string): string {
  const sid = crypto.randomBytes(16).toString("hex");
  const payload: SignedOAuthStatePayload = {
    sid,
    uid: userId,
    ruri: redirectUri,
    exp: Date.now() + OAUTH_STATE_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(payloadB64)
    .digest("base64url");
  pendingOAuthStates.set(sid, {
    userId,
    redirectUri,
    createdAt: Date.now(),
  });
  return `${payloadB64}.${sigB64}`;
}

function verifyOAuthState(stateToken: string): { userId: string; redirectUri: string } | null {
  cleanExpiredStates();

  // Backward-compatible lookup if a plain random state exists in memory
  const legacyPending = pendingOAuthStates.get(stateToken);
  if (legacyPending) {
    pendingOAuthStates.delete(stateToken);
    return { userId: legacyPending.userId, redirectUri: legacyPending.redirectUri };
  }

  const dotIdx = stateToken.indexOf(".");
  if (dotIdx <= 0) return null;
  const payloadB64 = stateToken.slice(0, dotIdx);
  const sigB64 = stateToken.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(payloadB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSigB64, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<SignedOAuthStatePayload>;
    if (
      typeof parsed.sid !== "string" ||
      typeof parsed.uid !== "string" ||
      typeof parsed.ruri !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    if (consumedOAuthStates.has(parsed.sid)) {
      return null;
    }
    pendingOAuthStates.delete(parsed.sid);
    consumedOAuthStates.set(parsed.sid, parsed.exp);
    return { userId: parsed.uid, redirectUri: parsed.ruri };
  } catch {
    return null;
  }
}

export function registerIntegrationRoutes(router: express.Router): void {
  /**
   * GET /api/integrations/google-drive/auth
   * Initiates server-side Google Drive OAuth 2.0 flow using GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET.
   * Returns { configured: false, missingKeys } calmly if env vars are not yet set.
   */
  router.get("/integrations/google-drive/auth", requireAuth, (req, res, next) => {
    try {
      assertManagerOrOwner(req);
    } catch (err) {
      next(err);
      return;
    }
    ensureGoogleEnvLoaded();
    const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
    const missingKeys: string[] = [];
    if (!clientId) missingKeys.push("GOOGLE_CLIENT_ID");
    if (!clientSecret) missingKeys.push("GOOGLE_CLIENT_SECRET");

    if (missingKeys.length > 0) {
      res.json({
        configured: false,
        missingKeys,
        messageAr:
          "مفاتيح ربط Google Drive OAuth 2.0 غير مضبوطة على الخادم بعد. يرجى إضافتها إلى ملف البيئة (.env.local).",
      });
      return;
    }

    cleanExpiredStates();
    const redirectUri = resolveGoogleRedirectUri(req);
    const state = createSignedOAuthState(req.auth!.userId, redirectUri);

    const loginHint = typeof req.query.login_hint === "string" ? req.query.login_hint.trim() : "";
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_DRIVE_SCOPE,
      access_type: "offline",
      prompt: "consent select_account",
      state,
    });
    if (loginHint) params.set("login_hint", loginHint);

    res.json({
      configured: true,
      redirectUri,
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    });
  });

  /**
   * GET /api/integrations/google-drive/callback
   * Exchanges Google OAuth 2.0 authorization code for an access token server-side
   * and notifies the opener window securely via window.opener.postMessage.
   */
  router.get("/integrations/google-drive/callback", async (req, res) => {
    ensureGoogleEnvLoaded();
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const oauthErr = typeof req.query.error === "string" ? req.query.error : "";

    const sendPopupCloseHtml = (statusCode: number, payload: Record<string, unknown>) => {
      const nonce = crypto.randomBytes(16).toString("hex");
      const safeJson = JSON.stringify(payload)
        .replace(/</g, "\\u003c")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'self'; object-src 'none'`
      );
      res
        .status(statusCode)
        .type("html")
        .send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Google Drive OAuth</title></head><body style="font-family:sans-serif;text-align:center;padding:32px;background:#f8fafc;color:#0f172a">
        <p>${payload.ok ? "تم ربط Google Drive بنجاح — جارٍ إغلاق النافذة..." : "تعذر إكمال الربط — يمكنك إغلاق هذه النافذة."}</p>
        <script nonce="${nonce}">
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.postMessage(${safeJson}, window.location.origin);
            }
          } catch (e) {}
          window.close();
        </script>
      </body></html>`);
    };

    if (oauthErr || !code || !state) {
      sendPopupCloseHtml(400, {
        type: "WASIT_DRIVE_OAUTH_ERROR",
        ok: false,
        error: oauthErr || "تم إلغاء تفويض Google Drive",
      });
      return;
    }

    const pending = verifyOAuthState(state);
    if (!pending) {
      sendPopupCloseHtml(400, {
        type: "WASIT_DRIVE_OAUTH_ERROR",
        ok: false,
        error: "انتهت صلاحية جلسة التفويض، يرجى المحاولة مجدداً",
      });
      return;
    }

    const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) {
      sendPopupCloseHtml(500, {
        type: "WASIT_DRIVE_OAUTH_ERROR",
        ok: false,
        error: "إعدادات Google OAuth غير مكتملة على الخادم",
      });
      return;
    }

    const redirectUri = pending.redirectUri || resolveGoogleRedirectUri(req);

    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };
      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || tokenJson.error || "فشل استبدال رمز التفويض من Google");
      }

      let email = "";
      try {
        const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        if (userInfoRes.ok) {
          const info = (await userInfoRes.json()) as { email?: string };
          if (info.email) email = info.email;
        }
      } catch {
        // email optional
      }

      const store = getStore();
      const prev = store.googleDriveIntegration;
      const expiryDate =
        typeof tokenJson.expires_in === "number" ? Date.now() + tokenJson.expires_in * 1000 : null;
      store.googleDriveIntegration = {
        connectedEmail: email || prev?.connectedEmail || store.office.settings?.googleDriveSyncEmail || store.office.email || "",
        encryptedAccessToken: encryptSensitiveField(tokenJson.access_token),
        encryptedRefreshToken: tokenJson.refresh_token
          ? encryptSensitiveField(tokenJson.refresh_token)
          : prev?.encryptedRefreshToken || null,
        expiryDate,
        connectedAt: new Date().toISOString(),
      };
      saveStore();

      sendPopupCloseHtml(200, {
        type: "WASIT_DRIVE_OAUTH_SUCCESS",
        ok: true,
        accessToken: tokenJson.access_token,
        email: store.googleDriveIntegration.connectedEmail,
      });
    } catch (err) {
      sendPopupCloseHtml(500, {
        type: "WASIT_DRIVE_OAUTH_ERROR",
        ok: false,
        error: err instanceof Error ? err.message : "تعذر إتمام ربط Google Drive",
      });
    }
  });

  /**
   * GET /api/integrations/google-drive/status
   * Hydrates persisted Google Drive connection across refreshes & server restarts,
   * refreshing access_token automatically if expired.
   */
  router.get("/integrations/google-drive/status", requireAuth, async (_req, res) => {
    const store = getStore();
    const saved = store.googleDriveIntegration;
    if (!saved || !saved.encryptedAccessToken) {
      res.json({ connected: false, email: null, accessToken: null });
      return;
    }

    let accessToken = decryptSensitiveField(saved.encryptedAccessToken);
    const isExpired = Boolean(saved.expiryDate && Date.now() >= saved.expiryDate - 60_000);

    if (isExpired && saved.encryptedRefreshToken) {
      if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        const envLocal = path.resolve(process.cwd(), ".env.local");
        if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal, override: true });
      }
      const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
      const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
      const refreshToken = decryptSensitiveField(saved.encryptedRefreshToken);

      if (clientId && clientSecret && refreshToken) {
        try {
          const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              refresh_token: refreshToken,
              grant_type: "refresh_token",
            }),
          });
          if (refreshRes.ok) {
            const refreshed = (await refreshRes.json()) as {
              access_token?: string;
              expires_in?: number;
            };
            if (refreshed.access_token) {
              accessToken = refreshed.access_token;
              saved.encryptedAccessToken = encryptSensitiveField(accessToken);
              if (typeof refreshed.expires_in === "number") {
                saved.expiryDate = Date.now() + refreshed.expires_in * 1000;
              }
              saveStore();
            }
          }
        } catch {
          // keep existing token if transient error
        }
      }
    }

    res.json({
      connected: Boolean(accessToken),
      email: saved.connectedEmail || null,
      accessToken: accessToken || null,
      connectedAt: saved.connectedAt,
    });
  });

  /**
   * POST /api/integrations/google-drive/disconnect
   * Clears persisted Google Drive OAuth tokens cleanly.
   */
  router.post("/integrations/google-drive/disconnect", requireAuth, (req, res, next) => {
    try {
      assertManagerOrOwner(req);
    } catch (err) {
      next(err);
      return;
    }
    const store = getStore();
    store.googleDriveIntegration = null;
    saveStore();
    res.json({ disconnected: true });
  });
}

