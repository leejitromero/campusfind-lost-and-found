import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
let good = true;
for (const target of ["before", "after"]) {
  const result = spawnSync(
    process.execPath,
    ["--test", "test/contract.test.js"],
    { env: { ...process.env, FEATURE_TARGET: target }, encoding: "utf8" },
  );
  await writeFile(
    `docs/comparison-${target}.txt`,
    result.stdout + result.stderr,
  );
  console.log(`${target}: exit ${result.status}; actual output saved.`);
  if (
    (target === "after" && result.status !== 0) ||
    (target === "before" && result.status === 0)
  )
    good = false;
}
process.exitCode = good ? 0 : 1;
