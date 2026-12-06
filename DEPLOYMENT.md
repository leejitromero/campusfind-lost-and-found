# CampusFind deployment and maintenance

Current state: local implementation, 50 tests, Node 22/24 CI, browser verification and actual cloud sample provisioning are complete. Vercel project **leejit-romero-s-projects/elec3-cs02-campusfind** exists; private Production environment setup/public deployment remain pending. Database: **elec3-cs02-campusfind**, group campusfind, Singapore, Starter free with overages disabled. Counts: 61 users (21 admin, 20 staff, 20 member), 40 items, 20 claims. Evidence: docs/cloud-results.json and docs/cloud-flow-results.json. This is a separate project from Coop Ledger; do not reuse its database, app tokens or Vercel project.

## Local commands

Node 22.16+ / 24. Run `npm install`, `npm run seed`, `npm start`. Open http://localhost:3000. Alternative: stop the server then `npm run dev`. Local credentials: ignored instance/admin-credentials.txt. Seed passwords: ignored instance/sample-credentials.json. Changing env text alone does not rotate stored password hashes.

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
- Main-branch deployments are enabled in vercel.json. A genuine teammate should review feature PRs; do not invent contributions or self-approve on their behalf.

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

Vercel Hobby and Turso free-tier availability/limits change; consult [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Turso pricing](https://turso.tech/pricing). No paid plan or card is required by this implementation. Vercel's temporary files cannot hold the authoritative DB; startup refuses local-only storage there. SQL requests are bounded to 10 seconds; QR fetch to 5 seconds. QR cache/throttling are per function instance, not a global distributed guarantee.

Redeploy the previous verified source to roll back code, retaining the same stable secrets and DB. This does not undo saved record changes; data rollback requires its own verified backup plan. Do not blindly retry a write after an uncertain network result—refresh records first.

Cloud uploads, outbound email and automated identity scoring are not built. Staff must follow actual campus custody and release procedures. These limitations are documented, not hidden behind placeholder success messages.
