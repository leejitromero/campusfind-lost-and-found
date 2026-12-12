import { randomBytes } from "node:crypto";
import { preparePhoto, savePhoto } from "./photos.js";
import {
  fail,
  itemFields,
  claimFields,
  text,
  choice,
  aging,
  today,
} from "../utils/validation.js";
export const isStaff = (u) => ["staff", "admin"].includes(u?.role);
export const publicItem = (row) =>
  Object.fromEntries(
    Object.entries(row).filter(
      ([key]) => !["verification_notes", "reporter_email"].includes(key),
    ),
  );
export async function createItem(db, user, data) {
  const f = itemFields(data),
    code = "CF-" + randomBytes(4).toString("hex").toUpperCase();
  const photo = await preparePhoto(data.image_upload);
  return db.transaction(async (tx) => {
  const r = await tx.run(
    "INSERT INTO items(code,report_type,title,category,description,location,date_reported,image_url,question_one,question_two,verification_notes,reporter_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    [code, ...Object.values(f), user.id],
  );
  await savePhoto(tx, r.id, f, photo);
  await tx.run("UPDATE items SET image_url=? WHERE id=?", [f.image_url, r.id]);
  return publicItem(await tx.get("SELECT * FROM items WHERE id=?", [r.id]));
  });
}
export async function editItem(db, user, itemId, data) {
  const f = itemFields(data);
  const photo = await preparePhoto(data.image_upload);
  return db.transaction(async (tx) => {
    const old = await tx.get("SELECT * FROM items WHERE id=?", [itemId]);
    fail(!old, 404, "Item not found.");
    fail(
      old.reporter_id !== user.id && !isStaff(user),
      403,
      "Only the reporter or staff may edit this item.",
    );
    fail(
      old.status !== "open" ||
        (await tx.get("SELECT id FROM claims WHERE item_id=?", [itemId])),
      409,
      "Items with claim history cannot be edited.",
    );
    await savePhoto(tx, itemId, f, photo, old.image_url);
    await tx.run(
      "UPDATE items SET report_type=?,title=?,category=?,description=?,location=?,date_reported=?,image_url=?,question_one=?,question_two=?,verification_notes=? WHERE id=?",
      [...Object.values(f), itemId],
    );
    return publicItem(await tx.get("SELECT * FROM items WHERE id=?", [itemId]));
  });
}
export async function deleteItem(db, user, itemId) {
  return db.transaction(async (tx) => {
    const item = await tx.get("SELECT * FROM items WHERE id=?", [itemId]);
    fail(!item, 404, "Item not found.");
    fail(
      item.reporter_id !== user.id && !isStaff(user),
      403,
      "Only the reporter or staff may delete this item.",
    );
    fail(
      item.status !== "open" ||
        (await tx.get("SELECT id FROM claims WHERE item_id=?", [itemId])),
      409,
      "Keep items with claim history. Archive an open item instead.",
    );
    await tx.run("DELETE FROM items WHERE id=?", [itemId]);
  });
}
export async function submitClaim(db, user, itemId, data) {
  const a = claimFields(data);
  return db.transaction(async (tx) => {
    const item = await tx.get("SELECT * FROM items WHERE id=?", [itemId]);
    fail(!item, 404, "Item not found.");
    fail(
      item.report_type !== "found" || item.status !== "open",
      409,
      "Only open found items accept claims.",
    );
    fail(
      item.reporter_id === user.id,
      403,
      "You cannot claim your own report.",
    );
    fail(
      await tx.get("SELECT id FROM claims WHERE item_id=? AND claimant_id=?", [
        itemId,
        user.id,
      ]),
      409,
      "You already submitted a claim for this item.",
    );
    const r = await tx.run(
      "INSERT INTO claims(item_id,claimant_id,answer_one,answer_two,proof) VALUES(?,?,?,?,?)",
      [itemId, user.id, ...Object.values(a)],
    );
    return tx.get("SELECT * FROM claims WHERE id=?", [r.id]);
  });
}
export async function reviewClaim(db, user, claimId, data) {
  fail(!isStaff(user), 403, "Staff access required.");
  const decision = choice(data.status, ["approved", "rejected"], "decision"),
    note = text(data.decision_note, "Review note", 10, 600);
  fail(
    data.verified !== true,
    400,
    "Confirm that you checked the ownership answers against the private item notes.",
  );
  if (decision === "approved") {
    fail(data.unique_detail_checked !== true || data.additional_proof_checked !== true || data.competing_claims_checked !== true,
      400, "Check a private identifying detail, supporting proof and competing claims before approving. A public description alone is insufficient.");
    choice(data.evidence_type, ["prior_photo", "receipt", "serial_number", "other_evidence"], "supporting evidence type");
  }
  return db.transaction(async (tx) => {
    const c = await tx.get("SELECT * FROM claims WHERE id=?", [claimId]);
    fail(!c, 404, "Claim not found.");
    fail(c.claimant_id === user.id, 403, "You cannot review your own claim.");
    fail(c.status !== "pending", 409, "This claim has already been reviewed.");
    const item = await tx.get("SELECT * FROM items WHERE id=?", [c.item_id]);
    fail(
      item.status !== "open",
      409,
      "This item is no longer available for approval.",
    );
    if (decision === "approved") await tx.run(
      "INSERT INTO ownership_reviews(claim_id,reviewer_id,evidence_type,unique_detail_checked,additional_proof_checked,competing_claims_checked) VALUES(?,?,?,?,?,?)",
      [claimId,user.id,data.evidence_type,1,1,1],
    );
    await tx.run(
      "UPDATE claims SET status=?,decision_note=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?",
      [decision, note, user.id, claimId],
    );
    if (decision === "approved") {
      await tx.run("UPDATE items SET status='reserved' WHERE id=?", [item.id]);
      await tx.run(
        "UPDATE claims SET status='rejected',decision_note='Another ownership claim was verified.',reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE item_id=? AND id<>? AND status='pending'",
        [user.id, item.id, claimId],
      );
    }
    return tx.get("SELECT * FROM claims WHERE id=?", [claimId]);
  });
}
export async function handover(db, user, claimId, data, { allowDemo = false, clock = Date.now } = {}) {
  fail(!isStaff(user), 403, "Staff access required.");
  fail(
    data.confirmed !== true,
    400,
    "Confirm physical handover and identity verification.",
  );
  return db.transaction(async (tx) => {
    const c = await tx.get("SELECT * FROM claims WHERE id=?", [claimId]);
    fail(!c, 404, "Claim not found.");
    fail(
      c.claimant_id === user.id,
      403,
      "You cannot hand over an item to yourself.",
    );
    fail(
      c.status !== "approved",
      409,
      "Only an approved claim may be handed over.",
    );
    const item = await tx.get("SELECT status FROM items WHERE id=?", [c.item_id]);
    fail(item?.status !== "reserved",409,"This item is not reserved for pickup.");
    fail(!(await tx.get("SELECT active FROM users WHERE id=?",[c.claimant_id]))?.active,409,"This claimant account is inactive. Resolve account access before release.");
    const check = await tx.get("SELECT * FROM release_checks WHERE claim_id=?", [claimId]);
    fail(!check || check.user_id !== c.claimant_id || check.consumed_at !== null || check.expires_at <= clock(),409,
      "Ask the claimant to complete a fresh device verification in My claims before handover.");
    fail(check.method === "demo" && (!allowDemo || data.accept_demo !== true),409,
      "This is a demo simulation. Staff must explicitly acknowledge it; real device verification is required outside demo mode.");
    await tx.run("UPDATE release_checks SET consumed_at=?,consumed_by=? WHERE claim_id=?",[clock(),user.id,claimId]);
    await tx.run(
      "UPDATE claims SET status='returned',returned_by=?,returned_at=CURRENT_TIMESTAMP WHERE id=?",
      [user.id, claimId],
    );
    await tx.run(
      "UPDATE items SET status='returned' WHERE id=? AND status='reserved'",
      [c.item_id],
    );
    return tx.get("SELECT * FROM claims WHERE id=?", [claimId]);
  });
}
export async function archiveItem(db, user, itemId) {
  fail(!isStaff(user), 403, "Staff access required.");
  return db.transaction(async (tx) => {
    const item = await tx.get("SELECT * FROM items WHERE id=?", [itemId]);
    fail(!item, 404, "Item not found.");
    fail(item.status !== "open", 409, "Only an open item may be archived.");
    fail(
      await tx.get(
        "SELECT id FROM claims WHERE item_id=? AND status='pending'",
        [itemId],
      ),
      409,
      "Review pending claims before archiving.",
    );
    await tx.run("UPDATE items SET status='archived' WHERE id=?", [itemId]);
    return publicItem({ ...item, status: "archived" });
  });
}
export async function agingReport(db, cutoff = today(), minimum = 0) {
  return aging(
    await db.all(
      "SELECT id,code,report_type,title,category,location,date_reported,status FROM items",
    ),
    cutoff,
    minimum,
  );
}
