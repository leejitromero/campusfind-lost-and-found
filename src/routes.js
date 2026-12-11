import { Router } from "express";
import { randomBytes } from "node:crypto";
import { signed, staff, admin } from "./middleware/security.js";
import {
  authenticate,
  createUser,
  createSession,
  csrf,
  tokenHash,
} from "./services/auth.js";
import {
  createItem,
  editItem,
  deleteItem,
  submitClaim,
  reviewClaim,
  handover,
  archiveItem,
  agingReport,
  isStaff,
  publicItem,
} from "./services/items.js";
import {
  fail,
  id,
  text,
  choice,
  CATEGORIES,
  LOCATIONS,
  ROLES,
  today,
  csv,
} from "./utils/validation.js";
export function routes({ db, secret, origin, secure, getQr, identity }) {
  const router = Router(),
    cookie = {
      httpOnly: true,
      sameSite: "lax",
      secure,
      maxAge: 8 * 3600000,
      path: "/",
    };
  async function signIn(req, res, user) {
    if (req.sessionToken)
      await db.run("DELETE FROM sessions WHERE token_hash=?", [
        tokenHash(req.sessionToken),
      ]);
    const token = await createSession(db, user.id);
    res.cookie("campus_session", token, cookie);
    return { user, csrf: csrf(token, secret) };
  }
  const attempts = new Map();
  function limit(req, res, next) {
    const key = req.ip,
      now = Date.now();
    let entry = attempts.get(key);
    if (!entry || now - entry.time > 900000) {
      entry = { count: 0, time: now };
      attempts.set(key, entry);
    }
    fail(
      ++entry.count > 40,
      429,
      "Too many sign-in attempts. Please wait 15 minutes.",
    );
    if (attempts.size > 1000) attempts.delete(attempts.keys().next().value);
    next();
  }
  router.get("/health", async (req, res) => {
    await db.get("SELECT 1 healthy");
    res.json({ status: "ok", service: "CampusFind" });
  });
  router.get("/meta", (req, res) =>
    res.json({ categories: CATEGORIES, locations: LOCATIONS, today: today() }),
  );
  router.get("/auth/me", (req, res) =>
    res.json({
      user: req.user ?? null,
      csrf: req.user ? csrf(req.sessionToken, secret) : null,
    }),
  );
  router.post("/auth/register", limit, async (req, res) =>
    res
      .status(201)
      .json(await signIn(req, res, await createUser(db, req.body))),
  );
  router.post("/auth/login", limit, async (req, res) =>
    res.json(await signIn(req, res, await authenticate(db, req.body))),
  );
  router.post("/auth/logout", signed, async (req, res) => {
    await db.run("DELETE FROM sessions WHERE token_hash=?", [
      tokenHash(req.sessionToken),
    ]);
    res.clearCookie("campus_session", { ...cookie, maxAge: undefined });
    res.status(204).end();
  });
  router.get("/identity",signed,async(req,res)=>res.json(await identity.status(req.user)));
  router.post("/identity/register/options",signed,limit,async(req,res)=>res.json(await identity.registerOptions(req.user,req.sessionToken,req.body)));
  router.post("/identity/register/verify",signed,limit,async(req,res)=>res.status(201).json(await identity.registerVerify(req.user,req.sessionToken,req.body)));
  router.delete("/identity/devices/:credentialId",signed,limit,async(req,res)=>res.json(await identity.remove(req.user,text(req.params.credentialId,"Device ID",1,1500),req.body)));
  router.post("/claims/:id/identity/options",signed,limit,async(req,res)=>res.json(await identity.releaseOptions(req.user,req.sessionToken,id(req.params.id))));
  router.post("/claims/:id/identity/verify",signed,limit,async(req,res)=>res.json(await identity.releaseVerify(req.user,req.sessionToken,id(req.params.id),req.body)));
  router.post("/claims/:id/identity/demo",signed,limit,async(req,res)=>res.json(await identity.demoVerify(req.user,id(req.params.id),req.body)));
  router.get("/items", async (req, res) => {
    const q = String(req.query.q ?? "")
      .trim()
      .toLowerCase();
    fail(q.length > 120, 400, "Search is limited to 120 characters.");
    const filters = {
      report_type: ["found", "lost"],
      status: ["open", "reserved", "returned", "archived"],
      category: CATEGORIES,
      location: LOCATIONS,
    };
    for (const [key, values] of Object.entries(filters))
      if (req.query[key]) choice(req.query[key], values, key);
    const rows = await db.all(
      "SELECT i.*,u.name reporter FROM items i JOIN users u ON u.id=i.reporter_id ORDER BY i.date_reported DESC,i.id DESC",
    );
    const data = rows
      .filter(
        (r) =>
          (!q ||
            [r.title, r.description, r.location, r.code].some((v) =>
              v.toLowerCase().includes(q),
            )) &&
          Object.keys(filters).every(
            (k) => !req.query[k] || r[k] === req.query[k],
          ) &&
          (!req.query.mine || r.reporter_id === req.user?.id),
      )
      .map(publicItem);
    res.json({ data, total: data.length });
  });
  router.post("/items", signed, async (req, res) =>
    res.status(201).json(await createItem(db, req.user, req.body)),
  );
  router.get("/items/:id", async (req, res) => {
    const item = await db.get(
      "SELECT i.*,u.name reporter FROM items i JOIN users u ON u.id=i.reporter_id WHERE i.id=?",
      [id(req.params.id)],
    );
    fail(!item, 404, "Item not found.");
    const history = await db.get(
      "SELECT COUNT(*) n FROM claims WHERE item_id=?",
      [item.id],
    );
    res.json({
      ...publicItem(item),
      ...(isStaff(req.user) || req.user?.id === item.reporter_id
        ? { verification_notes: item.verification_notes }
        : {}),
      can_edit:
        (isStaff(req.user) || req.user?.id === item.reporter_id) &&
        !history.n &&
        item.status === "open",
    });
  });
  router.put("/items/:id", signed, async (req, res) =>
    res.json(await editItem(db, req.user, id(req.params.id), req.body)),
  );
  router.delete("/items/:id", signed, async (req, res) => {
    await deleteItem(db, req.user, id(req.params.id));
    res.status(204).end();
  });
  router.patch("/items/:id", staff, async (req, res) => {
    choice(req.body.status, ["archived"], "item transition");
    res.json(await archiveItem(db, req.user, id(req.params.id)));
  });
  router.post("/items/:id/claims", signed, async (req, res) =>
    res
      .status(201)
      .json(await submitClaim(db, req.user, id(req.params.id), req.body)),
  );
  router.get("/claims", signed, async (req, res) => {
    const staffView = isStaff(req.user),
      rows = await db.all(
        `SELECT c.*,i.title item_title,i.code item_code,i.question_one,i.question_two,${staffView ? "i.verification_notes," : ""}u.name claimant,u.email claimant_email,r.method identity_method,r.verified_at identity_verified_at,r.expires_at identity_expires_at,r.consumed_at identity_consumed_at,o.evidence_type FROM claims c JOIN items i ON i.id=c.item_id JOIN users u ON u.id=c.claimant_id LEFT JOIN release_checks r ON r.claim_id=c.id LEFT JOIN ownership_reviews o ON o.claim_id=c.id ${staffView ? "" : "WHERE c.claimant_id=?"} ORDER BY c.id DESC`,
        staffView ? [] : [req.user.id],
      );
    res.json({ data: rows });
  });
  router.patch("/claims/:id", staff, async (req, res) =>
    res.json(await reviewClaim(db, req.user, id(req.params.id), req.body)),
  );
  router.post("/claims/:id/handover", staff, async (req, res) =>
    res.json(await handover(db, req.user, id(req.params.id), req.body, {allowDemo:identity.allowDemo})),
  );
  router.patch("/claims/:id/cancel", signed, async (req, res) => {
    const claimId = id(req.params.id);
    await db.transaction(async (tx) => {
      const c = await tx.get("SELECT * FROM claims WHERE id=?", [claimId]);
      fail(!c, 404, "Claim not found.");
      fail(
        c.claimant_id !== req.user.id,
        403,
        "You may only cancel your own claim.",
      );
      fail(
        c.status !== "pending",
        409,
        "Only a pending claim may be cancelled.",
      );
      await tx.run(
        "UPDATE claims SET status='cancelled',decision_note='Withdrawn by the claimant.' WHERE id=?",
        [claimId],
      );
    });
    res.json({ status: "cancelled" });
  });
  router.get("/reports/summary", staff, async (req, res) => {
    const items = await db.all("SELECT report_type,status FROM items"),
      claims = await db.get(
        "SELECT COUNT(*) n FROM claims WHERE status='pending'",
      );
    res.json({
      total: items.length,
      open: items.filter((x) => x.status === "open").length,
      returned: items.filter((x) => x.status === "returned").length,
      pending: claims.n,
      found: items.filter((x) => x.report_type === "found").length,
    });
  });
  async function report(req) {
    return agingReport(
      db,
      req.query.cutoff || today(),
      req.query.minimum ? Number(req.query.minimum) : 0,
    );
  }
  router.get("/reports/aging", staff, async (req, res) =>
    res.json(await report(req)),
  );
  router.get("/reports/aging.csv", staff, async (req, res) => {
    const result = await report(req);
    res
      .type("text/csv")
      .attachment("unclaimed-items-aging.csv")
      .send(
        csv(result.data, [
          "code",
          "title",
          "category",
          "location",
          "date_reported",
          "days_unclaimed",
          "status",
        ]),
      );
  });
  router.get("/items/:id/qr", async (req, res) => {
    const item = await db.get("SELECT id,code FROM items WHERE id=?", [
      id(req.params.id),
    ]);
    fail(!item, 404, "Item not found.");
    const target = `${origin}/?item=${item.id}`,
      result = await getQr(target);
    res
      .set({
        "Content-Type": "image/png",
        "X-QR-Source": result.source,
        "Cache-Control": "public, max-age=3600",
      })
      .send(result.bytes);
  });
  router.get("/admin/users", admin, async (req, res) =>
    res.json({
      data: await db.all(
        "SELECT id,name,email,role,affiliation,active FROM users ORDER BY id",
      ),
    }),
  );
  router.post("/admin/users", admin, async (req, res) =>
    res.status(201).json(await createUser(db, req.body, true)),
  );
  router.patch("/admin/users/:id", admin, async (req, res) => {
    const userId = id(req.params.id);
    fail(
      typeof req.body.active !== "boolean",
      400,
      "Active must be true or false.",
    );
    fail(
      userId === req.user.id,
      409,
      "You cannot deactivate your current administrator account.",
    );
    await db.transaction(async (tx) => {
      const actor = await tx.get("SELECT active,role FROM users WHERE id=?", [req.user.id]);
      fail(!actor?.active || actor.role !== "admin", 401, "Sign in again with an active administrator account.");
      fail(
        !(await tx.get("SELECT id FROM users WHERE id=?", [userId])),
        404,
        "User not found.",
      );
      await tx.run("UPDATE users SET active=? WHERE id=?", [
        req.body.active ? 1 : 0,
        userId,
      ]);
      if (!req.body.active)
        await tx.run("DELETE FROM sessions WHERE user_id=?", [userId]);
    });
    res.json({ active: req.body.active });
  });
  return router;
}
