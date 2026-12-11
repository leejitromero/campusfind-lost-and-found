import {identityService} from "../src/services/identity.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createItem,
  editItem,
  deleteItem,
  submitClaim,
  reviewClaim,
  handover,
  archiveItem,
  agingReport,
} from "../src/services/items.js";
import {
  authenticate,
  createUser,
  checkPassword,
  hashPassword,
} from "../src/services/auth.js";
import { seedSamples } from "../src/db/seed.js";
import {
  fixture,
  report,
  ownership,
  TEST_PASSWORD,
} from "../scripts/fixtures.js";
const using = (name, fn) =>
  test(name, async () => {
    const f = await fixture();
    try {
      await fn(f);
    } finally {
      await f.db.close();
    }
  });
using(
  "create/edit/delete report works, preserves IDs and enforces authorization",
  async (f) => {
    const item = await createItem(f.db, f.staff, report());
    assert.match(item.code, /^CF-/);
    assert.ok(!("verification_notes" in item));
    await assert.rejects(
      editItem(f.db, f.member, item.id, report()),
      (e) => e.status === 403,
    );
    const edited = await editItem(
      f.db,
      f.staff,
      item.id,
      report({ title: "Updated backpack" }),
    );
    assert.equal(edited.title, "Updated backpack");
    await deleteItem(f.db, f.staff, item.id);
    assert.equal(
      await f.db.get("SELECT * FROM items WHERE id=?", [item.id]),
      undefined,
    );
    await assert.rejects(
      deleteItem(f.db, f.staff, item.id),
      (e) => e.status === 404,
    );
  },
);
using(
  "claim positive path, duplicate, self claim and missing item",
  async (f) => {
    const item = await createItem(f.db, f.staff, report());
    const c = await submitClaim(f.db, f.member, item.id, ownership());
    assert.equal(c.status, "pending");
    await assert.rejects(
      submitClaim(f.db, f.member, item.id, ownership()),
      (e) => e.status === 409,
    );
    await assert.rejects(
      submitClaim(f.db, f.staff, item.id, ownership()),
      (e) => e.status === 403,
    );
    await assert.rejects(
      submitClaim(f.db, f.other, 999, ownership()),
      (e) => e.status === 404,
    );
  },
);
using("lost/archived/reserved items cannot receive claims", async (f) => {
  const lost = await createItem(f.db, f.staff, report({ report_type: "lost" }));
  await assert.rejects(
    submitClaim(f.db, f.member, lost.id, ownership()),
    (e) => e.status === 409,
  );
  const item = await createItem(f.db, f.staff, report());
  await archiveItem(f.db, f.staff, item.id);
  await assert.rejects(
    submitClaim(f.db, f.member, item.id, ownership()),
    (e) => e.status === 409,
  );
});
using(
  "approval is atomic, rejects competing pending claims, and is not handover",
  async (f) => {
    const item = await createItem(f.db, f.staff, report()),
      a = await submitClaim(f.db, f.member, item.id, ownership()),
      b = await submitClaim(f.db, f.other, item.id, ownership());
    await reviewClaim(f.db, f.staff, a.id, {
      status: "approved",
      decision_note: "Ownership details match the private notes.",
      verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
    });
    assert.equal(
      (await f.db.get("SELECT status FROM items WHERE id=?", [item.id])).status,
      "reserved",
    );
    assert.equal(
      (await f.db.get("SELECT status FROM claims WHERE id=?", [b.id])).status,
      "rejected",
    );
    await assert.rejects(
      reviewClaim(f.db, f.staff, a.id, {
        status: "rejected",
        decision_note: "Another detailed reason.",
        verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
      }),
      (e) => e.status === 409,
    );
    await identityService({db:f.db,origin:"http://localhost:3000",allowDemo:true}).demoVerify(f.member,a.id,{password:TEST_PASSWORD,acknowledge_demo:true});
    assert.equal(
      (await handover(f.db, f.staff, a.id, { confirmed: true, accept_demo:true }, {allowDemo:true})).status,
      "returned",
    );
    assert.equal(
      (await f.db.get("SELECT status FROM items WHERE id=?", [item.id])).status,
      "returned",
    );
    await assert.rejects(
      handover(f.db, f.staff, a.id, { confirmed: true }),
      (e) => e.status === 409,
    );
  },
);
using("simultaneous approvals cannot create two winners", async (f) => {
  const item = await createItem(f.db, f.staff, report()),
    a = await submitClaim(f.db, f.member, item.id, ownership()),
    b = await submitClaim(f.db, f.other, item.id, ownership());
  const result = await Promise.allSettled(
    [a, b].map((c) =>
      reviewClaim(f.db, f.staff, c.id, {
        status: "approved",
        decision_note: "Confirmed against the private identifying notes.",
        verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
      }),
    ),
  );
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (
      await f.db.get(
        "SELECT COUNT(*) n FROM claims WHERE item_id=? AND status='approved'",
        [item.id],
      )
    ).n,
    1,
  );
});
using(
  "reject requires a reason and explicit verification; item stays open",
  async (f) => {
    const item = await createItem(f.db, f.staff, report()),
      c = await submitClaim(f.db, f.member, item.id, ownership());
    for (const data of [
      { status: "rejected", decision_note: "Too short", verified: true },
      { status: "approved", decision_note: "Matches all identifying notes." },
    ])
      await assert.rejects(
        reviewClaim(f.db, f.staff, c.id, data),
        (e) => e.status === 400,
      );
    await reviewClaim(f.db, f.staff, c.id, {
      status: "rejected",
      decision_note: "Details do not match the private evidence.",
      verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
    });
    assert.equal(
      (await f.db.get("SELECT status FROM items WHERE id=?", [item.id])).status,
      "open",
    );
  },
);
using("staff cannot review or release their own claim", async (f) => {
  const item = await createItem(f.db, f.staff, report()),
    c = await submitClaim(f.db, f.secondStaff, item.id, ownership());
  await assert.rejects(
    reviewClaim(f.db, f.secondStaff, c.id, {
      status: "approved",
      decision_note: "Verified details match the private note.",
      verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
    }),
    (e) => e.status === 403,
  );
  await reviewClaim(f.db, f.staff, c.id, {
    status: "approved",
    decision_note: "Verified details match the private note.",
    verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
  });
  await assert.rejects(
    handover(f.db, f.secondStaff, c.id, { confirmed: true }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    handover(f.db, f.staff, c.id, { confirmed: false }),
    (e) => e.status === 400,
  );
});
using(
  "protected claim history prevents item edits, deletion and pending archive",
  async (f) => {
    const item = await createItem(f.db, f.staff, report());
    await submitClaim(f.db, f.member, item.id, ownership());
    for (const op of [
      () => editItem(f.db, f.staff, item.id, report()),
      () => deleteItem(f.db, f.staff, item.id),
      () => archiveItem(f.db, f.staff, item.id),
    ])
      await assert.rejects(op, (e) => e.status === 409);
  },
);
using(
  "invalid item/review/return IDs and member authority return clear errors",
  async (f) => {
    await assert.rejects(
      editItem(f.db, f.staff, 999, report()),
      (e) => e.status === 404,
    );
    await assert.rejects(
      archiveItem(f.db, f.staff, 999),
      (e) => e.status === 404,
    );
    await assert.rejects(
      reviewClaim(f.db, f.member, 1, { status: "approved" }),
      (e) => e.status === 403,
    );
    await assert.rejects(
      handover(f.db, f.staff, 999, { confirmed: true }),
      (e) => e.status === 404,
    );
    await assert.rejects(
      reviewClaim(f.db, f.staff, 999, {
        status: "approved",
        decision_note: "Verified identifying details.",
        verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
      }),
      (e) => e.status === 404,
    );
  },
);
using("report is empty before data and excludes lost items", async (f) => {
  assert.equal((await agingReport(f.db, "2026-02-01")).total, 0);
  await createItem(f.db, f.staff, report());
  await createItem(f.db, f.staff, report({ report_type: "lost" }));
  assert.equal((await agingReport(f.db, "2026-02-01", 30)).total, 1);
});
using(
  "registration normalizes email, public role cannot escalate, login checks active state",
  async (f) => {
    const u = await createUser(f.db, {
      name: "Faculty Person",
      email: " NEW@UNIT.EXAMPLE ",
      password: TEST_PASSWORD,
      role: "admin",
      affiliation: "faculty",
    });
    assert.equal(u.role, "member");
    assert.equal(u.email, "new@unit.example");
    assert.ok(!u.password_hash);
    assert.equal(
      (await authenticate(f.db, { email: u.email, password: TEST_PASSWORD }))
        .id,
      u.id,
    );
    await assert.rejects(
      authenticate(f.db, { email: u.email, password: "incorrect" }),
      (e) => e.status === 401,
    );
    await f.db.run("UPDATE users SET active=0 WHERE id=?", [u.id]);
    await assert.rejects(
      authenticate(f.db, { email: u.email, password: TEST_PASSWORD }),
      (e) => e.status === 401,
    );
  },
);
test("password hashing uses unique salts, accepts correct password, rejects malformed/wrong input", async () => {
  const a = await hashPassword(TEST_PASSWORD),
    b = await hashPassword(TEST_PASSWORD);
  assert.notEqual(a, b);
  assert.ok(await checkPassword(TEST_PASSWORD, a));
  assert.equal(await checkPassword("wrong", a), false);
  assert.equal(await checkPassword({}, a), false);
  assert.equal(await checkPassword(TEST_PASSWORD, "bad-hash"), false);
});
using(
  "transaction rollback restores rows after rejected async work",
  async (f) => {
    await assert.rejects(
      f.db.transaction(async (tx) => {
        await tx.run("UPDATE users SET name='Should rollback' WHERE id=1");
        throw new Error("stop");
      }),
      /stop/,
    );
    assert.equal(
      (await f.db.get("SELECT name FROM users WHERE id=1")).name,
      "Test Person 1",
    );
    assert.equal((await f.db.get("SELECT 1 ok")).ok, 1);
  },
);
using(
  "explicit samples satisfy every role/table quota and a repeated load changes nothing",
  async (f) => {
    const passwords = {
      member: TEST_PASSWORD,
      staff: TEST_PASSWORD,
      admin: TEST_PASSWORD,
    };
    assert.equal(await seedSamples(f.db, passwords), true);
    for (const role of ["member", "staff", "admin"])
      assert.ok(
        (await f.db.get("SELECT COUNT(*) n FROM users WHERE role=?", [role]))
          .n >= 20,
      );
    for (const t of ["items", "claims"])
      assert.ok((await f.db.get("SELECT COUNT(*) n FROM " + t)).n >= 20);
    const count = (await f.db.get("SELECT COUNT(*) n FROM items")).n;
    assert.equal(await seedSamples(f.db, passwords), false);
    assert.equal((await f.db.get("SELECT COUNT(*) n FROM items")).n, count);
    assert.equal((await f.db.all("PRAGMA foreign_key_check")).length, 0);
  },
);
