# CampusFind — Paano gamitin at ipaliwanag (Taglish)

**Team:** Jit Lee S. Romero · Kentwinsley R. Maravilla · Cristopher T. Domantay

## 1. One-minute explanation

“Sir, ang CampusFind ay campus lost-and-found tracker. Sa halip na scattered Facebook posts, nasa iisang searchable system ang reports. Ang found item ay may dalawang ownership questions at private custody notes. Member ang nagsu-submit ng answers at proof; staff ang nagre-review. Approval reserves the item, tapos may hiwalay na physical handover confirmation bago markahang returned. May aging report para makita kung gaano na katagal ang unclaimed items.”

**Main flow:** May nakahanap at nag-post → Ibang user ang nagsumite ng ownership claim → Staff checks the proof → Approved claim reserves the item → Physical handover → Returned.

### Visual flow ng system

```mermaid
flowchart TD
    A[Reporter: sign in at Report an item] --> B[Found report: category, location, date, description, two ownership questions at private notes]
    B --> C[Publish report: item OPEN]
    C --> D[Ibang user na posibleng owner: Browse items, search at View item]
    D --> E[Sign in, This might be mine, answer both questions at submit proof]
    E --> F[Claim PENDING; item stays OPEN]
    F --> G[Staff or admin: Review ownership, compare answers and private notes]
    G --> H{Sapat at tugma ba ang proof?}
    H -->|Hindi| I[Claim REJECTED with reason; item stays OPEN]
    H -->|Oo| J[Claim APPROVED; item RESERVED; other pending claims rejected]
    J --> K[Staff checks identity at pickup and physically hands over the item]
    K --> L[Confirm handover: claim and item RETURNED]
    C -.-> M[Staff Aging report: currently OPEN found items only]
```

**Importanteng pagkakaiba:** Ang **pending/approved/rejected** ay decision status ng claim. Ang **open/reserved/returned/archived** ay status ng item. Kapag may pending claim, open pa rin ang item. Kapag approved, reserved muna; kapag na-confirm ang physical handover, saka returned.

**Ibang branches:** Public browsing does not require login. A lost report is a notice of a missing item and does not accept claims; use a separate found report when the item is actually found, because there is no automatic lost-to-found conversion. A claimant may withdraw only a pending claim. An unsuccessful/withdrawn claim cannot be submitted again by the same account for the same item in this version. Staff may archive an open item after all pending claims are resolved. All roles use Sign out when finished; the admin also manages accounts.

## 2. Roles at accounts

| Role | Gawain |
|---|---|
| Member | Student/faculty. Report, search, submit proof, track sariling claims. |
| Staff | Security/office. Member features plus review, handover, archive at aging report. |
| Admin | Staff permissions plus create/deactivate accounts. |

Mas mataas ang admin kaysa staff sa account management. Hindi puwedeng gawing admin ng public registration ang sarili; member lang ang bagong public account. May 20 sample accounts bawat role, bukod sa initial owner admin. Sample records are fictional.

