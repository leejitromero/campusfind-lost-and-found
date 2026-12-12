import { photoFields, preparePhotoUpload, clearPhotoPreview } from "./photos.js";
import {
  esc,
  icon,
  badge,
  art,
  heroArt,
  empty,
  heading,
  field,
  select,
  area,
  card,
  dateLabel,
} from "./ui.js";
import {identityUI, identityNotice, identityReady, evidenceChecklist, friendly} from "./identity.js";
const $ = (s) => document.querySelector(s),
  content = $("#content"),
  dialog = $("#dialog");
let me = null,
  csrfToken = null,
  meta = {},
  view = "home",
  version = 0,
  toastTimer,
  qrObjectUrl = null,
  currentEdit = null;
const staff = () => ["staff", "admin"].includes(me?.role);
const button = (label, action, kind = "secondary", id = "") =>
  `<button class="button ${kind}" data-action="${action}" ${id ? `data-id="${id}"` : ""}>${label}</button>`;
const errorBox = '<div class="error" data-error role="alert" hidden></div>';
function notify(message) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 4500);
}
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...options.headers,
    },
  });
  if (response.status === 204) return null;
  const data = await response
    .json()
    .catch(() => ({
      error: "The server could not respond. Please try again.",
    }));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
const send = (url, method, body) =>
  api(url, { method, body: JSON.stringify(body) });
