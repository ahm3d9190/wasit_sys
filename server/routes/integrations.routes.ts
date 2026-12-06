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

interface PendingDriveOAuthState {
  userId: string;
  redirectUri: string;
  createdAt: number;
}

const pendingOAuthStates = new Map<string, PendingDriveOAuthState>();

function cleanExpiredStates(): void {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [key, val] of pendingOAuthStates) {
    if (val.createdAt < cutoff) pendingOAuthStates.delete(key);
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
    // Re-read .env.local if keys aren't in process.env yet (e.g. added while server was running)
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      const envLocal = path.resolve(process.cwd(), ".env.local");
      if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal, override: true });
    }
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
    const host = req.headers["x-forwarded-host"]?.toString().split(",")[0].trim() || req.headers.host || "localhost:3000";
    const proto = req.headers["x-forwarded-proto"]?.toString().split(",")[0].trim() || req.protocol || "http";
    const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || `${proto}://${host}`)
      .trim()
      .replace(/\/+$/, "");
    const redirectUri = `${appOrigin}/api/integrations/google-drive/callback`;

    const state = crypto.randomBytes(24).toString("hex");
    pendingOAuthStates.set(state, {
      userId: req.auth!.userId,
      redirectUri,
      createdAt: Date.now(),
    });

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
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    });
  });

  /**
   * GET /api/integrations/google-drive/callback
   * Exchanges Google OAuth 2.0 authorization code for an access token server-side
   * and notifies the opener window securely via window.opener.postMessage.
   */
  router.get("/integrations/google-drive/callback", async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const oauthErr = typeof req.query.error === "string" ? req.query.error : "";

    const renderPopupCloseHtml = (payload: Record<string, unknown>) => {
      const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c");
      return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Google Drive OAuth</title></head><body style="font-family:sans-serif;text-align:center;padding:32px;background:#f8fafc;color:#0f172a">
        <p>${payload.ok ? "تم ربط Google Drive بنجاح — جارٍ إغلاق النافذة..." : "تعذر إكمال الربط — يمكنك إغلاق هذه النافذة."}</p>
        <script>
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.postMessage(${safeJson}, window.location.origin);
            }
          } catch (e) {}
          window.close();
        </script>
      </body></html>`;
    };

    if (oauthErr || !code || !state) {
      res
        .status(400)
        .type("html")
        .send(
          renderPopupCloseHtml({
            type: "WASIT_DRIVE_OAUTH_ERROR",
            ok: false,
            error: oauthErr || "تم إلغاء تفويض Google Drive",
          })
        );
      return;
    }

    const pending = pendingOAuthStates.get(state);
    pendingOAuthStates.delete(state);
    if (!pending) {
      res
        .status(400)
        .type("html")
        .send(
          renderPopupCloseHtml({
            type: "WASIT_DRIVE_OAUTH_ERROR",
            ok: false,
            error: "انتهت صلاحية جلسة التفويض، يرجى المحاولة مجدداً",
          })
        );
      return;
    }

    const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) {
      res
        .status(500)
        .type("html")
        .send(
          renderPopupCloseHtml({
            type: "WASIT_DRIVE_OAUTH_ERROR",
            ok: false,
            error: "إعدادات Google OAuth غير مكتملة على الخادم",
          })
        );
      return;
    }

    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: pending.redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error_description?: string;
      };
      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || "فشل استبدال رمز التفويض من Google");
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

      res
        .type("html")
        .send(
          renderPopupCloseHtml({
            type: "WASIT_DRIVE_OAUTH_SUCCESS",
            ok: true,
            accessToken: tokenJson.access_token,
            email: store.googleDriveIntegration.connectedEmail,
          })
        );
    } catch (err) {
      res
        .status(500)
        .type("html")
        .send(
          renderPopupCloseHtml({
            type: "WASIT_DRIVE_OAUTH_ERROR",
            ok: false,
            error: err instanceof Error ? err.message : "تعذر إتمام ربط Google Drive",
          })
        );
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

