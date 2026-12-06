import { Worker } from "node:worker_threads";
import { readFile } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { connect } from "@tursodatabase/serverless";
const tools = (raw) => ({
  async all(sql, args = []) {
    return (await raw.execute({ sql, args })).rows.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [
          k,
          typeof v === "bigint" ? Number(v) : v,
        ]),
      ),
    );
  },
  async get(sql, args = []) {
    return (await this.all(sql, args))[0];
  },
  async run(sql, args = []) {
    const r = await raw.execute({ sql, args });
    return {
      changes: Number(r.rowsAffected),
      id: Number(r.lastInsertRowid ?? 0),
    };
  },
});
export async function openDatabase({
  filename = "instance/campusfind.db",
  url = "",
  token = "",
} = {}) {
  let raw;
  if (url) {
    const connection = connect({
      url,
      authToken: token,
      defaultQueryTimeout: 10000,
    });
    raw = {
      async execute({ sql, args = [] }) {
        if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql))
          return { rows: await connection.all(sql, ...args), rowsAffected: 0 };
        const result = await connection.run(sql, ...args);
        return {
          rows: [],
          rowsAffected: Number(result.changes ?? result.rowsAffected ?? 0),
          lastInsertRowid: result.lastInsertRowid,
        };
      },
      close: () => connection.close(),
      async transaction() {
        await this.execute({ sql: "BEGIN IMMEDIATE" });
        return {
          ...this,
          commit: () => this.execute({ sql: "COMMIT" }),
          rollback: () => this.execute({ sql: "ROLLBACK" }),
          close() {},
        };
      },
    };
  } else {
    if (filename !== ":memory:")
      await mkdir(path.dirname(filename), { recursive: true });
    const worker = new Worker(new URL("./worker.js", import.meta.url), {
      workerData: { filename },
      execArgv: [],
    });
    let sequence = 0;
    const waiting = new Map();
    worker.on("message", ({ id, result, error }) => {
      const p = waiting.get(id);
      if (!p) return;
      waiting.delete(id);
      error
        ? p.reject(
            Object.assign(new Error(error.message), { code: error.code }),
          )
        : p.resolve(result);
    });
    worker.on("error", (e) => {
      for (const p of waiting.values()) p.reject(e);
      waiting.clear();
    });
    const send = (message) =>
      new Promise((resolve, reject) => {
        const id = ++sequence;
        waiting.set(id, { resolve, reject });
        worker.postMessage({ id, ...message });
      });
    raw = {
      execute: ({ sql, args }) => send({ sql, args }),
      close: () => send({ close: true }),
      async transaction() {
        await this.execute({ sql: "BEGIN IMMEDIATE", args: [] });
        return {
          ...this,
          commit: () => this.execute({ sql: "COMMIT", args: [] }),
          rollback: () => this.execute({ sql: "ROLLBACK", args: [] }),
          close() {},
        };
      },
    };
  }
  let tail = Promise.resolve();
  const serial = (op) => {
    const run = tail.then(op);
    tail = run.catch(() => {});
    return run;
  };
  const db = {},
    base = tools(raw);
  for (const key of ["all", "get", "run"])
    db[key] = (...args) => serial(() => base[key](...args));
  db.transaction = (op) =>
    serial(async () => {
      const tx = await raw.transaction("write");
      try {
        const result = await op(tools(tx));
        await tx.commit();
        return result;
      } catch (error) {
        try {
          await tx.rollback();
        } catch {}
        throw error;
      } finally {
        tx.close?.();
      }
    });
  db.close = () => serial(() => raw.close());
  const schema = await new Promise((resolve, reject) =>
    readFile(new URL("./schema.sql", import.meta.url), "utf8", (error, data) =>
      error ? reject(error) : resolve(data),
    ),
  );
  for (const sql of schema
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await db.run(sql);
  await db.run("PRAGMA foreign_keys=ON");
  return db;
}
