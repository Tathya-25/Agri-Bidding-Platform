> Status: **Approved 2026-12-09.** Source of truth for the 5-day MVP. Update it when decisions change.

# AgriBids: Audit + Self-Hosted Harvesting Platform, 5-Day Plan

## Context
The repo is a Google AI Studio prototype: a client-only React SPA on Firebase Auth/Firestore, with a localStorage "demo store" fallback and Gemini called from the browser. The professor wants a **self-hosted harvesting bidding platform** that runs on spare personal laptops on a LAN, with these pieces: Producer / Bidder / Contractor roles, a sealed-bid lifecycle with Open/Submitted/Approved/Archived views, AI-assisted bid assignment driven by reputation, contract execution with proof photos and Producer verification (Done / Half Done / Not Done), comments, reviews, notifications, and versioned T&C acceptance. This document is the approved audit plus build plan (approved 2026-12-09).

**Decisions confirmed with user:**
- The verdict is **final**: one submission, one verdict and review, then archived. There is no rework loop.
- **Required bidding deadline + lazy expiry.** No cron job.
- **Fixed account role at signup** (`producer` | `bidder`). *Contractor* is derived per contract.

---

## 1. Codebase Audit

### Firebase-bound / broken at build time
- `src/config/firebase.ts:4` imports the gitignored `firebase-applet-config.json`. A fresh clone fails `lint` and `build`.
- `src/services/api.ts:32-33` hard-codes the Firebase project ID and console URL. `Auth.tsx:266-303` shows a "Enable in Firebase Console" banner to end users.
- `Auth.tsx:174-219`: Google popup sign-in and password-reset email both need internet and Firebase. Neither works on an offline LAN.
- `firestore.rules`:
  - `:20` lets a user rewrite their own `role` (privilege escalation).
  - `:35-36` lets a user with *no profile* create orders.
  - `:40` lets the owner set any field or status on an order.
  - `:64-67` lets the order owner rewrite a bid's `amount`.
  - `:26` makes open orders readable without auth.
  - No values or transitions are validated anywhere.

### Mocked / misleading behaviour (the biggest correctness risks)
- **Silent localStorage fallback everywhere:**
  - `api.ts:274, 312, 344, 383, 421, 465` route to localStorage whenever `!auth.currentUser`.
  - `api.ts:293-304, 334-338, 371-374, 402-413, 443-446` swallow Firestore errors and write to localStorage instead. Data "saves" but exists only in one browser tab.
- **`acceptBidTransaction` fake success:** `api.ts:543-574` handles any non-guard failure (network, permission) by applying the accept *locally*. The UI says "accepted" while the server is unchanged.
- **Known race:** `api.ts:505-507`. A bid created after the query stays `pending` on an assigned order.
- **Mock orders leak into the real marketplace:** `api.ts:365-367`. An empty Firestore shows `mock-*` orders, and bids on them go to localStorage (`api.ts:421`).
- **Client-side seeding:** `api.ts:580-599`. Any logged-in client seeds orders owned by fake `mock-cust-*` IDs.
- **Dev role toggle changes authorization:**
  - `AuthContext.tsx:132` computes `effectiveRole = devModeRole || profile.role`.
  - `App.tsx:26` routes on it.
  - `Navbar.tsx:33-59` shows the toggle to every user.
  - `signInDemo` (`AuthContext.tsx:87-118`) builds a fake `FirebaseUser` cast.
- **Routing loop:** `App.tsx:50-54` wraps `/role-selection` in a `ProtectedRoute` that redirects `!profile` to `/role-selection`. This most likely loops for new Google users.
- **T&C checkbox is cosmetic:** `Auth.tsx:57, 611-622`. Nothing is persisted, there is no version, and there is no policy text.
- **AI is client-side and solves the wrong problem:**
  - `ai.ts:3` bundles `VITE_GEMINI_API_KEY` into the browser.
  - `ai.ts:13-18` uses a preview model with HIGH thinking (slow).
  - It advises *bidders* on price. The requirement is ranking bids *for the Producer* by reputation.