function showProfile() {
  $("#profile").innerHTML = me
    ? `<span class="avatar">${esc(me.name[0])}</span><div class="profile-name">${esc(me.name)}</div><small>${esc(me.role === "member" ? me.affiliation + " member" : me.role === "admin" ? "System administrator" : "Office / security staff")}</small><button data-action="logout">Sign out ↗</button>`
    : '<div class="profile-name">A campus that cares.</div><small>Sign in to report or claim an item.</small>';
  $("#account-button").textContent = me
    ? me.name.split(" ")[0] + " · " + me.role
    : "Sign in";
  $("#claims-label").textContent = staff() ? "Claim reviews" : "My claims";
  document
    .querySelectorAll(".staff-only")
    .forEach((el) => (el.hidden = !staff()));
  document
    .querySelectorAll(".admin-only")
    .forEach((el) => (el.hidden = me?.role !== "admin"));
}
function showDialog(title, body, kicker = "CAMPUS COMMUNITY") {
  $("#dialog-title").textContent = title;
  $("#dialog-kicker").textContent = kicker;
  $("#dialog-body").innerHTML = body;
  if (!dialog.open) dialog.showModal();
}
function closeDialog() {
  dialog.close();
  if (qrObjectUrl) {
    URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = null;
  }
}
function auth(mode = "login") {
  const register = mode === "register";
  showDialog(
    register ? "Join your campus community" : "Welcome back",
    `<p class="dialog-description">${register ? "Create a student or faculty account. Office accounts are created by an administrator." : "Your next small act of kindness starts here."}</p><form data-form="${register ? "register" : "login"}">${register ? field("Full name", "name", "text", "", 'required minlength="3" maxlength="100" autocomplete="name"') + select("Campus affiliation", "affiliation", ["student", "faculty"]) : ""}${field("Email address", "email", "email", "", 'required autocomplete="username" maxlength="150"')}${field("Password", "password", "password", "", 'required minlength="10" maxlength="128" autocomplete="' + (register ? "new-password" : "current-password") + '"')}${errorBox}<button class="button w-full" type="submit">${register ? "Create account" : "Sign in to workspace"} ${icon("arrow")}</button></form><div class="dialog-foot">${register ? "Already have an account?" : "New to CampusFind?"} <button class="text-button" data-action="${register ? "login" : "register"}">${register ? "Sign in" : "Create an account"}</button></div>`,
  );
}
const identity = identityUI({api,send,getUser:()=>me,showDialog,closeDialog,navigate,notify,requireLogin,errorBox,button});
async function navigate(next) {
  clearPhotoPreview();
  view = next;
  const ticket = ++version;
  document.body.classList.remove("nav-open");
  $("#menu").setAttribute("aria-expanded", "false");
  const names = {
    home: "Overview",
    items: "Browse items",
    report: "Report an item",
    claims: staff() ? "Claim reviews" : "My claims",
    reports: "Aging report",
    users: "Manage accounts",
    identity: "Identity check",
  };
  $("#page-label").textContent = names[view] || "Overview";
  document.querySelectorAll("[data-view]").forEach((el) => {
    el.classList.toggle("active", el.dataset.view === view);
    if (el.dataset.view === view) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  history.replaceState(null, "", "/?view=" + view);
  content.innerHTML = '<div class="loading">Loading your workspace…</div>';
  content.setAttribute("aria-busy", "true");
  try {
    const html = await (
      {
        home: homeView,
        items: itemsView,
        report: () => reportView(),
        claims: claimsView,
        reports: reportsView,
        users: usersView,
        identity: identity.view,
      }[view] || homeView
    )();
    if (ticket !== version) return;
    content.innerHTML = html;
    if (view === "reports")
      document
        .querySelectorAll("[data-width]")
        .forEach((el) => (el.style.width = el.dataset.width + "%"));
  } catch (error) {
    if (ticket === version)
      content.innerHTML = empty(
        "We couldn’t load this page",
        error.message,
        button("Try again", "retry"),
      );
  } finally {
    if (ticket === version) content.removeAttribute("aria-busy");
  }
}
async function homeView() {
  const { data: items } = await api("/api/items");
  const found = items.filter(
      (x) => x.report_type === "found" && x.status === "open",
    ).length,
    lost = items.filter(
      (x) => x.report_type === "lost" && x.status === "open",
    ).length,
    returned = items.filter((x) => x.status === "returned").length,
    reserved = items.filter((x) => x.status === "reserved").length;
  const highlights = [
    ...items.filter((item) => item.image_url),
    ...items.filter((item) => !item.image_url),
  ].slice(0, 6);
  const stats = [
    ["Waiting to be found", found, "Open found items", "box"],
    ["Lost-item reports", lost, "Help someone reconnect", "search"],
    ["Safely returned", returned, "Physical handover confirmed", "check"],
    ["Verified claims", reserved, "Approved; awaiting pickup", "shield"],
  ];
  return (
    heading(
      "A little lost. A little closer.",
      "A shared space for your campus community.",
      button(icon("plus") + " Report an item", "report", ""),
    ) +
    `<section class="hero"><div class="hero-copy"><p class="eyebrow">GOOD THINGS FIND THEIR WAY BACK</p><h2>Lost something?<br>Let’s <em>find it together.</em></h2><p>From everyday essentials to things that mean everything. A better way to reconnect people with what’s theirs.</p>${button("Explore found items " + icon("arrow"), "browse-found", "dark")}</div><div class="hero-art">${heroArt()}<span class="hero-note">A small act. A happy reunion. ↗</span></div></section><section class="stats" aria-label="Current item statistics">${stats.map(([label, total, note, symbol]) => `<article class="stat"><div class="stat-top">${label}<span class="stat-icon">${icon(symbol)}</span></div><strong>${total}</strong><small>${note}</small></article>`).join("")}</section><div class="section-heading"><div><h2>Campus item reports</h2><p>Recognize something? A verified claim is the next step.</p></div><button class="text-button" data-action="browse">View all items →</button></div><div class="items-grid">${highlights.map(card).join("") || empty("Nothing reported yet", "Be the first to help an item find its person.", button("Report an item", "report", ""))}</div><div class="help-strip"><div><strong>A thoughtful report can change someone’s day.</strong><p>Keep unique ownership details private. Staff verify every claim before release.</p></div>${button("How claiming works " + icon("arrow"), "how")}</div>`
  );
}
async function itemsView(filters = {}) {
  const query = new URLSearchParams(
      Object.entries(filters).filter(([, v]) => v),
    ),
    { data, total } = await api("/api/items?" + query);
  return (
    heading(
      "Find what you’re looking for.",
      "Browse reports, narrow your search, and reconnect.",
      button(icon("plus") + " Report an item", "report", ""),
    ) +
    `<form class="toolbar" data-form="search"><input name="q" aria-label="Search items" placeholder="Search item, description or code…" value="${esc(filters.q || "")}" maxlength="120"><select name="report_type" aria-label="Report type"><option value="">Lost & found</option><option value="found" ${filters.report_type === "found" ? "selected" : ""}>Found items</option><option value="lost" ${filters.report_type === "lost" ? "selected" : ""}>Lost items</option></select><select name="category" aria-label="Category"><option value="">All categories</option>${meta.categories.map((v) => `<option ${filters.category === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select><select name="location" aria-label="Location"><option value="">All locations</option>${meta.locations.map((v) => `<option ${filters.location === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select><select name="status" aria-label="Status"><option value="">All statuses</option>${["open", "reserved", "returned", "archived"].map((v) => `<option ${filters.status === v ? "selected" : ""}>${v}</option>`).join("")}</select><button class="button" type="submit">${icon("search")} Search</button></form><div class="section-heading"><p class="muted">${total} ${total === 1 ? "report" : "reports"} in this view</p>${button("Clear filters", "browse")}</div><div class="items-grid">${data.map(card).join("") || empty("No matching items", "Try another location, category or search term.")}</div>`
  );
}
function requireLogin(title) {
  return (
    heading(title, "Your campus account keeps your activity in one place.") +
    empty(
      "Sign in to continue",
      "Use your account or create a new student/faculty account.",
      button("Sign in", "login", ""),
    )
  );
}
function reportView(item = null) {
  if (!me) return requireLogin("Report an item");
  currentEdit = item;
  return (
    heading(
      item ? "Update your report." : "Someone will be glad you did.",
      "A clear report is the first step toward a happy reunion.",
    ) +
    `<div class="form-layout"><form class="panel" data-form="item" ${item ? `data-id="${item.id}"` : ""}><div class="section-heading"><h2>${item ? "Edit item details" : "Tell us about the item"}</h2>${badge(item?.report_type || "found")}</div><div class="form-grid">${select("Report type", "report_type", ["found", "lost"], item?.report_type || "found")}${select("Category", "category", meta.categories, item?.category || "Other")}${field("Item title", "title", "text", item?.title || "", 'required minlength="3" maxlength="100" placeholder="e.g. Navy canvas backpack"')}${select("Campus location", "location", meta.locations, item?.location || meta.locations[0])}${field("Date found / last seen", "date_reported", "date", item?.date_reported || meta.today, `required min="2000-01-01" max="${meta.today}"`)}${photoFields(item?.image_url || "")}${area("Public description", "description", item?.description || "", 'required minlength="10" maxlength="700" placeholder="Color, general appearance and where it was found. Keep unique identifiers private."')}</div><div id="ownership-fields" ${item?.report_type === "lost" ? "hidden" : ""}><div class="subhead"><h3>Help staff verify the real owner</h3><p>Ask two questions only the owner should know. Private notes are visible only to staff and the reporter.</p></div>${field("Ownership question 1", "question_one", "text", item?.question_one || "What unique detail or mark can you describe?", 'minlength="8" maxlength="180"')}${field("Ownership question 2", "question_two", "text", item?.question_two || "What was kept with or inside the item?", 'minlength="8" maxlength="180"')}${area("Private verification / custody notes", "verification_notes", item?.verification_notes || "", 'minlength="10" maxlength="700" placeholder="Describe identifying details staff can compare with the claimant’s answers. Do not repeat these details in the public description."')}</div>${errorBox}<div class="form-actions"><button class="button" type="submit">${item ? "Save changes" : "Publish report"} ${icon("arrow")}</button>${button("Cancel", "browse")}</div></form><aside class="form-aside">${icon("heart")}<h3>A little detail goes a long way.</h3><ol><li>Choose the right category and location.</li><li>Keep ownership clues out of the public description.</li><li>Found items should be kept safely at the campus office.</li><li>Claims are reviewed by staff before handover.</li></ol><p>Illustrations are shown when no item photo is supplied.</p></aside></div>`
  );
}
async function detail(id) {
  const item = await api("/api/items/" + id);
  showDialog(
    item.title,
    `<div class="item-image detail-image">${item.image_url ? `<img src="${esc(item.image_url)}" alt="Photo of ${esc(item.title)}" decoding="async" referrerpolicy="no-referrer">` : art(item.category)}</div><div class="section-heading">${badge(item.report_type)}${badge(item.status)}</div><p class="dialog-description">${esc(item.description)}</p><div class="detail-meta"><div><small>CAMPUS LOCATION</small>${esc(item.location)}</div><div><small>FOUND / LAST SEEN</small>${dateLabel(item.date_reported)}</div><div><small>ITEM REFERENCE</small>${esc(item.code)}</div><div><small>REPORTED BY</small>${esc(item.reporter)}</div></div>${item.verification_notes ? `<div class="evidence private-note"><b>Private custody notes</b><p>${esc(item.verification_notes)}</p></div>` : ""}<div class="form-actions">${item.report_type === "found" && item.status === "open" && item.reporter_id !== me?.id ? button("This might be mine", "claim", "", id) : ""}${button("Item QR tag", "qr", "secondary", id)}${item.can_edit ? button("Edit report", "edit", "secondary", id) + button("Delete report", "delete", "danger", id) : ""}${staff() && item.status === "open" ? button("Archive item", "archive", "secondary", id) : ""}</div><p class="dialog-note muted">A QR tag identifies the report. It does not prove ownership.</p>`,
    item.code,
  );
}
async function claim(id) {
  if (!me) return auth();
  const item = await api("/api/items/" + id);
  showDialog(
    "Tell us why it’s yours.",
    `<p class="dialog-description">${esc(item.title)} · ${esc(item.code)}<br>Your answers are private and reviewed by campus staff.</p><form data-form="claim" data-id="${id}">${area(esc(item.question_one), "answer_one", "", 'required minlength="8" maxlength="600"')}${area(esc(item.question_two), "answer_two", "", 'required minlength="8" maxlength="600"')}${area("Other ownership details", "proof", "", 'required minlength="15" maxlength="1000" placeholder="When did you last have it? What details or evidence can staff check in person?"')}${errorBox}<button class="button" type="submit">Submit claim for review ${icon("arrow")}</button></form>`,
    "OWNERSHIP VERIFICATION",
  );
}
async function claimsView() {
  if (!me) return requireLogin("Your claims, in one place.");
  const { data } = await api("/api/claims");
  return (
    heading(
      staff()
        ? "A careful check. A rightful return."
        : "Your claims, in one place.",
      staff()
        ? "Compare private ownership answers, verify, then arrange handover."
        : "Track your request from verification to collection.",
    ) +
    data
      .map(
        (c) =>
          `<article class="claim-card"><div class="section-heading"><div><p class="eyebrow">${esc(c.item_code)} · CLAIM #${c.id}</p><h3>${esc(c.item_title)}</h3></div>${badge(c.status)}</div><p>${staff() ? `Claimed by ${esc(c.claimant)} · ${esc(c.claimant_email)}` : "Staff will review your ownership details before approving pickup."}</p><details><summary>View ownership details</summary><div class="evidence"><b>${esc(c.question_one)}</b><p>${esc(c.answer_one)}</p></div><div class="evidence"><b>${esc(c.question_two)}</b><p>${esc(c.answer_two)}</p></div><div class="evidence"><b>Other proof</b><p>${esc(c.proof)}</p></div>${staff() ? `<div class="evidence private-note"><b>Private item / custody notes</b><p>${esc(c.verification_notes)}</p></div>` : ""}</details>${c.decision_note ? `<p><b>Review note:</b> ${esc(c.decision_note)}</p>` : ""}${c.status === "approved" ? '<div class="notice">Ownership approved. The item is reserved until staff confirm physical handover.</div>' : ""}${identityNotice(c)}<div class="form-actions">${staff() && c.status === "pending" ? button("Review ownership", "review", "", c.id) : ""}${c.claimant_id === me.id && c.status === "approved" ? button("Verify pickup", "pickup-identity", "", c.id) : ""}${staff() && c.claimant_id !== me.id && c.status === "approved" ? button("Confirm handover", "handover", "dark", c.id) : ""}${c.claimant_id === me.id && c.status === "pending" ? button("Withdraw claim", "cancel-claim", "secondary", c.id) : ""}${button("View item", "detail", "secondary", c.item_id)}</div></article>`,
      )
      .join("") +
    (!data.length
      ? empty(
          "No claim requests yet",
          "Browse found items and submit ownership answers when you recognize something.",
          button("Browse items", "browse", ""),
        )
      : "")
  );
}
async function review(id) {
  const { data } = await api("/api/claims"),
    c = data.find((x) => x.id === Number(id));
  if (!c) throw new Error("Claim not found.");
  const competing=data.filter(x=>x.item_id===c.item_id && x.id!==c.id);
  const comparison=`<details class="competing-claims"><summary>Compare other claims for this item (${competing.length})</summary>${competing.length ? competing.map(x=>`<div class="evidence"><b>Claim #${x.id} ? ${esc(x.claimant)} ? ${esc(x.status)}</b><p>${esc(x.answer_one)}</p><p>${esc(x.answer_two)}</p><p>${esc(x.proof)}</p></div>`).join("") : "<p>No other claims have been submitted.</p>"}</details>`;
  showDialog(
    "Review ownership",
    `<p class="dialog-description">${esc(c.item_title)} · ${esc(c.claimant)}</p><div class="evidence private-note"><b>Private custody notes</b><p>${esc(c.verification_notes)}</p></div><div class="evidence"><b>${esc(c.question_one)}</b><p>${esc(c.answer_one)}</p><b>${esc(c.question_two)}</b><p>${esc(c.answer_two)}</p><b>Other ownership proof</b><p>${esc(c.proof)}</p></div>${comparison}<form data-form="review" data-id="${id}">${evidenceChecklist}${select("Decision", "status", ["approved", "rejected"])}${area("Reason / verification note", "decision_note", "", 'required minlength="10" maxlength="600" placeholder="State what matched or why the claim is being rejected."')}<label class="check-label"><input type="checkbox" name="verified" required>I checked both ownership answers against the private notes and supporting evidence.</label>${errorBox}<button class="button" type="submit">Save review</button></form>`,
    "STAFF VERIFICATION",
  );
}
async function handoverForm(id) {
  const {data}=await api("/api/claims");
  const c=data.find(c=>c.id===Number(id));
  if(!c)throw Error("Claim not found.");
  const ready=identityReady(c);
  showDialog(
    "Confirm the actual handover",
    `${identityNotice(c)}<p class="dialog-description">Verify the claimant's campus ID and release the correct item in person. Device verification confirms account access; it does not establish ownership.</p>${ready ? `<form data-form="handover" data-id="${id}">${c.identity_method==="demo" ? '<label class="check-label demo-state"><input type="checkbox" name="accept_demo" required>I acknowledge this is a DEMO simulation; no fingerprint was scanned.</label>' : ""}<label class="check-label"><input type="checkbox" name="confirmed" required>I checked the claimant's identity and physically handed over the correct item.</label>${errorBox}<button class="button dark" type="submit">Mark safely returned</button></form>` : '<p class="notice">Ask the claimant to sign in, open My claims and choose Verify pickup. Then reopen this form.</p>'}`,
    "COLLECTION CONFIRMATION",
  );
}

async function reportsView(filters = {}) {
  if (!staff())
    return empty(
      "Staff workspace",
      "Sign in using a campus staff or administrator account.",
      button("Sign in", "login", ""),
    );
  const params = new URLSearchParams({
      cutoff: filters.cutoff || meta.today,
      minimum: filters.minimum || "0",
    }),
    r = await api("/api/reports/aging?" + params);
  return (
    heading(
      "Still waiting for their people.",
      "Current open found items, grouped by how long they have been unclaimed.",
      `<a class="button secondary" href="/api/reports/aging.csv?${params}">${icon("download")} Export CSV</a>`,
    ) +
    `<form class="toolbar" data-form="aging"><input type="date" name="cutoff" aria-label="Age calculation cutoff" value="${r.cutoff}" max="${meta.today}" min="2000-01-01" required><select name="minimum" aria-label="Minimum age">${[0, 7, 30, 60, 90].map((n) => `<option value="${n}" ${r.minimum === n ? "selected" : ""}>${n === 0 ? "All ages" : n + "+ days"}</option>`).join("")}</select><button class="button">Apply filters</button></form><div class="report-buckets">${Object.entries(
      r.buckets,
    )
      .map(
        ([label, count]) =>
          `<div class="bucket"><span>${label}</span><strong>${count}</strong><div class="bar"><i data-width="${r.total ? Math.round((count / r.total) * 100) : 0}"></i></div></div>`,
      )
      .join(
        "",
      )}</div><div class="panel"><div class="section-heading"><h2>Unclaimed inventory</h2><p class="muted">${r.total} found items</p></div><p class="muted">Age = cutoff date minus found date. Reserved, returned and archived items are excluded. This view uses current item status; it does not reconstruct past inventory status.</p><div class="table-wrap"><table><thead><tr><th>Item</th><th>Location</th><th>Found date</th><th>Days unclaimed</th><th>Open record</th></tr></thead><tbody>${r.data.map((x) => `<tr><td><b>${esc(x.title)}</b><br><small>${esc(x.code)} · ${esc(x.category)}</small></td><td>${esc(x.location)}</td><td>${x.date_reported}</td><td><b>${x.days_unclaimed} days</b></td><td><button class="text-button" data-action="detail" data-id="${x.id}">View item →</button></td></tr>`).join("") || '<tr><td colspan="5">No items match the selected age filters.</td></tr>'}</tbody></table></div></div>`
  );
}
async function usersView() {
  if (me?.role !== "admin")
    return empty(
      "Administrator workspace",
      "Only administrators manage user accounts.",
    );
  const { data } = await api("/api/admin/users");
  return (
    heading(
      "The people behind your campus.",
      "Manage access without changing item or claim history.",
      button(icon("plus") + " Create account", "create-user", ""),
    ) +
    `<div class="panel"><div class="table-wrap"><table><thead><tr><th>Name / email</th><th>Role</th><th>Affiliation</th><th>Status</th><th>Action</th></tr></thead><tbody>${data.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small>${esc(u.email)}</small></td><td>${esc(u.role)}</td><td>${esc(u.affiliation)}</td><td>${badge(u.active ? "open" : "archived")}</td><td>${u.id === me.id ? "<small>Your account</small>" : button(u.active ? "Deactivate" : "Reactivate", u.active ? "disable-user" : "enable-user", "secondary", u.id)}</td></tr>`).join("")}</tbody></table></div></div>`
  );
}
function createUserForm() {
  showDialog(
    "Create a campus account",
    `<p class="dialog-description">Choose the right role. Staff review claims; administrators also manage accounts.</p><form data-form="user">${field("Full name", "name", "text", "", 'required minlength="3" maxlength="100"')}${field("Email address", "email", "email", "", 'required maxlength="150"')}${field("Initial password", "password", "password", "", 'required minlength="10" maxlength="128"')}${select("Account role", "role", ["member", "staff", "admin"], "staff")}${select("Affiliation", "affiliation", ["student", "faculty", "office"], "office")}${errorBox}<button class="button">Create account</button></form>`,
  );
}
async function qr(id) {
  showDialog(
    "A tag that leads back here.",
    `<div class="qr-box"><div id="qr-status" class="loading">Generating an item QR tag…</div><div id="qr-image"></div><p><a class="link" href="/?item=${id}">Open item record without QR</a></p><p>A QR tag opens the item record. It never approves a claim.</p></div>`,
    "ITEM QR TAG",
  );
  try {
    const r = await fetch("/api/items/" + id + "/qr");
    if (!r.ok) {
      const d = await r.json();
      throw new Error(d.error);
    }
    qrObjectUrl = URL.createObjectURL(await r.blob());
    if (!dialog.open) {
      URL.revokeObjectURL(qrObjectUrl);
      return;
    }
    $("#qr-status").textContent =
      "QR ready · " + (r.headers.get("X-QR-Source") || "provider");
    $("#qr-status").className = "muted";
    $("#qr-image").innerHTML =
      `<img src="${qrObjectUrl}" alt="QR code linking to this item record">`;
  } catch (e) {
    if ($("#qr-status")) {
      $("#qr-status").className = "error";
      $("#qr-status").textContent = e.message;
    }
  }
}
async function mutate(url, method, body, message) {
  await send(url, method, body);
  closeDialog();
  notify(message);
  await navigate(view);
}
document.addEventListener("click", async (event) => {
  const nav = event.target.closest("[data-view]");
  if (nav) {
    await navigate(nav.dataset.view);
    return;
  }
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action,
    id = target.dataset.id;
  try {
    if (await identity.action(action,id,target)) return;
    if (action === "login") auth();
    else if (action === "register") auth("register");
    else if (action === "logout") {
      await send("/api/auth/logout", "POST", {});
      me = null;
      csrfToken = null;
      showProfile();
      closeDialog();
      notify("Signed out.");
      await navigate("home");
    } else if (action === "browse") await navigate("items");
    else if (action === "browse-found") {
      await navigate("items");
      content.innerHTML = await itemsView({
        report_type: "found",
        status: "open",
      });
    } else if (action === "report") await navigate("report");
    else if (action === "retry") await navigate(view);
    else if (action === "detail") await detail(id);
    else if (action === "claim") await claim(id);
    else if (action === "qr") await qr(id);
    else if (action === "review") await review(id);
    else if (action === "handover") await handoverForm(id);
    else if (action === "create-user") createUserForm();
    else if (action === "edit") {
      const item = await api("/api/items/" + id);
      closeDialog();
      await navigate("report");
      content.innerHTML = reportView(item);
    } else if (
      action === "delete" &&
      confirm("Delete this report? Reports with claim history are protected.")
    )
      await mutate("/api/items/" + id, "DELETE", {}, "Report deleted.");
    else if (
      action === "archive" &&
      confirm("Archive this open report? It will stop accepting claims.")
    )
      await mutate(
        "/api/items/" + id,
        "PATCH",
        { status: "archived" },
        "Item archived.",
      );
    else if (
      action === "cancel-claim" &&
      confirm(
        "Withdraw this pending claim? You cannot resubmit for this same item.",
      )
    )
      await mutate(
        "/api/claims/" + id + "/cancel",
        "PATCH",
        {},
        "Claim withdrawn.",
      );
    else if (
      ["disable-user", "enable-user"].includes(action) &&
      confirm("Change access for this account? Existing records are preserved.")
    )
      await mutate(
        "/api/admin/users/" + id,
        "PATCH",
        { active: action === "enable-user" },
        "Account access updated.",
      );
    else if (action === "how")
      showDialog(
        "A rightful return, in four steps.",
        `<div class="evidence"><b>1. Find the report</b><p>Search by category, location or description.</p></div><div class="evidence"><b>2. Share ownership details</b><p>Answer both private questions and explain how staff can verify your claim.</p></div><div class="evidence"><b>3. Staff verify the evidence</b><p>Approval reserves the item; a rejected claim includes a reason.</p></div><div class="evidence"><b>4. Collect at the campus office</b><p>Verify your registered device in My claims, then staff check your identity and confirm handover.</p></div>`,
      );
  } catch (error) {
    notify(error.message);
  }
});
document.addEventListener("change", (event) => {
  if (event.target.name === "report_type") {
    $("#ownership-fields").hidden = event.target.value !== "found";
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  const kind = form.dataset.form,
    data = Object.fromEntries(new FormData(form)),
    error = form.querySelector("[data-error]");
  if (error) error.hidden = true;
  const submit = form.querySelector("[type=submit],button:not([type])");
  if (submit) submit.disabled = true;
  try {
    if (await identity.submit(kind,data,form)) return;
    if (["login", "register"].includes(kind)) {
      const result = await send("/api/auth/" + kind, "POST", data);
      me = result.user;
      csrfToken = result.csrf;
      showProfile();
      closeDialog();
      notify(
        kind === "register" ? "Your campus account is ready." : "Welcome back.",
      );
      await navigate("home");
    } else if (kind === "search") content.innerHTML = await itemsView(data);
    else if (kind === "aging") {
      content.innerHTML = await reportsView(data);
      document
        .querySelectorAll("[data-width]")
        .forEach((el) => (el.style.width = el.dataset.width + "%"));
    } else if (kind === "item") {
      await preparePhotoUpload(form, data);
      await send(
        "/api/items" + (form.dataset.id ? "/" + form.dataset.id : ""),
        form.dataset.id ? "PUT" : "POST",
        data,
      );
      notify("Your report is saved.");
      await navigate("items");
    } else if (kind === "claim") {
      await send("/api/items/" + form.dataset.id + "/claims", "POST", data);
      closeDialog();
      notify("Claim submitted. Staff will check your ownership details.");
      await navigate("claims");
    } else if (kind === "review")
      await mutate(
        "/api/claims/" + form.dataset.id,
        "PATCH",
        { ...data, verified: form.elements.verified.checked, unique_detail_checked:form.elements.unique_detail_checked.checked, additional_proof_checked:form.elements.additional_proof_checked.checked, competing_claims_checked:form.elements.competing_claims_checked.checked },
        "Review saved.",
      );
    else if (kind === "handover")
      await mutate(
        "/api/claims/" + form.dataset.id + "/handover",
        "POST",
        { confirmed: form.elements.confirmed.checked, accept_demo:form.elements.accept_demo?.checked === true },
        "Handover confirmed. Item safely returned.",
      );
    else if (kind === "user")
      await mutate("/api/admin/users", "POST", data, "Campus account created.");
  } catch (e) {
    if (error) {
      error.textContent = friendly(e);
      error.hidden = false;
      error.scrollIntoView({ block: "nearest" });
    } else notify(e.message);
  } finally {
    if (submit?.isConnected) submit.disabled = false;
  }
});
$("#close-dialog").addEventListener("click", closeDialog);
dialog.addEventListener("close", () => {
  if (qrObjectUrl) {
    URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = null;
  }
});
$("#menu").addEventListener("click", () => {
  const open = document.body.classList.toggle("nav-open");
  $("#menu").setAttribute("aria-expanded", String(open));
});
$("#scrim").addEventListener("click", () => {
  document.body.classList.remove("nav-open");
  $("#menu").setAttribute("aria-expanded", "false");
});
$("#account-button").addEventListener("click", () =>
  me
    ? notify(
        "Signed in as " +
          me.name +
          ". Use Sign out in the navigation to switch accounts.",
      )
    : auth(),
);
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
async function boot() {
  const initial = new URLSearchParams(location.search),
    item = initial.get("item"),
    next = initial.get("view") || "home";
  try {
    const [account, metadata] = await Promise.all([
      api("/api/auth/me"),
      api("/api/meta"),
    ]);
    me = account.user;
    csrfToken = account.csrf;
    meta = metadata;
    showProfile();
    await navigate(next);
    if (item) await detail(item);
  } catch (e) {
    content.innerHTML = empty(
      "We couldn’t connect",
      e.message,
      button("Try again", "retry"),
    );
  }
}
// A real Promise chain: the page reports initialization failures and always clears its busy state.
content.setAttribute("aria-busy", "true");
boot()
  .then(() => (document.documentElement.dataset.ready = "true"))
  .catch((e) => notify(e.message))
  .finally(() => content.removeAttribute("aria-busy"));

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    document.body.classList.remove("nav-open");
    $("#menu").setAttribute("aria-expanded", "false");
  }
});