**Online:** [https://elec3-cs02-campusfind.vercel.app](https://elec3-cs02-campusfind.vercel.app). **Private account list:** `C:\Users\leeji\Downloads\CampusFind_Accounts.txt`. For a fresh local installation, use private `instance/admin-credentials.txt` (email line 1; password line 2). Sample passwords: `instance/sample-credentials.json`; sample emails: `member01@campus.example`, `staff01@campus.example`, `admin01@campus.example` through 20. Hindi printed sa public guide ang passwords.

## 3. Buksan ang system, login at logout

1. Local: `npm install`, `npm run seed`, then `npm start`. Open http://localhost:3000. Alternative development: stop server, then `npm run dev`.
2. Online: use the final verified HTTPS URL in README/DEPLOYMENT; no local terminal needed.
3. Click **Sign in**, type email/password → **Sign in to workspace**.
4. New member: **Create an account**, full name, student/faculty affiliation, email at password (10–128 characters) → **Create account**. Automatic login pagkatapos successful registration.
5. Logout: **Sign out** sa navigation, sa ilalim ng profile. Sa phone, buksan ang menu. Mag-sign out bago lumipat ng account sa iisang browser. Closing the tab alone is not logout.

## 4. Normal workflow: actual buttons

### A. Report an item

1. Signed-in user → **Report an item**.
2. Choose **found** o **lost**, category, location, found/last-seen date, title at public description. Optional ang device photo upload (JPEG/PNG/WebP, up to 5 MB) o HTTPS photo URL; may preview at remove/replace.
3. Found item: ilagay ang dalawang questions at **Private verification / custody notes**. Example question: “What is written on the inside label?” Ang expected identifying detail ay sa private notes, hindi public description.
4. **Publish report**. Open ang initial item status. For actual property, follow the campus office's custody procedure; the app does not physically collect items.
5. Existing history-free item: **View item → Edit report**; **Save changes**. **Delete report** is allowed only if open and walang claim history. Staff may archive open items after pending reviews are resolved.

### B. Find and submit a claim

1. **Browse items** → search or category/location/type/status filters → **Search**.
2. **View item → This might be mine**. Lost reports do not accept claims; open found items do.
3. Answer both questions and give **Other ownership details**. Be specific; do not submit real ID numbers or financial secrets in sample demonstrations.
4. **Submit claim for review**. Pending muna; member sees only own claims.
5. Puwedeng **Withdraw claim** habang pending. Walang repeat submission sa same item/account, even after withdrawal/rejection, sa current version.

### C. Staff verification at release

1. Login staff/admin → **Claim reviews** → correct item → **Review ownership**.
2. Compare both answers and additional proof with private custody notes. Check other evidence in person when needed. Walang automated identity/credit-style score.
3. Choose approved/rejected; enter a reason of at least 10 characters; tick the ownership-check confirmation → **Save review**.
4. Approved: reserved ang item. Other pending claims for that same item are rejected atomically. Rejected: may reason; item stays open unless another approved claim exists.
5. On pickup, verify claimant identity and physically release the item. **Confirm handover** → tick confirmation → **Mark safely returned**.
6. Returned ang claim at item. Approval alone is never proof of actual release. Staff cannot review or release to their own claiming account.

### D. Unclaimed-item aging

1. Staff/admin → **Aging report**.
2. Set cutoff date and minimum age → **Apply filters**.
3. Age = cutoff minus found date. Buckets: 0–7, 8–30, 31–60, 61+ days.
4. Only currently **open found** items are counted. Lost, reserved, returned and archived items are excluded.
5. **Export CSV**. This uses current statuses, not a reconstructed inventory history. An older cutoff only changes the age calculation/eligible found dates.

### E. QR tag at admin accounts

- **View item → Item QR tag**. The backend calls goQR, validates the PNG and caches it. QR/link opens the item; it does not approve ownership. If down, use the direct item link.
- Admin → **Manage accounts → Create account** to add member/staff/admin. Deactivate keeps history and removes access/sessions; you cannot deactivate your own current account.

## 5. Mahalagang rules at limits

- Two ownership answers (8–600 characters each), proof 15–1000 characters. Private notes/questions are required for found items.
- No own-report claim, duplicate claim, self-review, second approval or repeated handover.
- Approving, competing-claim rejection and reservation happen in one transaction; rollback on failure.
- A unique approved/returned claim per item is also enforced by the database.
- Password hashes are stored in SQL. Private generated credentials stay outside Git/ZIP.
- Session cookie is HttpOnly/SameSite; signed-in changes need a CSRF token. Frontend hiding alone is not access control; backend checks every protected route.
- No payments, automatic email or automatic ownership proof are claimed. Device uploads are compressed and saved in local SQLite or live Turso; photo URLs and no-photo reports also work. Illustrations are placeholders for missing photos, not actual item evidence.
- Separate local SQLite and hosted Turso records; do not expect localhost data to automatically appear online.
- Samples are loaded explicitly with `npm run seed`; rerun does not duplicate/reset records. Never delete the DB to clean the folder.

## 6. Simpleng code map

| File | Paliwanag |
|---|---|
| src/server.js | Reads PORT and listens. |
| src/app.js | Express, security middleware, static pages, routes and lazy deployment initialization. |
| src/routes.js | REST URLs and request/response orchestration. |
| src/services/items.js | Create/edit, claims, approval, handover and aging. |
| src/services/auth.js | Password hashing/checking, users and session tokens. |
| src/services/qr.js | Real external API request, timeout, cache and Promise chain. |
| src/utils/validation.js | Small synchronous validators, aging arithmetic and safe CSV. |
| src/db/index.js + worker.js | Async SQL adapter; local worker and hosted driver; transaction rollback. |
| public/app.js + ui.js | Browser state, fetch, forms, dialogs and reusable components. |

**When Save is clicked:** browser forms JSON → fetch /api → JSON/session/CSRF/role middleware → route → validation/service → parameterized SQL → JSON → updated screen or friendly error.

## 7. Suggested 12–14 minute demo

1. Problem/users (1 minute), architecture + two runtime flows (2 minutes).
2. New faculty account and existing sample staff/admin login; publish a found item, ownership claim, review and handover (4–5 minutes).
3. Show invalid input, edit/delete a history-free record, aging/CSV and actual QR integration (1–2 minutes).
4. `npm test`; `npm start` / `npm run dev`; before/after comparison (2 minutes).
5. README, real contributor history and remaining group work (1 minute).

Use separate browser profiles for member/staff to save time; keep private passwords off the projector. Rehearse twice. Actual Q&A is independent; study these answers first and explain in your own words.

## 8. Possible Q&A

**Q1. Bakit kailangan ang system?** Para sa centralized search at verification. Hindi sapat na may nagsabing “akin”; may private answers at accountable staff decision.

**Q2. Sino ang users?** Students/faculty = member role; office/security = staff; admin manages accounts. Affiliation is not another authorization role.

**Q3. Automatic ba ang approval?** Hindi. Staff compares answers and notes; the system enforces the decision and record transitions.

**Q4. Approved means returned na?** Hindi. Approved = reserved. Returned only after identity check and confirmed physical handover.

**Q5. Paano kung dalawang tao ang nag-claim?** Multiple pending requests are allowed, but only one winner. Approval reserves in a transaction and rejects competing pending requests; the DB has a unique one-winner index.

**Q6. Puwede bang staff mag-approve sa sarili?** Hindi. The server rejects reviewing/releasing the staff user's own claim. Hindi UI-only restriction.

**Q7. Bakit private ang identifying notes?** Kapag public ang expected answer, puwedeng kopyahin ng ibang claimant. Public listing does not expose staff custody notes.

**Q8. Paano ine-enforce ang privacy?** Public item responses omit verification notes. Members get only own claims; staff/admin can review the queue. Endpoints check the session's stored role.

**Q9. Ano ang REST API?** Resource routes under /api using HTTP methods and JSON: e.g. GET /api/items, POST /api/items, PUT /api/items/:id, DELETE /api/items/:id.

**Q10. Ano ang status codes?** 201 create, 204 delete/logout, 400 invalid input, 401 unsigned/bad credentials, 403 not allowed, 404 missing, 409 conflict/history, 500 unexpected failure, 503 unavailable provider.

**Q11. Ano ang middleware?** Functions before/after routes: Express JSON parser, Helmet, session/CSRF/role guards and final error middleware. They enforce shared rules consistently.

**Q12. Sync versus async?** Small validation is sync and returns immediately. Password hashing, files, DB and fetch are awaited. Local SQL runs in a worker so the request event loop is not blocked by SQLite calls.

**Q13. Saan ang callback at Promise chain?** fs.readFile callback in db/index.js, wrapped in a Promise; QR service uses .then/.catch/.finally for request/error/in-flight cleanup. Other operations use async/await.

**Q14. Paano pag nag-fail ang external API?** Five-second timeout, non-200/PNG checks, friendly 503 and direct item link. Success is cached; failure is not presented as a fake QR.

**Q15. Bakit sa backend ang QR request?** Central timeout/validation/cache, no ownership secrets sent, and consistent failure handling. API is keyless, but the client still calls our own route.

**Q16. May payment requirement ba?** Wala para sa case na ito dahil walang money collection. QR tagging is not a payment integration.

**Q17. Paano stored ang passwords?** Async salted scrypt hashes; token hashes for sessions. Plain credential files are private local handoff files, never public Git/ZIP.

**Q18. Bakit Turso online kung SQLite local?** Local function files are temporary on Vercel. A persistent remote database keeps records across restarts/deploys; localhost and online data are separate.

**Q19. Ano ang npm scripts?** prestart installs dependencies before start. start listens normally; dev uses built-in watch and env file; test runs node --test; seed explicitly loads repeat-safe fictional records.

**Q20. Paano ninyo alam na tama?** 53 real tests cover validation boundaries, API statuses, async failure, roles/privacy, transactions, competing claims and mocked QR. Browser checks cover actual use and phone widths. Tests reduce risk, not proof of zero bugs.

**Q21. Paano ang aging?** Days between found date and selected cutoff for currently open found items. Reserved/returned/archived/lost reports are excluded; it is not full historical status reconstruction.

**Q22. Bakit restricted ang edit/delete?** Existing ownership evidence/reviews must remain consistent. Only open history-free reports are editable/deletable; account deactivation keeps history.

**Q23. Ano ang inayos from scratch?** Real ownership questions/privacy, safe one-winner review and handover, real aging, persistent sessions, validation, API tests and modular UI. Baseline comparison has the same six feature tests: before fails five, after passes six.

**Q24. Ano pa ang kailangang gawin ng group?** Review/understand the code, genuine own commits/peer review, class-sheet URL, slides and rehearsal. Live deployment, sample quotas and hosted end-to-end checks are already verified; see docs/deployment-results.json and docs/live-browser-results.json.
