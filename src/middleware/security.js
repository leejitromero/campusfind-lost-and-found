import { timingSafeEqual } from "node:crypto";
import { fail, AppError } from "../utils/validation.js";
import { csrf, tokenHash, safeUser } from "../services/auth.js";
export const signed = (req, res, next) => {
  if (!req.user) return next(new AppError(401, "Sign in to continue."));
  next();
};
export const staff = (req, res, next) => {
    if (!req.user) return next(new AppError(401, "Sign in to continue."));
    if (!["staff", "admin"].includes(req.user.role))
      return next(new AppError(403, "Staff access required."));
    next();
};
export const admin = (req, res, next) => {
    if (!req.user) return next(new AppError(401, "Sign in to continue."));
    if (req.user.role !== "admin")
      return next(new AppError(403, "Administrator access required."));
    next();
};
export function sessions({ db, secret, origin }) {
  return async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const raw = (req.headers.cookie || "")
      .split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith("campus_session="))
      ?.slice(15);
    req.sessionToken = /^[a-f0-9]{64}$/.test(raw || "") ? raw : null;
    if (req.sessionToken)
      req.user = safeUser(
        await db.get(
          "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1",
          [tokenHash(req.sessionToken), Date.now()],
        ),
      );
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      fail(
        req.headers.origin && req.headers.origin !== origin,
        403,
        "Cross-site requests are not allowed.",
      );
      fail(
        !req.is("application/json"),
        400,
        "Send an application/json request body.",
      );
      if (req.user) {
        const expected = Buffer.from(csrf(req.sessionToken, secret)),
          given = Buffer.from(String(req.headers["x-csrf-token"] || ""));
        fail(
          expected.length !== given.length || !timingSafeEqual(expected, given),
          403,
          "Session verification failed. Refresh the page and try again.",
        );
      }
    }
    next();
  };
}
export function errors(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = error.status || 500,
    message = error.message;
  if (
    /UNIQUE constraint|unique constraint|SQLITE_CONSTRAINT_UNIQUE/i.test(
      message,
    )
  ) {
    status = 409;
    message =
      "This record already exists. Refresh and check before resubmitting.";
  } else if (error.type === "entity.parse.failed") {
    status = 400;
    message = "Request body must be valid JSON.";
  } else if (error.type === "entity.too.large") {
    status = 413;
    message = "Request is too large.";
  } else if (!error.status) {
    status = 500;
    message =
      "Something went wrong. Refresh to check your records before retrying.";
    console.error("Request failed:", error.name);
  }
  res.status(status).json({ error: message });
}
