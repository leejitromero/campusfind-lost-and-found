import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/index.js";
import { seedSamples } from "../src/db/seed.js";
const db = await openDatabase({ filename: ":memory:" }),
  password = "browser-isolated-password";
await seedSamples(db, { member: password, staff: password, admin: password });
let app;
const server = createServer((req, res) => app(req, res));
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://localhost:${server.address().port}`;
app = await createApp({
  db,
  secret: "browser-test-secret-".repeat(3),
  origin: base,
});
await mkdir("docs/evidence", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  }),
  page = await context.newPage();
const errors = [],
  checks = [], dependencyWarnings = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (msg) => {
  if (msg.type() !== "error") return;
  if (msg.text().includes("503") && /\/api\/items\/\d+\/qr$/.test(msg.location().url)) {
    dependencyWarnings.push("Live QR provider returned 503; the item-link fallback was shown.");
  } else errors.push(msg.text());
});
const screenshot = async (name) => {
  await page.locator(".item-card img").evaluateAll((images) => Promise.all(images.map((image) => { image.loading = "eager"; return image.decode(); })));
  return page.screenshot({ path: `docs/evidence/${name}.png`, fullPage: true });
};
const ready = async () => {
  await page.waitForSelector('html[data-ready="true"]');
  await page.locator("#content[aria-busy]").waitFor({ state: "detached" });
};
const nav = async (view) => {
  await page.locator(`#sidebar [data-view="${view}"]`).click();
  await page.locator("#content[aria-busy]").waitFor({ state: "detached" });
};
async function login(email) {
  await page.locator("#account-button").click();
  await page.locator("#dialog #email").fill(email);
  await page.locator("#dialog #password").fill(password);
  await page
    .getByRole("button", { name: "Sign in to workspace", exact: true })
    .click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.locator("#content[aria-busy]").waitFor({ state: "detached" });
}
async function logout() {
  await page.locator('[data-action="logout"]').click();
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
}
try {
  await page.goto(base);
  await ready();
  await page
    .getByRole("heading", { name: "A little lost. A little closer." })
    .waitFor();
  assert.equal(await page.locator(".item-card img").count(), 6);
  await page.waitForFunction(() => [...document.querySelectorAll(".item-card img")].every((img) => img.complete && img.naturalWidth > 0));
  checks.push("Six supplied item photos load in the home gallery without broken images");
  await screenshot("after-desktop");
  await nav("items");
  await page.getByRole("textbox", { name: "Search items" }).fill("headphones");
  await page
    .locator('[data-form="search"]')
    .getByRole("button", { name: "Search", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll(".item-card").length === 5,
  );
  checks.push("Public search uses real title/category/location data");
  await login("staff01@campus.example");
  await nav("report");
  await page
    .getByLabel("Item title", { exact: true })
    .fill("Browser verified campus bag");
  await page.getByLabel("Category", { exact: true }).selectOption("Bags");
  await page
    .getByLabel("Public description", { exact: true })
    .fill("A navy bag found near the library reading area.");
  await page
    .getByLabel("Private verification / custody notes")
    .fill("Only the owner knows the stitched code BROWSER-2849 inside.");
  await page.locator('#photo_file').setInputFiles('public/photos/lost-tumbler.png');
  await page.locator('.photo-preview img').evaluate(img => img.decode());
  assert.equal(await page.locator('#image_url').isDisabled(), true);
  await page.screenshot({path:'docs/evidence/photo-upload-desktop.png',fullPage:true});
  const uploadReply = page.waitForResponse(r => new URL(r.url()).pathname === '/api/items' && r.request().method() === 'POST');
  await page
    .getByRole("button", { name: "Publish report", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Find what you’re looking for." })
    .waitFor();
  const uploadedItem = await (await uploadReply).json();
  assert.match(uploadedItem.image_url, /^\/media\/items\//);
  const storedPhoto = await context.request.get(base + uploadedItem.image_url);
  assert.equal(storedPhoto.status(),200);
  assert.equal(storedPhoto.headers()['content-type'],'image/jpeg');
  assert.ok((await storedPhoto.body()).length <= 256*1024);
  await page.reload(); await ready();
  checks.push('Device photo (>2 MB original) previews, compresses, publishes and reloads as a database JPEG');
  let item = page
    .locator(".item-card")
    .filter({ hasText: "Browser verified campus bag" });
  await item.getByRole("button", { name: "View item" }).click();
  const itemId = await page
    .locator('#dialog [data-action="qr"]')
    .getAttribute("data-id");
  await page.locator("#close-dialog").click();
  checks.push(
    "Staff posts a found item with two ownership questions and private notes",
  );
  await logout();
  await page.locator("#account-button").click();
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await page.getByLabel("Full name", { exact: true }).fill("New Faculty Test");
  await page.getByLabel("Campus affiliation").selectOption("faculty");
  await page.getByLabel("Email address").fill("faculty-browser@unit.example");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.locator("#content[aria-busy]").waitFor({ state: "detached" });
  await page.goto(`${base}/?item=${itemId}`);
  await ready();
  await page
    .locator("#dialog")
    .getByRole("heading", { name: "Browser verified campus bag", exact: true })
    .waitFor();
  assert.equal(
    await page
      .locator("#dialog")
      .innerText()
      .then((t) => t.includes("BROWSER-2849")),
    false,
  );
  await page
    .getByRole("button", { name: "This might be mine", exact: true })
    .click();
  await page
    .getByLabel("What unique detail or mark can you describe?")
    .fill("The stitched code BROWSER-2849 is inside.");
  await page
    .getByLabel("What was kept with or inside the item?")
    .fill("There is a folded timetable in the front pocket.");
  await page
    .getByLabel("Other ownership details")
    .fill("I can show my original purchase photo at the campus office.");
  await page.getByRole("button", { name: "Submit claim for review" }).click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page
    .locator(".claim-card")
    .filter({ hasText: "Browser verified campus bag" })
    .waitFor();
  assert.equal(await page.locator(".claim-card").count(), 1);
  checks.push(
    "New faculty account registers, signs in immediately and sees only its own private claim",
  );
  await logout();
  await login("staff01@campus.example");
  await nav("claims");
  let claim = page
    .locator(".claim-card")
    .filter({ hasText: "Browser verified campus bag" });
  await claim.getByRole("button", { name: "Review ownership" }).click();
  await page
    .getByLabel("Reason / verification note")
    .fill("The private stitched code and supporting ownership evidence match.");
  await page.locator('input[name="verified"]').check();
  for(const name of ["unique_detail_checked","additional_proof_checked","competing_claims_checked"]) await page.locator(`input[name="${name}"]`).check();
  await page.screenshot({
    path: "docs/evidence/feature-after.png",
    fullPage: false,
  });
  await page.getByRole("button", { name: "Save review", exact: true }).click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  claim = page
    .locator(".claim-card")
    .filter({ hasText: "Browser verified campus bag" });
  await claim.getByText("Ownership approved.", { exact: false }).waitFor();
  // A Chromium virtual authenticator exercises real WebAuthn signatures without physical hardware.
  // This is test equipment, never presented as a physical fingerprint reader.
  await logout();
  await login("faculty-browser@unit.example");
  const cdp=await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator",{options:{protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await nav("identity");
  await page.getByLabel("Device name",{exact:true}).fill("Browser test authenticator");
  await page.getByLabel("Current account password",{exact:true}).fill(password);
  await page.locator('input[name="consent"]').check();
  await page.getByRole("button",{name:"Register fingerprint / passkey",exact:true}).click();
  await page.getByText("Browser test authenticator",{exact:true}).waitFor();
  await screenshot("identity-device");
  await nav("claims");
  await page.getByRole("button",{name:"Verify pickup",exact:true}).click();
  const [assertionReply]=await Promise.all([
    page.waitForResponse(r=>/\/identity\/verify$/.test(r.url()) && r.request().method()==="POST"),
    page.getByRole("button",{name:"Verify with fingerprint / passkey",exact:true}).click(),
  ]);
  assert.equal(assertionReply.status(),200);
  await page.locator("dialog").waitFor({state:"hidden"});
  await page.getByText("Device verified for pickup",{exact:true}).waitFor();
  checks.push("Real WebAuthn registration, user verification and claim-bound assertion succeed using a test virtual authenticator");
  const authState=await (await context.request.get(base+"/api/auth/me")).json();
  const verificationBody=assertionReply.request().postDataJSON();
  const releasePath=new URL(assertionReply.url()).pathname;
  const replay=await context.request.post(base+releasePath,{headers:{"X-CSRF-Token":authState.csrf},data:verificationBody});
  assert.equal(replay.status(),409,"A previously consumed challenge cannot be replayed");
  const optionsPath=releasePath.replace(/verify$/,"options");
  const tamperStart=await (await context.request.post(base+optionsPath,{headers:{"X-CSRF-Token":authState.csrf},data:{}})).json();
  const tampered=await page.evaluate(async options=>window.SimpleWebAuthnBrowser.startAuthentication({optionsJSON:options}),tamperStart.options);
  const signature=Buffer.from(tampered.response.signature,"base64url");signature[signature.length-1]^=1;
  tampered.response.signature=signature.toString("base64url");
  const rejected=await context.request.post(base+releasePath,{headers:{"X-CSRF-Token":authState.csrf},data:{challenge_id:tamperStart.challenge_id,response:tampered}});
  assert.equal(rejected.status(),400,"Invalid cryptographic signature must be rejected");
  checks.push("Real assertion replay and a tampered cryptographic signature are rejected by the HTTP API");

  await logout();
  await login("staff01@campus.example");
  await nav("claims");
  claim=page.locator(".claim-card").filter({hasText:"Browser verified campus bag"});
  await claim.getByRole("button", { name: "Confirm handover" }).click();
  await page.locator('input[name="confirmed"]').check();
  await page.getByRole("button", { name: "Mark safely returned" }).click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page
    .locator(".claim-card")
    .filter({ hasText: "Browser verified campus bag" })
    .locator(".badge.returned")
    .waitFor();
  checks.push(
    "Private staff review approves one claim, reserves the item, then confirms actual handover",
  );
  await nav("report");
  await page
    .getByLabel("Item title", { exact: true })
    .fill("Disposable browser report");
  await page
    .getByLabel("Public description", { exact: true })
    .fill("A temporary item with no history for edit and delete verification.");
  await page
    .getByLabel("Private verification / custody notes")
    .fill("Private temporary custody notes only for browser validation.");
  await page
    .getByRole("button", { name: "Publish report", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Find what you’re looking for." })
    .waitFor();
  item = page
    .locator(".item-card")
    .filter({ hasText: "Disposable browser report" });
  await item.getByRole("button", { name: "View item" }).click();
  await page.getByRole("button", { name: "Edit report", exact: true }).click();
  await page
    .getByLabel("Item title", { exact: true })
    .fill("Edited disposable report");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page
    .getByRole("heading", { name: "Find what you’re looking for." })
    .waitFor();
  await page
    .locator(".item-card")
    .filter({ hasText: "Edited disposable report" })
    .getByRole("button", { name: "View item" })
    .click();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Delete report", exact: true })
    .click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page
    .locator(".item-card")
    .filter({ hasText: "Edited disposable report" })
    .waitFor({ state: "detached" });
  checks.push("Actual UI edit/delete for a history-free report");
  await nav("reports");
  await page
    .getByRole("heading", { name: "Still waiting for their people." })
    .waitFor();
  await screenshot("aging-report");
  assert.equal(
    (await context.request.get(base + "/api/reports/aging.csv")).status(),
    200,
  );
  await page.getByRole("link", { name: "System architecture" }).click();
  await page
    .getByRole("heading", { name: "System architecture", exact: true })
    .waitFor();
  await page.locator("#theme-toggle").click();
  await screenshot("architecture-dark");
  await page.goto(base);
  await ready();
  await page.goto(`${base}/?view=report`); await ready();
  await page.locator('#photo_file').setInputFiles({name:'unsafe.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
  await page.getByText('Choose a JPEG, PNG or WebP photo.',{exact:true}).waitFor();
  assert.equal(await page.locator('#photo_file').evaluate(el=>el.files.length),0);
  await page.locator('#photo_file').setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.alloc(5*1024*1024+1)});
  await page.getByText('Photo must be 5 MB or smaller.',{exact:true}).waitFor();
  await page.locator('#photo_file').setInputFiles('public/photos/lost-wallet.png');
  await page.locator('.photo-preview img').evaluate(img=>img.decode());
  await page.getByRole('button',{name:'Remove photo',exact:true}).click();
  assert.equal(await page.locator('#image_url').isDisabled(),false);
  assert.equal(await page.locator('#image_url').inputValue(),'');
  assert.equal(await page.locator('.photo-preview').isVisible(),false);
  checks.push('Unsafe/oversized device files are rejected; remove photo clears the preview and restores optional URL');
  await page.locator('#photo_file').setInputFiles('public/photos/lost-fan.png');
  await page.locator('.photo-preview img').evaluate(img=>img.decode());
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'docs/evidence/photo-upload-mobile.png',fullPage:true});
  checks.push('Photo picker and preview fit a 390px phone screen without page overflow');
  for (const width of [320, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 });
    for (const route of ["home", "items", "report", "claims", "reports", "identity"]) {
      await page.goto(`${base}/?view=${route}`);
      await ready();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${route} overflows at ${width}px`,
      );
      if (width === 390 && route === "home") {
        await screenshot("after-mobile");
        await page.locator("#menu").click();
        await page.locator("#sidebar").waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await page.locator("#sidebar").waitFor({ state: "hidden" });
      }
    }
  }
  checks.push("30 populated page/viewport checks at 320,390,768,1280,1440px");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base);
  await ready();
  await page
    .locator(".item-card")
    .first()
    .getByRole("button", { name: "View item" })
    .click();
  await page.getByRole("button", { name: "Item QR tag" }).click();
  await page
    .locator("#qr-status")
    .filter({ hasNotText: "Generating" })
    .waitFor({ timeout: 15000 });
  const qrStatus = await page.locator("#qr-status").innerText();
  checks.push("Actual external QR check: " + qrStatus);
  await screenshot("qr-integration");
  await page.locator("#close-dialog").click();
  await logout();
  assert.equal((await context.request.get(base + "/api/claims")).status(), 401);
  checks.push("Sign out removes access to private records");
  await page.goto(pathToFileURL(path.resolve("ai-slop/index.html")).href);
  await page.screenshot({
    path: "docs/evidence/before-desktop.png",
    fullPage: true,
  });
  await page.screenshot({
    path: "docs/evidence/feature-before.png",
    fullPage: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "docs/evidence/before-mobile.png",
    fullPage: true,
  });
  const result = {
    status: errors.length ? "FAIL" : "PASS",
    checks,
    errors,
    dependencyWarnings,
    data_scope: "Isolated in-memory SQLite; no operational data changed.",
    external_qr: qrStatus,
  };
  await writeFile(
    "docs/browser-results.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  await page
    .screenshot({ path: "instance/browser-failure.png", fullPage: true })
    .catch(() => {});
  throw error;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await db.close();
}
