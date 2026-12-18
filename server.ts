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

function readCliFlag(flag: string): string | undefined {
  const prefix = `${flag}=`;
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg === flag && i + 1 < process.argv.length) {
      return process.argv[i + 1];
    }
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
  }
  return undefined;
}

const cliPort = Number(readCliFlag("--port"));
const PORT = Number.isInteger(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;
const HOST = readCliFlag("--host") || process.env.HOST || "0.0.0.0";
const DIST_DIR = path.resolve(process.cwd(), "dist");
const IS_DEV_RUNTIME =
  process.env.npm_lifecycle_event === "dev" ||
  process.execArgv.some((arg) => arg.includes("tsx"));
const IS_PROD =
  process.env.NODE_ENV === "production" ||
  (!IS_DEV_RUNTIME && fs.existsSync(path.join(DIST_DIR, "index.html")));

async function startServer() {
  const rootApp = express();
  rootApp.disable("x-powered-by");

  let initializedApp: express.Express | null = null;
  let cleanupRefs: {
    stopLivingSupervisor?: () => void;
    stopWatchdogScheduler?: () => void;
    isPostgresConfigured?: () => boolean;
    flushPostgresSave?: () => Promise<void>;
    closePostgresPool?: () => Promise<void>;
  } = {};

  const initializeAppAsync = async (): Promise<express.Express> => {
    const [
      { getInitializedApp },
      { closePostgresPool, isPostgresConfigured },
      { flushPostgresSave },
      { stopWatchdogScheduler },
      { startLivingSupervisor, stopLivingSupervisor },
    ] = await Promise.all([
      import("./server/app.ts"),
      import("./server/db/postgresPool.ts"),
      import("./server/db/postgresPersistence.ts"),
      import("./server/services/watchdogService.ts"),
      import("./server/services/wasitLivingSupervisor.ts"),
    ]);

    cleanupRefs = {
      stopLivingSupervisor,
      stopWatchdogScheduler,
      isPostgresConfigured,
      flushPostgresSave,
      closePostgresPool,
    };

    const app = await getInitializedApp();

    // Serve PDF.js CMaps & Standard Fonts locally for sharp Arabic/Latin PDF canvas rendering
    app.use("/pdfjs/cmaps", express.static(path.resolve(process.cwd(), "node_modules/pdfjs-dist/cmaps")));
    app.use(
      "/pdfjs/standard_fonts",
      express.static(path.resolve(process.cwd(), "node_modules/pdfjs-dist/standard_fonts"))
    );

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

      const { createServer: createViteServer } = await import("vite");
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
      app.use(
        express.static(DIST_DIR, {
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
        const indexHtml = path.join(DIST_DIR, "index.html");
        if (fs.existsSync(indexHtml)) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          res.setHeader("X-Content-Type-Options", "nosniff");
          res.sendFile(indexHtml);
        } else {
          res.status(404).send("Build artifacts not found");
        }
      });
    }

    initializedApp = app;
    startLivingSupervisor();
    return app;
  };

  let readyPromise: Promise<express.Express> | null = null;
  const getReadyApp = (): Promise<express.Express> => {
    if (!readyPromise) {
      readyPromise = initializeAppAsync();
    }
    return readyPromise;
  };

  // Fast health response while initialization finishes in the background
  rootApp.get("/api/health", (req, res, next) => {
    if (initializedApp) {
      return initializedApp(req, res, next);
    }
    res.json({
      status: "healthy",
      initializing: true,
      service: "ESNAD 2 Core ERP",
      timestamp: new Date().toISOString(),
    });
  });

  // All other routes wait seamlessly for backend & Vite initialization
  rootApp.use(async (req, res, next) => {
    try {
      const app = initializedApp || (await getReadyApp());
      return app(req, res, next);
    } catch (err) {
      next(err);
    }
  });

  const httpServer = rootApp.listen(PORT, HOST, () => {
    console.log(`[ESNAD 2] Listening on http://${HOST}:${PORT} (${IS_PROD ? "production" : "development"})`);
    void getReadyApp()
      .then(() => {
        console.log(`[ESNAD 2] Server ready on http://${HOST}:${PORT} (${IS_PROD ? "production" : "development"})`);
        console.log(
          `[ESNAD 2] Env loaded -> GEMINI_API_KEY=${Boolean(process.env.GEMINI_API_KEY?.trim())}, GOOGLE_CLIENT_ID=${Boolean(process.env.GOOGLE_CLIENT_ID?.trim())}, GOOGLE_CLIENT_SECRET=${Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim())}`
        );
      })
      .catch((err) => {
        console.error("[ESNAD 2] Failed during server initialization:", err);
        httpServer.close(() => process.exit(1));
        setTimeout(() => process.exit(1), 500).unref();
      });
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`[ESNAD 2] ${signal} received, shutting down gracefully...`);
    cleanupRefs.stopLivingSupervisor?.();
    cleanupRefs.stopWatchdogScheduler?.();
    if (cleanupRefs.isPostgresConfigured?.()) {
      try {
        await cleanupRefs.flushPostgresSave?.();
        await cleanupRefs.closePostgresPool?.();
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
