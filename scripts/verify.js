import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
const result = spawnSync(process.execPath, ["--test"], { encoding: "utf8" });
await mkdir("docs", { recursive: true });
await writeFile("docs/test-results.txt", result.stdout + result.stderr);
console.log(result.stdout + result.stderr);
process.exitCode = result.status ?? 1;
