import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 1000 },
  });
  const output = (await readFile("docs/test-results.txt", "utf8")).replace(
    /\x1b\[[0-9;]*m/g,
    "",
  );
  await page.setContent(
    '<html><body style="background:#142d31;color:#d7e7d3;padding:30px;font:13px/1.65 Consolas,monospace"><h1 style="font:600 24px Segoe UI;color:#f0bd8c">CampusFind · Actual Node test output</h1><p>Captured from docs/test-results.txt — node --test</p><pre id="result" style="white-space:pre-wrap"></pre></body></html>',
  );
  await page.locator("#result").textContent();
  await page
    .locator("#result")
    .evaluate((element, text) => (element.textContent = text), output);
  await page.screenshot({ path: "docs/evidence/tests.png", fullPage: true });
  console.log("Captured the actual saved Node test output.");
} finally {
  await browser.close();
}
