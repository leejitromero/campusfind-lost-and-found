# CampusFind deployment and maintenance

Live URL: **[https://elec3-cs02-campusfind.vercel.app](https://elec3-cs02-campusfind.vercel.app)**. Vercel project **leejit-romero-s-projects/elec3-cs02-campusfind** is deployed with private Production settings and its separate GitHub repository connected. 55 local tests pass; actual hosted browser checks passed registration, posting, private claims, review, handover, edit/delete, reports, QR and 25 page/viewport combinations. Database: **elec3-cs02-campusfind**, group campusfind, Singapore, Starter free with overages disabled. Counts: 61 users (21 admin, 20 staff, 20 member), 40 items, 20 claims. Evidence: docs/cloud-results.json, docs/cloud-flow-results.json, docs/live-browser-results.json and docs/deployment-results.json. This is a separate project from Coop Ledger; do not reuse its database, app tokens or Vercel project.

## Local commands

Node 22.16+ or 24.x LTS. Run `npm install`, `npm run seed`, `npm start`. Open http://localhost:3000. Alternative: stop the server then `npm run dev`. Local credentials: ignored instance/admin-credentials.txt. Seed passwords: ignored instance/sample-credentials.json. Changing env text alone does not rotate stored password hashes.

## Persistent database

1. In your own Turso account, create a separate Turso-engine database, ideally near Singapore. Use the current official @tursodatabase/serverless driver, not a legacy libSQL-only driver for a Turso-engine DB.
2. Issue a DB-scoped app token. Store endpoint/token privately; never send them in chat or Git. Keep free-plan overages disabled. Current quotas/pricing must be checked in the owner's account.
3. Load that database's environment privately: NODE_ENV=production, APP_URL=the final HTTPS origin, stable SESSION_SECRET (32+ characters), ADMIN_EMAIL and ADMIN_PASSWORD (10–128 characters), TURSO_DATABASE_URL and TURSO_AUTH_TOKEN. Leave DATABASE_PATH unset online.
4. Initialize schema and owner by running against those settings, then `npm run seed` explicitly. Verify 20 member, 20 staff, 20 sample admin plus owner; 40 items and 20 claims. Sessions/migrations are runtime tables, not fixture-quota entities.
5. Save a private pre-change backup before later data migrations. Never reset or reseed the ledger-equivalent history as routine deployment.

## Vercel

- Separate project/repository, root ./, Express framework, Node 24, Singapore function region.
- Install command: `npm ci --include=dev`. Build: `npm run build`. Entrypoint src/app.js. `src/server.js` is for npm start/dev locally.
- Set this project's private Production environment variables. Do not share previews with the production DB without an explicit data plan.
- Verify health and all three role logins on the actual public HTTPS URL. Check public access settings: a panel must not need the developer's Vercel login.
- Main-branch deployments are enabled in vercel.json. The verified release was published by CLI from fix/deployment-readiness. PR #1 remains open for a genuine teammate review before merge; the default main snapshot does not yet contain these fixes. After that review/merge, main pushes can deploy through the connected repository. Do not invent contributions or self-approve on another person’s behalf.

## Required live checks

1. /api/health is 200 and stored records survive a fresh function/redeployment.
2. Register a new fictional member, sign in immediately, submit an item/claim, staff review and actual handover confirmation.
3. Test existing member/staff/admin samples, permissions, private evidence isolation and logout.
4. Try invalid values, duplicate/self claims, repeat review/handover; inspect edit/delete protection.
5. Aging inventory and filtered CSV match; returned/reserved items are excluded.
6. Generate an actual goQR PNG through the backend; also show a friendly fallback when unavailable. Do not label mock results as live provider proof.
7. Phone views, architecture light/dark, before/after comparison and image assets work from the deployed URL.
8. Put the final URL in README, repository About and the class-sheet Remarks; rehearse on the presentation PC.

## Runtime limits and rollback

Vercel Hobby and Turso free-tier availability/limits change; consult [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Turso pricing](https://turso.tech/pricing). No paid plan or card is required by this implementation. Vercel's temporary files cannot hold the authoritative DB; startup refuses local-only storage there. SQL requests are bounded to 10 seconds; QR fetch to 5 seconds. Ordinary remote SQL work opens/closes a fresh stream; atomic transactions retain a single stream through commit/rollback. This prevents failures after the provider expires an idle stream. Foreign keys are enabled on each fresh stream; uncertain writes are never replayed blindly. QR cache/throttling are per function instance, not a global distributed guarantee.

Redeploy the previous verified source to roll back code, retaining the same stable secrets and DB. This does not undo saved record changes; data rollback requires its own verified backup plan. Do not blindly retry a write after an uncertain network result—refresh records first.

Device photo uploads persist in the existing Turso database through the item_photos table; no additional storage account or Vercel filesystem writes are needed. Outbound email and automated identity scoring are not built. Staff must follow actual campus custody and release procedures. These limitations are documented, not hidden behind placeholder success messages.


Fingerprint/device verification deployment: the schema adds four technical tables on startup; it does not rewrite existing users, passwords, items or claims. Back up the target database before first startup and rehearse on a copy. Install dependencies with npm ci, keep APP_URL equal to the public canonical HTTPS origin, and include the bundled WebAuthn client in the function files (vercel.json). Live and localhost passkeys require separate enrollment. Production/Vercel always rejects demo verification even if ALLOW_DEMO_VERIFICATION is set; use a supported real passkey device. Staff approval now requires the private-detail/supporting-proof/competing-claims checklist, and handover requires a fresh claimant device check. Preserve real physical handover records; use disposable fixtures for tests.
