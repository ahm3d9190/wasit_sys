import express from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

// Explicitly load .env then .env.local (with override) from project root before reading process.env
const shellPort = process.env.PORT;
const rootEnvPath = path.resolve(process.cwd(), ".env");
const rootEnvLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(rootEnvPath)) dotenv.config({ path: rootEnvPath });
if (fs.existsSync(rootEnvLocalPath)) dotenv.config({ path: rootEnvLocalPath, override: true });
if (shellPort) process.env.PORT = shellPort;

import { createServer as createViteServer } from "vite";
import { getInitializedApp } from "./server/app.ts";
import {
  closePostgresPool,
  isPostgresConfigured,
} from "./server/db/postgresPool.ts";
import { flushPostgresSave } from "./server/db/postgresPersistence.ts";
import { stopWatchdogScheduler } from "./server/services/watchdogService.ts";
import { startLivingSupervisor, stopLivingSupervisor } from "./server/services/wasitLivingSupervisor.ts";

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(process.cwd(), "dist");
const IS_DEV_RUNTIME =
  process.env.npm_lifecycle_event === "dev" ||
  process.execArgv.some((arg) => arg.includes("tsx"));
const IS_PROD =
  process.env.NODE_ENV === "production" ||
  (!IS_DEV_RUNTIME && fs.existsSync(path.join(DIST_DIR, "index.html")));

async function startServer() {
  const app = await getInitializedApp();

  // Serve PDF.js CMaps & Standard Fonts locally for sharp Arabic/Latin PDF canvas rendering
  app.use("/pdfjs/cmaps", express.static(path.resolve(process.cwd(), "node_modules/pdfjs-dist/cmaps")));
  app.use("/pdfjs/standard_fonts", express.static(path.resolve(process.cwd(), "node_modules/pdfjs-dist/standard_fonts")));

  // Ensure unknown /api/* paths never fall through to Vite or SPA index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "نقطة النهاية المطلوبة غير موجودة", code: "NOT_FOUND" });
  });

  if (!IS_PROD) {
    // Serve a clean WebSocket-free /@vite/client module when HMR is disabled
    // so CSS injection works without triggering unhandled WebSocket rejections.
    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript").send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export const ErrorOverlay = class {};
`);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(
      express.static(distDir, {
        dotfiles: "ignore",
        etag: true,
        index: false,
        setHeaders: (res, filePath) => {
          res.setHeader("X-Content-Type-Options", "nosniff");
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      })
    );
    app.get("*", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build artifacts not found");
      }
    });
  }

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    // wasitLivingSupervisor is the single authoritative background scheduler (owns watchdog_sweep & whatsapp_automation_rules)
    startLivingSupervisor();
    console.log(`[ESNAD 2] Server running on http://0.0.0.0:${PORT} (${IS_PROD ? "production" : "development"})`);
    console.log(
      `[ESNAD 2] Env loaded -> GEMINI_API_KEY=${Boolean(process.env.GEMINI_API_KEY?.trim())}, GOOGLE_CLIENT_ID=${Boolean(process.env.GOOGLE_CLIENT_ID?.trim())}, GOOGLE_CLIENT_SECRET=${Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim())}`
    );
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`[ESNAD 2] ${signal} received, shutting down gracefully...`);
    stopLivingSupervisor();
    stopWatchdogScheduler();
    if (isPostgresConfigured()) {
      try {
        await flushPostgresSave();
        await closePostgresPool();
      } catch {
        // ignore shutdown flush errors
      }
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once("SIGINT", () => gracefulShutdown("SIGINT"));
  process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
}

startServer().catch((err) => {
  console.error("[ESNAD 2] Failed to start server:", err);
  process.exit(1);
});
