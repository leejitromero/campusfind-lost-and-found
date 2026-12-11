import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import {
  fixture,
  report,
  ownership,
  TEST_PASSWORD,
} from "../scripts/fixtures.js";
async function setup(allowDemo=true) {
  const f = await fixture(),
    app = await createApp({
      db: f.db,
      allowDemo,
      secret: "test-session-secret-".repeat(3),
      origin: "http://localhost:3000",
      qrFetch: async () =>
        new Response(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0])),
    });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = "",
      csrf = "";
    return async (path, method = "GET", body, headers = {}) => {
      const response = await fetch(base + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = response.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const type = response.headers.get("content-type") || "";
      const data =
        response.status === 204
          ? null
          : type.includes("application/json")
            ? await response.json()
            : await response.text();
      if (data?.csrf) csrf = data.csrf;
      return { status: response.status, data, headers: response.headers };
    };
  };
  const member = client(),
    staff = client(),
    admin = client(),
    anon = client(),
    other = client();
  for (const [c, n] of [
    [member, 1],
    [staff, 3],
    [admin, 4],
    [other, 2],
  ])
    assert.equal(
      (
        await c("/api/auth/login", "POST", {
          email: `person${n}@unit.example`,
          password: TEST_PASSWORD,
        })
      ).status,
      200,
    );
  return {
    ...f,
    member,
    staff,
    admin,
    anon,
    other,
    base,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await f.db.close();
    },
  };
}
const apiTest = (name, fn) =>
  test(name, async () => {
    const f = await setup();
    try {
      await fn(f);
    } finally {
      await f.close();
    }
  });
