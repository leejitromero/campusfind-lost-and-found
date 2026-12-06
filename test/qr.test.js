import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { qrService } from "../src/services/qr.js";
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
test("QR fetch resolves, URL encodes the item link, caches and deduplicates concurrent requests", async () => {
  const fetcher = mock.fn(async (url, options) => {
    assert.match(url.href, /api.qrserver.com/);
    assert.equal(
      url.searchParams.get("data"),
      "https://campus.example/?item=1",
    );
    assert.ok(options.signal);
    return new Response(png);
  });
  const qr = qrService({ fetcher });
  const [a, b] = await Promise.all([
    qr("https://campus.example/?item=1"),
    qr("https://campus.example/?item=1"),
  ]);
  assert.equal(a.source, "live");
  assert.deepEqual(a.bytes, b.bytes);
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal((await qr("https://campus.example/?item=1")).source, "cache");
});
for (const [label, fetcher] of [
  [
    "network",
    async () => {
      throw new Error("offline");
    },
  ],
  ["rate limit", async () => new Response("", { status: 429 })],
  ["non-200", async () => new Response("", { status: 500 })],
  ["invalid image", async () => new Response("<html>not png</html>")],
])
  test(`QR ${label} rejects with friendly 503 and clears pending state`, async () => {
    const mockFetch = mock.fn(fetcher),
      qr = qrService({ fetcher: mockFetch });
    for (let i = 0; i < 2; i++)
      await assert.rejects(
        qr("https://campus.example/?item=1"),
        (e) => e.status === 503 && !e.message.includes("offline"),
      );
    assert.equal(mockFetch.mock.callCount(), 2);
  });
test("QR cache expires after one day", async () => {
  let now = 0;
  const fetcher = mock.fn(async () => new Response(png)),
    qr = qrService({ fetcher, now: () => now });
  await qr("https://campus.example/?item=1");
  now = 86400001;
  assert.equal((await qr("https://campus.example/?item=1")).source, "live");
  assert.equal(fetcher.mock.callCount(), 2);
});