### Domain gaps vs requirements
- `types/index.ts`:
  - No image, deadline, structured location, contract, review or notification types.
  - `CropStage` (`:13`) covers non-harvest stages.
  - Roles are `Customer | Bidder`.
- `CustomerDashboard.tsx`:
  - Bids load only while the order is open (`:137`).
  - Bidder identity shows as a truncated UID with no reputation (`:208`).
  - Accept uses `window.confirm` (`:144`).
  - After assignment there is nothing beyond a banner (`:226-231`).
- `BidderMarketplace.tsx`:
  - No "my bids" view.
  - Duplicate bids on the same order are possible.
  - The amount is unvalidated `parseFloat` (`:40`).
- `package.json`:
  - Name is `react-example`.
  - `express`, `dotenv` and `tsx` are unused.
  - `clean` uses `rm -rf` (fails in PowerShell).
  - There is a `bun.lock` but no `package-lock.json`, so installs on the laptops are not reproducible.

### Keep vs rewrite
| Keep (restyle/rewire) | Rewrite / delete |
|---|---|
| `components/ui/Button`, `Input`, `Modal` (add `size` prop), `utils/cn.ts`, Tailwind theme | `services/api.ts` → thin `fetch` client |
| `Navbar` shell (drop dev toggle, add bell + role badges) | `context/AuthContext.tsx` → cookie session via `/api/auth/me` |
| `CustomerDashboard` form + `WorkOrderCard` JSX → `ProducerDashboard` | `services/ai.ts` → **delete** (moves to server) |
| `BidderMarketplace` grid + bid modal | `pages/RoleSelection.tsx` → **delete** (role chosen at signup) |
| `Auth.tsx` sign-in/sign-up layout & role cards (strip Google/Firebase/reset) | `config/firebase.ts`, `firestore.rules`, `firebase-applet-config.example.json`, `firebase` dep → **delete** |
| `AcceptBidError` concept (becomes a 409 `ApiError` that must reach the toast) | `types/index.ts` → `shared/types.ts` used by both sides |

---

## 2. Self-Hosted Laptop Architecture

- **Runtime:**
  - Node ≥ 22 (the dev machine has Node 24.21).
  - Express 4 runs TypeScript directly through `tsx` in dev and prod (`tsx server/index.ts`), so there is no server compile step.
  - Add `"engines": {"node": ">=22"}`.
  - Commit `package-lock.json` and drop `bun.lock`.
