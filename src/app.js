import express from "express";
import helmet from "helmet";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./db/index.js";
import { hashPassword } from "./services/auth.js";
import { qrService } from "./services/qr.js";
import { identityService } from "./services/identity.js";
import { sessions, errors } from "./middleware/security.js";
import { routes } from "./routes.js";
import { AppError } from "./utils/validation.js";
export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!process.env.VERCEL) {
  try {
    process.loadEnvFile(path.join(ROOT, ".env"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
export async function createApp(options = {}) {
  const production = process.env.NODE_ENV === "production" && !options.db;
  if (process.env.VERCEL && !options.db && !process.env.TURSO_DATABASE_URL)
    throw new Error("Vercel requires persistent remote database settings.");
  let secret = options.secret || process.env.SESSION_SECRET;
  if (!secret) {
    if (production) throw new Error("Set a stable SESSION_SECRET.");
    await mkdir(path.join(ROOT, "instance"), { recursive: true });
    const file = path.join(ROOT, "instance/session.key");
    try {
      secret = await readFile(file, "utf8");
    } catch {
      secret = randomBytes(32).toString("hex");
      await writeFile(file, secret);
    }
  }
  if (secret.length < 32)
    throw new Error("SESSION_SECRET must be at least 32 characters.");
  const origin =
    options.origin || process.env.APP_URL || "http://localhost:3000";
  const parsed = new URL(origin);
  if (parsed.origin !== origin || (production && parsed.protocol !== "https:"))
    throw new Error(
      "APP_URL must be a canonical origin (HTTPS in production).",
    );
  const db =
    options.db ||
    (await openDatabase({
      filename:
        process.env.DATABASE_PATH || path.join(ROOT, "instance/campusfind.db"),
      url: process.env.TURSO_DATABASE_URL,
      token: process.env.TURSO_AUTH_TOKEN,
    }));
  if (
    !options.db &&
    !(await db.get("SELECT id FROM users WHERE role='admin' LIMIT 1"))
  ) {
    if (!process.env.ADMIN_PASSWORD)
      throw new Error(
        "Run npm install to configure your administrator, or set ADMIN_PASSWORD securely.",
      );
    await db.run(
      "INSERT INTO users(name,email,password_hash,role,affiliation) VALUES(?,?,?,'admin','office')",
      [
        "Campus Administrator",
        process.env.ADMIN_EMAIL || "admin@campus.local",
        await hashPassword(process.env.ADMIN_PASSWORD),
      ],
    );
  }
  const app = express();
  const identity = identityService({ db, origin,
    allowDemo: !production && !process.env.VERCEL && (options.allowDemo ?? process.env.ALLOW_DEMO_VERIFICATION === "true"),
  });
  app.disable("x-powered-by");
  if (production) app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", "https:", "data:", "blob:"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          upgradeInsecureRequests: production ? [] : null,
        },
      },
    }),
  );
  app.use(express.json({ limit: "32kb", strict: true }));
  app.use(
    "/api",
    sessions({ db, secret, origin }),
    routes({
      db,
      secret,
      origin,
      secure: options.secure ?? production,
      identity,
      getQr: qrService({ fetcher: options.qrFetch }),
    }),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "API endpoint not found." }),
  );
  app.get("/architecture", (req, res) =>
    res.sendFile(path.join(ROOT, "docs/architecture.html")),
  );
  app.get("/compare", (req, res) =>
    res.sendFile(path.join(ROOT, "public/compare.html")),
  );
  app.use("/evidence", express.static(path.join(ROOT, "docs/evidence")));
  app.get("/vendor/webauthn.js", (req,res) => res.sendFile(path.join(ROOT,"node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js")));
  app.use(express.static(path.join(ROOT, "public"), { index: "index.html" }));
  app.use((req, res) => res.status(404).type("text").send("Page not found."));
  app.use(errors);
  app.locals.db = db;
  return app;
}
let runtime;
const entry = express();
entry.use(async (req, res, next) => {
  try {
    runtime ??= createApp();
    const app = await runtime;
    app(req, res, next);
  } catch {
    runtime = undefined;
    res
      .status(503)
      .json({
        error:
          "Service unavailable. Please check database and deployment settings.",
      });
  }
});
export default entry;
