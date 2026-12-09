import { test } from "node:test";
import assert from "node:assert/strict";
import {
  text,
  email,
  password,
  id,
  date,
  itemFields,
  claimFields,
  aging,
  ageDays,
  csv,
  today,
} from "../src/utils/validation.js";
import { report, ownership } from "../scripts/fixtures.js";
test("text trims input, enforces type, blank, control characters and exact boundaries", () => {
  assert.equal(text("  abc  ", "Name", 3, 3), "abc");
  for (const v of [null, [], {}, 2, "ab", "abcd", "a\u0000b"])
    assert.throws(() => text(v, "Name", 3, 3));
});
test("email normalizes case and rejects malformed/boundary addresses", () => {
  assert.equal(email(" Person@Example.COM "), "person@example.com");
  for (const v of ["x", "a @b.com", {}, "a".repeat(151) + "@a.b"])
    assert.throws(() => email(v));
});
test("password accepts 10/128 characters and rejects 9/129 or wrong type", () => {
  for (const n of [10, 128]) assert.equal(password("x".repeat(n)).length, n);
  for (const n of [0, 9, 129]) assert.throws(() => password("x".repeat(n)));
  assert.throws(() => password({}));
});
test("IDs must be positive whole numbers", () => {
  assert.equal(id("1"), 1);
  for (const v of ["0", "-1", "1.1", "1e2", "abc", null, "1 OR 1=1"])
    assert.throws(() => id(v));
});
test("dates reject rollover, impossible, future and lower boundary", () => {
  assert.equal(date("2024-02-29"), "2024-02-29");
  for (const v of [
    "2026-02-29",
    "2026-04-31",
    "2099-01-01",
    "1999-12-31",
    null,
  ])
    assert.throws(() => date(v));
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/);
});
test("found item requires private ownership questions and notes; lost items omit them", () => {
  assert.equal(itemFields(report()).report_type, "found");
  assert.equal(
    itemFields(report({ report_type: "lost", question_one: null }))
      .question_one,
    "",
  );
  for (const f of [
    "question_one",
    "question_two",
    "verification_notes",
    "title",
    "description",
  ])
    assert.throws(() => itemFields(report({ [f]: "" })));
});
test("item validation covers enum, date and unsafe image URLs", () => {
  for (const v of [
    { category: "unknown" },
    { location: "nowhere" },
    { report_type: "x" },
    { date_reported: "2099-01-01" },
    { image_url: "javascript:alert(1)" },
    { image_url: "http://unsafe.example/image.png" },
  ])
    assert.throws(() => itemFields(report(v)));
  assert.equal(
    itemFields(report({ image_url: "https://example.com/item.png" })).image_url,
    "https://example.com/item.png",
  );
});
test("claim answers have positive, negative and exact length boundaries", () => {
  assert.equal(claimFields(ownership()).proof, ownership().proof);
  for (const key of ["answer_one", "answer_two", "proof"])
    assert.throws(() => claimFields(ownership({ [key]: "" })));
  assert.equal(
    claimFields(ownership({ answer_one: "a".repeat(8), proof: "a".repeat(15) }))
      .answer_one.length,
    8,
  );
  assert.throws(() => claimFields(ownership({ answer_two: [] })));
});
test("aging includes only current open found items and filters minimum days", () => {
  const row = {
    id: 1,
    report_type: "found",
    status: "open",
    date_reported: "2026-01-01",
  };
  const result = aging(
    [
      row,
      { ...row, id: 2, status: "reserved" },
      { ...row, id: 3, report_type: "lost" },
    ],
    "2026-01-08",
    7,
  );
  assert.equal(result.total, 1);
  assert.equal(result.data[0].days_unclaimed, 7);
  assert.equal(result.buckets["0–7 days"], 1);
  assert.equal(aging([row], "2026-01-08", 8).total, 0);
  assert.throws(() => aging([], "2099-01-01"));
  assert.throws(() => aging([], "2026-01-08", -1));
});
test("aging boundaries count 0, 7, 8, 30, 31, 60 and 61 correctly", () => {
  const cutoff = "2026-05-01",
    days = [0, 7, 8, 30, 31, 60, 61];
  const rows = days.map((n, i) => ({
    id: i + 1,
    report_type: "found",
    status: "open",
    date_reported: new Date(Date.parse(cutoff) - n * 86400000)
      .toISOString()
      .slice(0, 10),
  }));
  assert.deepEqual(aging(rows, cutoff).buckets, {
    "0–7 days": 2,
    "8–30 days": 2,
    "31–60 days": 2,
    "61+ days": 1,
  });
  assert.equal(ageDays(cutoff, cutoff), 0);
  assert.throws(() => ageDays("2026-05-02", cutoff));
});
test("CSV keeps headers with no rows, escapes quotes/newlines and neutralizes formulas", () => {
  assert.equal(csv([], ["name"]), '"name"');
  const out = csv([{ name: '=HYPERLINK("x")\nabc' }], ["name"]);
  assert.ok(out.includes("'=HYPERLINK"));
  assert.ok(out.includes('""x""'));
});

test("bundled sample photos are accepted while private paths and lookalikes are rejected", () => {
  for (const image_url of ["/photos/lost-helmet.webp", "/photos/lost-fan.png", "/photos/lost-tumbler.png", "/photos/lost-umbrella.png", "/photos/lost-wallet.png", "/photos/lost_bag.jpg"])
    assert.equal(itemFields(report({ image_url })).image_url, image_url);
  for (const image_url of ["/src/app.js", "//evil.example/photo.png", "/photos/../.env", "/photos/lost-wallet.png?other=1", "/photos/unknown.png"])
    assert.throws(() => itemFields(report({ image_url })));
});
