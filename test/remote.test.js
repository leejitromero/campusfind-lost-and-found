import test from "node:test";
import assert from "node:assert/strict";
import { remoteDatabase } from "../src/db/index.js";

function provider() {
  const streams = [];
  let failWrite = false;
  const connector = () => {
    const stream = { closed: false, foreignKeys: false, calls: [] };
    streams.push(stream);
    const check = (sql) => {
      assert.equal(
        stream.closed,
        false,
        "Expired streams must never be reused",
      );
      stream.calls.push(sql);
    };
    return {
      async all(sql) {
        check(sql);
        return [{ value: 1 }];
      },
      async run(sql) {
        check(sql);
        if (sql === "PRAGMA foreign_keys=ON") stream.foreignKeys = true;
        if (sql.startsWith("INSERT")) {
          assert.ok(
            stream.foreignKeys,
            "Fresh streams must enforce foreign keys",
          );
          if (failWrite) throw new Error("Uncertain write result");
        }
        return { changes: 1, lastInsertRowid: 42 };
      },
      async close() {
        stream.closed = true;
      },
    };
  };
  return {
    streams,
    connector,
    failWrites() {
      failWrite = true;
    },
  };
}

test("remote queries and writes work after previous streams expire", async () => {
  const fake = provider(),
    db = remoteDatabase({
      url: "https://db.invalid",
      token: "test",
      connector: fake.connector,
    });
  assert.deepEqual((await db.execute({ sql: "SELECT 1" })).rows, [
    { value: 1 },
  ]);
  // Closed server streams represent the provider's idle expiry between requests.
  assert.ok(fake.streams[0].closed);
  assert.equal(
    (await db.execute({ sql: "INSERT INTO items VALUES (?)", args: [1] }))
      .lastInsertRowid,
    42,
  );
  assert.equal(fake.streams.length, 2);
  assert.ok(fake.streams.every((s) => s.closed && s.foreignKeys));
});

test("remote transaction keeps one stream through rollback and closes it", async () => {
  const fake = provider(),
    db = remoteDatabase({
      url: "https://db.invalid",
      connector: fake.connector,
    });
  const tx = await db.transaction();
  await tx.execute({ sql: "SELECT 1" });
  await tx.execute({ sql: "INSERT INTO items VALUES (?)", args: [1] });
  await tx.rollback();
  await tx.close();
  assert.equal(fake.streams.length, 1);
  assert.deepEqual(fake.streams[0].calls, [
    "PRAGMA foreign_keys=ON",
    "BEGIN IMMEDIATE",
    "SELECT 1",
    "INSERT INTO items VALUES (?)",
    "ROLLBACK",
  ]);
  assert.ok(fake.streams[0].closed);
});

test("uncertain remote writes are surfaced once, never silently retried", async () => {
  const fake = provider(),
    db = remoteDatabase({
      url: "https://db.invalid",
      connector: fake.connector,
    });
  fake.failWrites();
  await assert.rejects(
    db.execute({ sql: "INSERT INTO items VALUES (?)", args: [1] }),
    /Uncertain write result/,
  );
  assert.equal(fake.streams.length, 1);
  assert.equal(
    fake.streams[0].calls.filter((s) => s.startsWith("INSERT")).length,
    1,
  );
  assert.ok(fake.streams[0].closed);
});