- **DB: SQLite** (WAL mode, `foreign_keys=ON`, `busy_timeout=5000`).
  - SQLite beats PostgreSQL here: no service to install or configure, one file to back up, survives reboots, and a synchronous API makes `BEGIN IMMEDIATE` transactions trivial.
  - Classroom-scale concurrency is far below SQLite's single-writer limit.
  - **Driver choice for zero-pain installs (decided in Slice 0):**
    - Prefer built-in `node:sqlite` (`DatabaseSync`). It has no native build, so no `node-gyp` failure is possible on the laptops.
    - Wrap it in `server/db/connection.ts`, which exports `db` and a `runInImmediateTransaction(fn)` helper (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` on throw).
    - Use `better-sqlite3` only if Slice 0 shows a `node:sqlite` blocker (for example a missing API, or an experimental warning that can't be silenced cleanly). Even then, only if it installs from a prebuilt binary with no compile step on Windows + Node 24.
    - Services only call the helper, so the driver can be swapped without touching them.
- **Migrations:** numbered `server/db/migrations/*.sql`, applied at boot and tracked with `PRAGMA user_version`. No ORM; repository functions use prepared statements.
- **Validation:** `zod` on every request body and query.
- **Auth:**
  - `bcryptjs` (pure JS, no native build) for password hashing.
  - **Opaque random session token in an httpOnly, `SameSite=Lax` cookie.** Only its SHA-256 hash is stored in the `sessions` table. This is preferred over JWT because it is revocable (logout / reset), there is no signing-secret management, and it is simpler.
  - `secure` flag controlled by env (off on plain LAN HTTP).
  - CSRF: SameSite=Lax plus a required `X-Requested-With: agribids` header on mutating requests.
  - Login rate limit of 10 attempts per minute per IP (in-memory).
  - Password reset is a CLI script (`npm run reset-password -- email`), since there is no email on a LAN.
- **RBAC (server-side only):**
  - `requireAuth`, then `requireRole('producer'|'bidder')`.
  - Resource guards in services: `assertOrderOwner`, `assertContractParty`, `assertContractor`, `assertProducerOfContract`.
  - The client role is used only for UI routing.
- **Uploads:** `multer` disk storage under `DATA_DIR/uploads/{orders,proofs}/`.
  - Random UUID filenames.
  - Allowed MIME types and extensions: JPEG/PNG/WebP only.
  - 5 MB per file, 5 files max.
  - Order images are served to authenticated users at `/media/orders/:file`.
  - Proof photos go only through the guarded `GET /api/contracts/:id/photos/:photoId`.
  - Seed orders use bundled **SVG placeholder images** generated per crop (no licensing issue). User SVG uploads are rejected.
- **Serving:**
  - Prod: `npm run build && npm start`. Express serves `/api`, `/media` and `dist/`, with an SPA fallback, on one origin and port (`PORT=8080`, `HOST=0.0.0.0`). Users browse to `http://<laptop-ip>:8080`.
  - Dev: `npm run dev` uses `concurrently` to run Vite on :3000 (with `server.proxy` `/api` and `/media` → :4000) and `tsx watch server/index.ts`. `DISABLE_HMR` handling stays as is.
- **AI:** `@google/genai` stays, server-side only. `GEMINI_API_KEY` and `GEMINI_MODEL` (a fast flash-class model by default) come from env, with an 8 s timeout and a deterministic fallback (§3).
- **Env (`.env`):** `PORT`, `HOST`, `DATA_DIR` (DB + uploads, default `./data`, gitignored), `SESSION_TTL_DAYS`, `COOKIE_SECURE`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `DEMO_MODE` (shows seeded demo logins), `API_PROXY_TARGET`.
- **Two-laptop split (later):**
  - Keep a single origin so cookies work over HTTP.
  - Laptop A runs the full app and DB.
  - Laptop B can run `npm start` with `API_PROXY_TARGET=http://A:8080`. That proxies `/api` and `/media` and serves only `dist/`.
  - Do not split the SQLite file across machines.
- **Ops:**
  - `npm run backup` (`VACUUM INTO data/backups/<ts>.db`).
  - `docs/DEPLOY.md` covers Windows Task Scheduler / `start.bat` autostart on boot, the firewall rule for the port, and finding the LAN IP.
- **Live updates:** a `usePolling` hook (notifications count every 15 s; open lists every 20 s and on focus) replaces `onSnapshot`. SSE is a stretch goal only.

### Directory layout
```
server/  index.ts config.ts
         db/{connection.ts, migrate.ts, seed.ts, migrations/001_init.sql}
         middleware/{auth.ts, errors.ts, upload.ts, csrf.ts}
         routes/{auth,legal,workOrders,bids,contracts,notifications,users}.ts
         services/{workOrders,bids,contracts,notifications,reputation,expiry,legal}.ts
         services/ranking/{score.ts, gemini.ts}
         tests/*.test.ts            (node:test via `tsx --test`)
shared/  types.ts  legal.ts (policy keys, versions, full T&C text)
src/     services/api.ts (fetch client + ApiError) hooks/usePolling.ts pages/... components/...
```
The frontend imports shared code as `@/shared/...` (the alias points to the repo root). The server uses relative imports. `tsconfig` gets `"types": ["node"]` and covers `server/` and `shared/`, so `npm run lint` checks both sides.

---

## 3. Data Model & State Machines

All IDs are `TEXT` UUIDs. Times are `INTEGER` epoch ms. Money is `INTEGER` rupees.

| Table | Columns (key constraints) |
|---|---|
| `users` | id, email UNIQUE COLLATE NOCASE, password_hash, role CHECK(`producer`,`bidder`), display_name, org_name, phone NULL, created_at |
| `sessions` | token_hash PK, user_id FK, created_at, expires_at |
| `legal_acceptances` | id, user_id FK, policy_key CHECK(`producer_terms`,`bidder_terms`), policy_version, context CHECK(`registration`,`post_order`,`place_bid`,`accept_bid`), subject_id NULL, accepted_at, ip, user_agent |
| `work_orders` | id, producer_id FK, title, crop_type, area_acres REAL CHECK>0, village, district, state, location_note, description, image_path, image_is_placeholder, harvest_window_start, harvest_window_end, bidding_closes_at, status CHECK(`open`,`assigned`,`closed`,`expired`,`cancelled`), created_at, updated_at |
| `bids` | id, work_order_id FK, bidder_id FK, amount_inr INTEGER CHECK>0, note, status CHECK(`pending`,`accepted`,`rejected`,`expired`), created_at, decided_at · **UNIQUE(work_order_id, bidder_id)** |
| `contracts` | id, work_order_id UNIQUE FK, bid_id UNIQUE FK, producer_id, contractor_id, agreed_amount_inr, status CHECK(`active`,`submitted_for_review`,`verified`), verification_outcome NULL CHECK(`done`,`half_done`,`not_done`), ai_recommendation_id NULL, created_at, submitted_at, verified_at |
| `completion_submissions` | id, contract_id UNIQUE FK, contractor_id, note, submitted_at |
| `submission_photos` | id, submission_id FK, file_name, mime, size_bytes, created_at |
| `comments` | id, contract_id FK, author_id FK, body CHECK(len 1–2000), created_at |
| `reviews` | id, contract_id UNIQUE FK, producer_id, contractor_id, rating CHECK 1–5, body, created_at |
| `notifications` | id, user_id FK, type, title, body, link, is_read, created_at · INDEX(user_id, is_read, created_at) |
| `ai_recommendations` | id, work_order_id FK, source CHECK(`gemini`,`deterministic`), model NULL, payload_json, created_at |

**Bidder → Contractor:** this is **derived, not stored.** A user is the Contractor on contract X exactly when `contracts.contractor_id = user.id`. `users.role` stays `bidder`, so the user can keep bidding on other open orders. `/api/auth/me` returns `activeContractCount`. The UI shows a "Contractor · N active" badge, a "My Contracts" tab, and the contract workspace. Every contract endpoint checks `contractor_id`, never the role.

**State machines** (each transition runs in one `runInImmediateTransaction(...)` with guarded `UPDATE ... WHERE status=?`. If `changes !== 1`, it returns 409):

```
WorkOrder:  open ──accept(bid)──▶ assigned ──contract verified──▶ closed
            open ──deadline passed (lazy)──▶ expired
            open ──producer cancel──▶ cancelled
Bid:        pending ──▶ accepted   (the chosen bid)
            pending ──▶ rejected   (sibling accepted, or order cancelled)
            pending ──▶ expired    (order expired)
Contract:   (created on accept) active ──contractor submit (note + 1–5 photos)──▶ submitted_for_review
            submitted_for_review ──producer verify {outcome, rating, review}──▶ verified   [final]
            active ──producer "Mark Not Done (No-Show / Incomplete)" {rating, review}──▶ verified(not_done)   [final]
```
**No-show escape hatch:** from `active` the Producer may verify, but only with `outcome='not_done'`. This needs a rating and a review. It closes the order, notifies the contractor, and counts in reputation like any other Not Done. No `completion_submissions` row is created, so the contract shows "No proof submitted". Producers cannot pick Done or Half Done without a submission.

**Atomic accept** (`services/contracts.ts acceptBid`, one IMMEDIATE transaction from step 2):
1. Run lazy expiry, in its own transaction, so that a 409 below does not roll it back.
2. Assert the caller owns the order, the order is `open` and before its deadline, and the bid is `pending` and belongs to this order.
3. Require a `termsVersion` that matches the current `producer_terms`.
4. `UPDATE bids SET status='accepted'` on the winner (guarded).
5. `UPDATE bids SET status='rejected' WHERE work_order_id=? AND status='pending' AND id<>?`.
6. `UPDATE work_orders SET status='assigned' WHERE status='open'` (guarded).
7. `INSERT contracts`, linking the latest `ai_recommendation_id`.
8. `INSERT legal_acceptances(context='accept_bid')`.
9. Insert notifications for the winner ("You're now the Contractor") and the rejected bidders.

`placeBid` checks `status='open'` inside its own IMMEDIATE transaction, which closes the old Firestore race.

**Lazy expiry** (`services/expiry.ts`): a throttled middleware (at most every 30 s) plus an explicit call before the place-bid and accept transactions. It sets `open` orders past `bidding_closes_at` to `expired`, sets their `pending` bids to `expired`, and notifies the producer and bidders.

**Verify** (one transaction):
- Requires the caller to be the producer, and `status='submitted_for_review'` (or `active`, for `not_done` only).
- Body is `{outcome, rating 1–5, review text, expectedStatus?}`. `expectedStatus` is the status the Producer was looking at. If it has changed, the answer is 409 `CONTRACT_CHANGED`.
- Sets contract `verified` + outcome, inserts the review, sets the order to `closed`, and notifies the contractor.
- Contractors have **no** route that accepts an `outcome`.

**View definitions (server-computed `tab` filters):**
- *Producer:* Open = orders `open`. Active Contracts = contracts `active`/`submitted_for_review`. Archived = orders `closed`/`expired`/`cancelled`.
- *Bidder:* Open = marketplace. Submitted = all own bids with status. Approved/Contracts = own `accepted` bids whose contract is not `verified`. Archived = bids that are `rejected`/`expired`, or `accepted` with a `verified` contract.
- List DTOs carry `contractId` wherever one exists. Archived `closed` orders and archived accepted bids **link to `/contracts/:id`**, so proof photos, comments and the review stay viewable. The thread stays open after verification.

**AI ranking** (`services/ranking`):
- **Deterministic score**, always computed (0–100):
  - 0.45 × price (`minBid / bid`)
  - 0.25 × completion (done=1, half=0.5, not=0, Bayesian prior 0.6 at weight 2)
  - 0.20 × rating (avg/5, Bayesian prior 3.5 at weight 2)
  - 0.10 × experience (`min(done + halfDone, 10) / 10`; Not Done jobs earn nothing)
  - Each bid also gets plain-English reason strings ("Lowest price", "3/3 jobs Done").
- **Gemini:** only if `GEMINI_API_KEY` is set. It receives *anonymised* bid features (labels A/B/C, no names or emails) plus the deterministic scores, and returns a structured-JSON recommendation and rationale. On timeout or error the result falls back to `source:'deterministic'`.
- The result is stored in `ai_recommendations`. The AI never auto-accepts; the Producer clicks Accept.

---

## 4. API Contract (all JSON; `{error:{code,message}}` on failure)
| Method & path | Who | Notes |
|---|---|---|
| POST `/api/auth/register` | public | role, profile, `termsVersion` → legal_acceptance(registration) + session |
| POST `/api/auth/login` · `/logout` · GET `/me` | public / auth | `/me` → user + `activeContractCount` + current terms versions |
| GET `/api/legal/:policyKey` | public | full text + version |
| GET `/api/work-orders?tab=open` | any auth | marketplace; bidders get `myBid` summary, never other bids |
| GET `/api/work-orders/mine?tab=open\|archived` | producer | own orders |
| POST `/api/work-orders` | producer | multipart (optional image), `termsVersion` required |
| GET `/api/work-orders/:id` | owner; any bidder if open; else bidders who bid | bidder view has no other bids |
| POST `/api/work-orders/:id/cancel` | owner, open only | pending bids → rejected |
| POST `/api/work-orders/:id/bids` | bidder; not before/after deadline; unique | `termsVersion` required; notifies producer |
| GET `/api/work-orders/:id/bids` | owner only | includes each bidder's reputation summary |
| POST `/api/work-orders/:id/ai-ranking` | owner, open | deterministic + optional Gemini |
| POST `/api/work-orders/:id/accept` | owner | `{bidId, termsVersion}` → contract; 409 `ORDER_NOT_OPEN` / `BIDDING_CLOSED` / `BID_NOT_ACCEPTABLE` |
| GET `/api/bids/mine?tab=submitted\|approved\|archived` | bidder | |
| GET `/api/contracts?tab=active\|archived` | producer (own) / contractor (own) | |
| GET `/api/contracts/:id` | contract parties | includes submission, photos meta, review, liability summary |
| POST `/api/contracts/:id/submission` | **contractor only**, status active | multipart note + 1–5 photos → `submitted_for_review`; notifies producer |
| GET `/api/contracts/:id/photos/:photoId` | contract parties | streams the file |
| GET/POST `/api/contracts/:id/comments` | contract parties, **any status incl. verified** | notifies the other party |
| POST `/api/contracts/:id/verify` | **producer of contract only**; status `submitted_for_review` (any outcome) or `active` (only `not_done`) | `{outcome, rating, review, expectedStatus?}` → verified + order closed |
| GET `/api/users/:id/reputation` | producers, or self | counts by outcome, avg rating, recent reviews |
| GET `/api/notifications` · `/unread-count` · POST `/:id/read` · `/read-all` | own only | |
| GET `/api/health` | public | |

**Frontend routes:**
- Public: `/login`, `/signup`, `/terms/:policy`.
- Producer: `/producer` (tabs Open · Contracts · Archived), `/producer/orders/new`, `/producer/orders/:id` (bids, AI panel, accept modal with T&C checkbox).
- Bidder: `/marketplace`, `/my-bids` (tabs Submitted · Approved/Contracts · Archived).
- Shared: `/contracts/:id` (workspace: summary + liability box, proof upload or proof gallery, 3-button verify + rating/review for the producer only, comment thread) and `/notifications`.
- UI copy says **Producer** everywhere; "Customer" is retired.

---

## 5. Build Plan: 6 Vertical Slices / 5 Days
Every slice ends with: `npm run lint`, `npm run build`, `npm test` (from Slice 1 on), then `npm start` and the manual checks listed.

**Day 1 AM, Slice 0: Server skeleton + DB**
- Pick the SQLite driver per §2:
  - Smoke-test `node:sqlite` `DatabaseSync` with WAL and an IMMEDIATE transaction on Node 24.
  - Check that `npm install better-sqlite3` would pull a prebuilt binary (no `node-gyp`).
  - Record the decision in `CLAUDE.md`.
- Add deps: `zod`, `cookie-parser`, `concurrently` (+ `@types`) now. Add `bcryptjs` and `multer` in the slices that use them.
- Create `server/index.ts`, `config.ts`, migrations, `/api/health`, static `dist/` + SPA fallback, Vite proxy, and scripts `dev`/`start`/`test`/`seed`/`backup`.
- Verify: `npm install` succeeds on a target-like laptop; `/api/health` returns ok; the built UI loads from :8080 from another device on Wi-Fi.

**Day 1 PM, Slice 1: Auth, sessions, T&C at signup, seed; remove Firebase**
- Server auth routes, session middleware, RBAC helpers.
- `shared/legal.ts` with v1 Producer and Bidder T&C covering:
  - The platform as intermediary/facilitator only.
  - Crop, weather and equipment risk on the parties.
  - Payment settled directly between the parties, outside the platform.
  - Disputes: comments → good-faith negotiation → local mediation / applicable law, with the platform's liability limited.
- Seed script (`npm run seed`, idempotent: wipes and reseeds `DATA_DIR`). Users come in Slice 1; the rest is filled in as each slice adds its tables. The final seed fills **every view**:
  - Users: 2 producers, 3 bidders.
  - At least 2 open orders with SVG placeholders and pending bids.
  - 1 `active` contract.
  - 1 `submitted_for_review` contract with a placeholder proof image.
  - At least 2 historic `verified` contracts with reviews (mixed Done / Half Done / Not Done), so AI ranking works immediately.
  - 1 `expired` order.
- Frontend:
  - Rewrite `AuthContext` and `api.ts`.
  - Strip Google, reset and Firebase from `Auth.tsx`; add the T&C modal + checkbox.
  - Delete `RoleSelection`, the dev toggle, all Firebase files and the `firebase` dep.
  - Demo quick-login buttons appear only when `DEMO_MODE=true`.
- Verify: register as each role (a `legal_acceptances` row exists); log in and out; a bidder cannot reach producer routes (API returns 403 even with a crafted request); tests for RBAC and auth pass.
- **Done (2026-12-10).** Deviations from this plan:
  - The full demo seed landed here, because the schema already existed.
  - The CLI is `server/scripts/seed.ts`; the logic is in `server/db/seed.ts`.
  - `CustomerDashboard` and `BidderMarketplace` became placeholder `ProducerHome` / `BidderHome` shells until Slice 2, which recovers their JSX from `eb66c2d`.
  - `src/services/ai.ts` and `VITE_GEMINI_API_KEY` were deleted early.
  - The RBAC 403 test uses a test-only probe route (`createApp({ extraApiRoutes })`) until Slice 2's real routes exist.
  - The login rate limit stays in Slice 6.

**Day 2, Slice 2: Work orders + images + sealed bids + expiry**
- Server endpoints for orders and bids, multer uploads, and lazy expiry.
- Producer dashboard reworked from `CustomerDashboard`: structured location, image, harvest window, deadline, terms checkbox.
- Marketplace cards with image, location and deadline.
- `/my-bids` Submitted tab.
- Verify:
  - A producer posts an order with an image, and the image shows to a bidder on another device.
  - A duplicate bid gets 409.
  - A bidder cannot see another bidder's amount (GET by bidder B).
  - An order with a past deadline shows as Archived/expired for both sides.
  - Tests cover bid uniqueness and expiry.
- **Done (2026-12-10).** Deviations from this plan:
  - Lazy expiry commits in its own transaction *before* the bid transaction, not inside it. A late bid's 409 would otherwise roll the expiry back. Slice 3's accept must do the same.
  - Multer uses memory storage, not disk storage: a file is written only after the form, the Terms and its magic bytes are checked, so rejected uploads never reach disk.
  - An order without a photo has no image file; the UI draws a crop tile.
  - Bidders are not told how many bids an order has.
  - Notifications for new bids and expired orders move to Slice 3, with the notification service.
  - All three `/my-bids` tabs landed here, wired to the seeded contracts.

**Day 3 AM, Slice 3: Atomic accept, contracts, notifications**
- Accept transaction, contract creation, notification service, and triggers for bid submitted, accepted and rejected.
- Navbar bell with unread count via polling; `/notifications` page.
- Contractor badge; Approved/Contracts and Archived tabs.
- Verify:
  - Accept → the winner sees the "Contractor" badge and the contract, losers see the bid in Archived/rejected, and the producer's order moves to Contracts.
  - A second accept gets 409 and the toast shows it.
  - The winner can still bid on another open order.
  - Tests: concurrent accept and a bid racing an accept (only one wins; no `pending` bid left on an assigned order).
- **Done (2026-12-10).** Deviations from this plan:
  - `acceptBid` lives in `services/contracts.ts`, and the contract's `ai_recommendation_id` stays NULL until Slice 4.
  - Cancelled and expired orders notify people too.
  - The winner's Contractor badge appears through the 15 s notification poll, which also re-reads `/api/auth/me`.
  - Contract notifications and contract cards link to existing tabs and the order page until Slice 5 adds `/contracts/:id`.

**Day 3 PM, Slice 4: AI-assisted ranking**
- `score.ts` (pure, unit-tested), `gemini.ts` (timeout + JSON schema), the endpoint, and a producer "AI Assist" panel: ranked list, score breakdown, rationale, source badge ("Gemini" / "Offline scoring").
- ~~Delete `src/services/ai.ts` and `VITE_GEMINI_API_KEY`.~~ Done early in Slice 1.
- Verify: with no key the ranking still renders (deterministic); with a key the Gemini rationale shows; a bidder with "Not Done" history ranks below a cheaper-but-unproven one only when the weights say so (checked by unit test).
- **Done (2026-12-10).** Deviations from this plan:
  - Experience counts Done and Half Done jobs, not every verified job. Otherwise ten no-shows would earn full experience points.
  - The default model is `gemini-3.5-flash-lite`, because Google listed `gemini-2.5-flash` for shutdown on 2026-12-01.
  - The score alone decides the order. Gemini can recommend a different bid, and the panel then says so.
  - Bid notes and order text are never sent to Gemini (privacy and prompt injection).
  - The ranking is not reloaded with the page: the Producer runs it again.
  - Live Gemini was not tested, as no API key was available. The fallback was tested against the real SDK with an invalid key.

**Day 4, Slice 5: Contract workspace (Option A)**
- Contractor proof submission (photos + note), guarded photo streaming, comments, and Producer 3-button verify with a required rating/review in one modal.
- Order goes to `closed`; the contract is archived; reputation feeds back into the AI.
- Notifications for submit, comment and verify.
- Verify:
  - Full flow across two browsers.
  - The contractor sees no verify buttons, and the API rejects contractor POST `/verify` with 403.
  - A third user gets 403 on the photo URL.
  - The next AI ranking reflects the new review.
  - Tests cover transitions and forbidden transitions.
- **Done (2026-12-10).** Deviations from this plan:
  - `confirm: true` became the optional `expectedStatus`. Without it, a no-show verdict being written while proof arrives would be final before the Producer had seen the proof.
  - A no-show before the harvest window ends gets a warning in the form, but is allowed.
  - Reviews are limited to 1,000 characters.
  - Proof photos are sent `no-cache`, unlike order photos, so a shared browser cannot show them to the next user.
  - The browser shrinks large photos before upload. This drops their embedded time and location.
  - `GET /api/users/:id/reputation` has no screen yet.
  - The liability summary on the contract page, planned for Slice 6, landed here.

**Day 5, Slice 6: Legal polish, hardening, deploy, demo**
- `/terms/:policy` pages; ~~a liability summary on the contract page~~ (done in Slice 5); T&C re-acceptance at post, bid and accept is confirmed to be recorded.
- Login rate limit, upload validation, a React error boundary, and empty/loading states.
- `docs/DEPLOY.md`, `start.bat`, backup, and a reboot test on the laptop.
- Update `CLAUDE.md` and `README`; rehearse the demo script end to end over LAN.

**Cut list if behind (in order):** order cancel → bidder market-insight AI → read-all notifications → comment notifications (keep comments).

### Risks (all confirmed by user)
1. The T&C text is a drafted academic template; the professor will review the wording.
2. SQLite driver must install with zero native builds (rule in §2).
3. Plain HTTP on LAN is accepted.
4. Clean slate: no Firebase data migration.
5. Payments are out of scope; only the agreed ₹ amount is recorded.
6. Gemini is optional, with a deterministic offline fallback and a source badge.

## Kick-off steps (done at approval)
1. Save this plan as `docs/ARCHITECTURE_AND_PLAN.md`. Update `CLAUDE.md` with the target architecture, the approved rules and the new commands.
2. Implement **Slice 0 only**:
   - SQLite driver check, `server/` skeleton, `config.ts`, `db/connection.ts` with `runInImmediateTransaction`, migration runner with `001_init.sql` (full schema), `/api/health` (reports DB ok).
   - Static `dist/` + SPA fallback; Vite proxy for `/api` and `/media`.
   - Scripts: `dev` (concurrently), `dev:server`, `start`, `test` (stub); `.env.example` updated; `data/` gitignored; tsconfig covers `server/` and `shared/`.
   - Firebase stays in place until Slice 1.
3. Run `npm run lint` and `npm run build`, smoke-test `/api/health`, then **stop** for the user to verify and commit.

## Verification (end-to-end demo script)
On a fresh clone:
1. `npm ci`, then `npm run seed`, then `npm run build`, then `npm start`.
2. From a phone or a second laptop on Wi-Fi, run the flow: Producer posts an order with a photo; two Bidders bid; the Producer runs AI Assist, then accepts; the winner shows as Contractor and the loser's bid is in Archived; the Contractor uploads proof and submits; the Producer gets a notification and chats in the comments; the Producer clicks **Half Done** with 3★ and a review; everything moves to Archived; a new order's AI ranking reflects the review.
3. Reboot the laptop, run `npm start`, and confirm all the data and photos persist.
4. `npm test` covers RBAC, the state machine, accept races, expiry and scoring.
