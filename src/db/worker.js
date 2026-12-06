import { parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(workerData.filename);
db.exec(
  "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL;",
);
parentPort.on("message", ({ id, sql, args = [], close = false }) => {
  try {
    if (close) {
      db.close();
      parentPort.postMessage({ id, result: {} });
      parentPort.close();
      return;
    }
    const stmt = db.prepare(sql),
      result = stmt.columns().length
        ? { rows: stmt.all(...args), rowsAffected: 0 }
        : { rows: [], ...stmt.run(...args) };
    parentPort.postMessage({
      id,
      result: {
        ...result,
        rowsAffected: Number(result.changes ?? result.rowsAffected ?? 0),
        lastInsertRowid: Number(result.lastInsertRowid ?? 0),
      },
    });
  } catch (error) {
    parentPort.postMessage({
      id,
      error: { message: error.message, code: error.code },
    });
  }
});
