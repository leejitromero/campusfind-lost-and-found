import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { zipSync, unzipSync } from "fflate";
const root = process.cwd(),
  output = path.join(homedir(), "Downloads/ELEC3_CS02_CampusFind_Improved.zip");
const excluded = new Set([
  "node_modules",
  "instance",
  ".git",
  ".vercel",
  "coverage",
  "test-results",
]);
const files = {};
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const filename = path.join(dir, entry.name),
      relative = path.relative(root, filename).replaceAll(path.sep, "/");
    if (entry.isDirectory()) await walk(filename);
    else if (
      (!entry.name.startsWith(".env") || entry.name === ".env.example") &&
      !/\.(db|sqlite|sqlite3|log|key|pem)(-|$)/.test(entry.name)
    )
      files["elec3-cs02/" + relative] = new Uint8Array(
        await readFile(filename),
      );
  }
}
await walk(root);
await mkdir(path.dirname(output), { recursive: true });
const bytes = zipSync(files, { level: 6 });
const verified = unzipSync(bytes);
if (Object.keys(verified).length !== Object.keys(files).length)
  throw new Error("Archive verification failed.");
await writeFile(output, bytes);
console.log(
  `${output}: ${Object.keys(files).length} files, ${bytes.length.toLocaleString()} bytes. Runtime data and credentials excluded.`,
);
