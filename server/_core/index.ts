import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { customAuth } from "./customAuth";
import { sdk } from "./sdk";
import { registerScheduledRoutes } from "../scheduledRoutes";
import { registerProviderOAuthCallbacks } from "./providerOAuthCallbacks";
import { registerStripeWebhook } from "../stripeWebhook";
import { validateDatabaseConnection, validateEnvironment } from "./startupChecks";
import { registerTradebiliaMaintenanceModeGuard } from "./maintenanceMode";
import { safeDatabaseErrorCode } from "./databaseError";
import { installGracefulShutdownHandlers } from "./serverLifecycle";
import { registerComicConnectThumbnail } from "../comicConnectThumbnail";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  installGracefulShutdownHandlers(server);
  validateEnvironment();
  await validateDatabaseConnection();
  // Must be first: during a database cutover, only GET /health may reach the
  // process. This blocks webhooks, OAuth callbacks, scheduled writers, tRPC,
  // storage, and the SPA before any side effect can occur.
  registerTradebiliaMaintenanceModeGuard(app);
  registerComicConnectThumbnail(app);
  // Stripe must receive raw bytes for signed webhook verification. Keep this
  // ahead of all JSON middleware and leave payment enforcement inactive.
  registerStripeWebhook(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerStorageProxy(app);
  registerOAuthRoutes(app);

  // /health + /api/scheduled/* cron endpoints (see server/scheduledRoutes.ts).
  // Registered here, ahead of the Vite/static fallthrough, so cron POSTs reach the
  // handlers instead of being served the SPA HTML shell.
  registerScheduledRoutes(app);

  // Provider callbacks are kept separate so Phase B1 staging can be behaviorally tested.
  registerProviderOAuthCallbacks(app);

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      // Large sandbox query inputs travel in POST bodies, not oversized URLs.
      // This permits POST for queries; procedure authorization is unchanged.
      allowMethodOverride: true,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(error => {
  console.error(`[startup] Server failed code=${safeDatabaseErrorCode(error)}`);
  process.exitCode = 1;
});