apiTest(
  "public health, API 404, malformed input and unknown item status codes",
  async (f) => {
    assert.equal((await f.anon("/api/health")).data.status, "ok");
    assert.equal((await f.anon("/api/unknown")).status, 404);
    assert.equal((await f.anon("/api/items/999")).status, 404);
    assert.equal((await f.anon("/api/items/0")).status, 400);
    assert.equal((await f.anon("/api/items?status=invalid")).status, 400);
    assert.equal(
      (await f.anon("/api/items?q=" + encodeURIComponent("x".repeat(121))))
        .status,
      400,
    );
  },
);
apiTest(
  "new faculty registration logs in immediately and cannot choose staff role",
  async (f) => {
    const r = await f.anon("/api/auth/register", "POST", {
      name: "Faculty Example",
      email: "faculty@unit.example",
      password: TEST_PASSWORD,
      role: "admin",
      affiliation: "faculty",
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.user.role, "member");
    assert.equal(
      (await f.anon("/api/auth/me")).data.user.name,
      "Faculty Example",
    );
    assert.equal((await f.anon("/api/admin/users")).status, 403);
    assert.equal(
      (
        await f.other("/api/auth/register", "POST", {
          name: "Faculty Example",
          email: "faculty@unit.example",
          password: TEST_PASSWORD,
        })
      ).status,
      409,
    );
  },
);
apiTest(
  "authentication, CSRF, origin and content-type guards work",
  async (f) => {
    assert.equal((await f.anon("/api/items", "POST", report())).status, 401);
    assert.equal((await f.anon("/api/claims")).status, 401);
    assert.equal((await f.anon("/api/reports/aging")).status,401);
    assert.equal((await f.anon("/api/admin/users")).status,401);
    assert.equal(
      (
        await f.member("/api/items", "POST", report(), {
          "X-CSRF-Token": "bad",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.member("/api/items", "POST", report(), {
          Origin: "https://evil.example",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.member("/api/items", "POST", report(), {
          "Content-Type": "text/plain",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await f.anon("/api/auth/login", "POST", {
          email: "person1@unit.example",
          password: "bad",
        })
      ).status,
      401,
    );
  },
);
apiTest(
  "real item API creates, filters, edits and deletes with correct status codes",
  async (f) => {
    const r = await f.member("/api/items", "POST", report());
    assert.equal(r.status, 201);
    const id = r.data.id;
    assert.equal(
      (
        await f.anon(
          "/api/items?q=Canvas&category=Bags&location=Main%20Library",
        )
      ).data.total,
      1,
    );
    assert.equal(
      (
        await f.member(
          "/api/items/" + id,
          "PUT",
          report({ title: "Different backpack" }),
        )
      ).status,
      200,
    );
    assert.equal((await f.other("/api/items/" + id, "DELETE", {})).status, 403);
    assert.equal(
      (await f.member("/api/items/" + id, "DELETE", {})).status,
      204,
    );
    assert.equal((await f.anon("/api/items/" + id)).status, 404);
    assert.equal(
      (await f.member("/api/items", "POST", report({ title: "" }))).status,
      400,
    );
  },
);
apiTest(
  "private custody notes never reach public listings or unrelated member detail",
  async (f) => {
    const r = await f.staff("/api/items", "POST", report()),
      id = r.data.id;
    for (const response of [
      await f.anon("/api/items"),
      await f.anon("/api/items/" + id),
      await f.member("/api/items/" + id),
    ])
      assert.ok(!JSON.stringify(response.data).includes("UNIT-PRIVATE-8294"));
    assert.ok(
      (await f.staff("/api/items/" + id)).data.verification_notes.includes(
        "UNIT-PRIVATE-8294",
      ),
    );
  },
);
apiTest(
  "full API workflow: claim, staff review, reserved status, handover, returned",
  async (f) => {
    const item = await f.staff("/api/items", "POST", report()),
      itemId = item.data.id,
      c = await f.member(`/api/items/${itemId}/claims`, "POST", ownership());
    assert.equal(c.status, 201);
    assert.equal((await f.other("/api/claims")).data.data.length, 0);
    assert.ok(
      !JSON.stringify((await f.member("/api/claims")).data).includes(
        "verification_notes",
      ),
    );
    assert.equal(
      (
        await f.member("/api/claims/" + c.data.id, "PATCH", {
          status: "approved",
          verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
          decision_note: "Verified ownership details.",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.staff("/api/claims/" + c.data.id, "PATCH", {
          status: "approved",
          verified: true, unique_detail_checked: true, additional_proof_checked: true, competing_claims_checked: true, evidence_type: "prior_photo",
          decision_note: "All identifying details matched.",
        })
      ).status,
      200,
    );
    assert.equal(
      (await f.anon("/api/items/" + itemId)).data.status,
      "reserved",
    );
    assert.equal((await f.member(`/api/claims/${c.data.id}/identity/demo`,"POST",{password:TEST_PASSWORD,acknowledge_demo:true})).status,200);
    assert.equal(
      (
        await f.staff(`/api/claims/${c.data.id}/handover`, "POST", {
          confirmed: true, accept_demo:true,
        })
      ).status,
      200,
    );
    assert.equal(
      (await f.anon("/api/items/" + itemId)).data.status,
      "returned",
    );
    assert.equal(
      (
        await f.staff(`/api/claims/${c.data.id}/handover`, "POST", {
          confirmed: true, accept_demo:true,
        })
      ).status,
      409,
    );
  },
);
apiTest(
  "pending claim cancellation is owner-only and cannot be repeated",
  async (f) => {
    const item = (await f.staff("/api/items", "POST", report())).data,
      c = (await f.member(`/api/items/${item.id}/claims`, "POST", ownership()))
        .data;
    assert.equal(
      (await f.other(`/api/claims/${c.id}/cancel`, "PATCH", {})).status,
      403,
    );
    assert.equal(
      (await f.member(`/api/claims/${c.id}/cancel`, "PATCH", {})).status,
      200,
    );
    assert.equal(
      (await f.member(`/api/claims/${c.id}/cancel`, "PATCH", {})).status,
      409,
    );
  },
);
apiTest(
  "archive API prevents arbitrary status changes and protected history deletion",
  async (f) => {
    const i = (await f.staff("/api/items", "POST", report())).data;
    assert.equal(
      (await f.staff("/api/items/" + i.id, "PATCH", { status: "returned" }))
        .status,
      400,
    );
    await f.member(`/api/items/${i.id}/claims`, "POST", ownership());
    assert.equal(
      (await f.staff("/api/items/" + i.id, "DELETE", {})).status,
      409,
    );
    assert.equal(
      (await f.staff("/api/items/" + i.id, "PUT", report())).status,
      409,
    );
  },
);
apiTest("aging report/CSV are staff-only and validate filters", async (f) => {
  await f.staff("/api/items", "POST", report());
  assert.equal((await f.member("/api/reports/aging")).status, 403);
  assert.equal(
    (await f.staff("/api/reports/aging?cutoff=2026-02-01&minimum=30")).data
      .total,
    1,
  );
  assert.equal((await f.staff("/api/reports/aging?minimum=-1")).status, 400);
  const csv = await f.staff("/api/reports/aging.csv");
  assert.equal(csv.status, 200);
  assert.match(csv.data, /days_unclaimed/);
  assert.equal((await f.staff("/api/reports/summary")).data.total, 1);
});
apiTest(
  "admin can create/deactivate staff; staff cannot manage accounts; no self-deactivation",
  async (f) => {
    assert.equal((await f.staff("/api/admin/users")).status, 403);
    const r = await f.admin("/api/admin/users", "POST", {
      name: "Office Example",
      email: "office@unit.example",
      password: TEST_PASSWORD,
      role: "staff",
      affiliation: "office",
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.role, "staff");
    assert.equal(
      (
        await f.admin("/api/admin/users/" + r.data.id, "PATCH", {
          active: false,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await f.anon("/api/auth/login", "POST", {
          email: "office@unit.example",
          password: TEST_PASSWORD,
        })
      ).status,
      401,
    );
    assert.equal(
      (await f.admin("/api/admin/users/4", "PATCH", { active: false })).status,
      409,
    );
    assert.equal(
      (await f.admin("/api/admin/users/999", "PATCH", { active: false }))
        .status,
      404,
    );
    await f.db.run("UPDATE users SET role='admin' WHERE id=3");
    const changes = await Promise.all([
      f.admin("/api/admin/users/3", "PATCH", { active: false }),
      f.staff("/api/admin/users/4", "PATCH", { active: false }),
    ]);
    assert.equal(changes.filter(r=>r.status===200).length,1);
    assert.ok(changes.every(r=>[200,401,409].includes(r.status)));
    assert.equal((await f.db.get("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1")).n,1);
  },
);
apiTest(
  "logout clears access and auth cookies use HttpOnly/SameSite",
  async (f) => {
    const login = await f.anon("/api/auth/login", "POST", {
      email: "person1@unit.example",
      password: TEST_PASSWORD,
    });
    assert.match(login.headers.get("set-cookie"), /HttpOnly/);
    assert.match(login.headers.get("set-cookie"), /SameSite=Lax/);
    assert.equal((await f.member("/api/auth/logout", "POST", {})).status, 204);
    assert.equal((await f.member("/api/claims")).status, 401);
  },
);
apiTest(
  "QR endpoint returns real response bytes via mocked provider, not a raw public provider URL",
  async (f) => {
    const item = (await f.staff("/api/items", "POST", report())).data;
    const response = await fetch(f.base + "/api/items/" + item.id + "/qr");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /image\/png/);
    assert.equal(response.headers.get("x-qr-source"), "live");
    assert.equal((await f.anon("/api/items/999/qr")).status, 404);
  },
);
apiTest(
  "JSON parse and unexpected async failures have consistent safe errors",
  async (f) => {
    const response = await fetch(f.base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{broken",
    });
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error, "string");
    const original = f.db.all;
    f.db.all = async () => {
      throw new Error("private database connection secret");
    };
    const result = await f.anon("/api/items");
    f.db.all = original;
    assert.equal(result.status, 500);
    assert.ok(!result.data.error.includes("secret"));
  },
);

apiTest("supplied photo files are served and their saved paths survive create and edit", async (f) => {
  for (const file of ["lost_bag.jpg", "lost-umbrella.png", "lost-tumbler.png", "lost-fan.png", "lost-wallet.png", "lost-helmet.webp"]) {
    const response = await fetch(f.base + "/photos/" + file);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^image\//);
    assert.ok((await response.arrayBuffer()).byteLength > 1000);
  }
  const image_url = "/photos/lost-wallet.png";
  const created = await f.member("/api/items", "POST", report({ image_url }));
  assert.equal(created.status, 201);
  const updated = await f.member("/api/items/" + created.data.id, "PUT", report({ image_url, title: "Updated wallet report" }));
  assert.equal(updated.status, 200);
  assert.equal(updated.data.image_url, image_url);
  assert.equal((await f.member("/api/items", "POST", report({ image_url: "/photos/unknown.png" }))).status, 400);
});

apiTest("identity endpoints require login and enforce claim ownership",async f=>{
 assert.equal((await f.anon("/api/identity")).status,401);
 assert.equal((await f.anon("/api/identity/register/options","POST",{})).status,401);
 const status=await f.member("/api/identity");assert.equal(status.status,200);assert.deepEqual(status.data.credentials,[]);
 assert.equal((await f.member("/api/identity/register/options","POST",{name:"My phone",password:"wrong"})).status,401);
 const start=await f.member("/api/identity/register/options","POST",{name:"My phone",password:TEST_PASSWORD});
 assert.equal(start.status,200);assert.equal(start.data.options.authenticatorSelection.userVerification,"required");
 const bad={challenge_id:start.data.challenge_id,response:{}};
 assert.equal((await f.other("/api/identity/register/verify","POST",bad)).status,409);
 assert.equal((await f.member("/api/identity/register/verify","POST",bad)).status,400);
 assert.equal((await f.member("/api/identity/register/verify","POST",bad)).status,409);
 assert.equal((await f.member("/vendor/webauthn.js")).status,200);
});
test("server with demo disabled rejects simulation even for a valid claimant",async()=>{
 const f=await setup(false);
 try{
  assert.equal((await f.member("/api/identity")).data.demo_enabled,false);
  assert.equal((await f.member("/api/claims/1/identity/demo","POST",{password:TEST_PASSWORD,acknowledge_demo:true})).status,403);
 }finally{await f.close();}
});
