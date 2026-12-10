# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Goals & Engineering Rules (Highest Priority)

- **Role:** Act as a Senior Full-Stack Software Engineer. Prioritize correctness, clean separation of concerns, and server-side security over flashy UI extras.
- **5-Day MVP Deadline:** Optimize for a reliable, demo-ready MVP. Push back if a requested change adds unnecessary complexity or risks the 5-day deadline.
- **Deployment Target (Unused Personal Laptops):** The final app must run self-hosted on my professor's unused personal laptops (moderate hardware, local LAN/Wi-Fi, occasional reboots). Avoid mandatory cloud dependencies (like Firebase) in the target architecture unless explicitly approved.
- **Plan Before Coding:** Before editing more than 2 files, explain your plan, affected files, and trade-offs. Wait for my approval.
- **Server as Source of Truth:** Never rely solely on client-side role toggles, `localStorage`, or unvalidated frontend state for final features.
- **Keep This File Updated:** Whenever we change the stack, database, or commands during our migration, update the sections below so they stay accurate.
- **Zero native builds:** Nothing may need `node-gyp`/C++ compilation on install (laptop portability). Prefer built-in Node modules and pure-JS packages.

## The Plan

`docs/ARCHITECTURE_AND_PLAN.md` is the approved source of truth (approved 2026-12-09). It holds the audit, architecture, data model and state machines, API contract, and the 6-slice build plan. Work slice by slice. Each slice ends with `npm run lint`, `npm run build`, `npm test` and manual checks, then stops for user verification and commit.

**Slice status:** ✅ Slice 0 (server skeleton + DB + health + Vite proxy) · ✅ Slice 1 (auth, sessions, T&C, seed, remove Firebase) · ✅ Slice 2 (orders, images, sealed bids, expiry) · ✅ Slice 3 (accept, contracts, notifications) · ✅ Slice 4 (AI ranking) · ✅ Slice 5 (contract workspace) · ⏳ Slice 6 (legal polish, hardening, deploy).

## Commands

```bash
npm install          # Node >= 22.13 (dev machine: Node 24). npm 11 skips install scripts; that is fine.
npm run dev          # API (tsx watch, :8080) + Vite (:3000, proxies /api and /media to :8080)
npm run build        # Vite production build into dist/
npm start            # Production: Express on HOST:PORT (default 0.0.0.0:8080) serves /api + dist/ (SPA fallback)
npm test             # node:test via `tsx --test "server/**/*.test.ts"`
npm run lint         # tsc --noEmit over src/, server/, shared/, vite.config.ts (no ESLint)
npm run backup       # VACUUM INTO data/backups/agribids-<ts>.db (safe while running)
npm run seed         # Wipe + load demo data (server/scripts/seed.ts → server/db/seed.ts). Refuses if non-demo users exist; `-- --force` overrides
npm run reset-password -- <email> [newPassword]   # No email on a LAN; random password printed if omitted; revokes the user's sessions
```

The demo accounts are `rajesh` and `sunita` (producers) and `karan`, `harpreet` and `vikram` (bidders), each `@agribids.demo` with password `demo1234`. Tests are one file per area: use `initDb(':memory:')` + `createApp()` with `listen(0)`, and look at `server/tests/helpers.ts`: `startTestApp()` (in-memory DB + temp uploads folder; offline scoring unless passed a fake `gemini`, so tests never use a real key), the cookie-jar `Client`, `registerUser`, `postOrder`, `postBid`, `acceptBid`, `startJob` (all three at once: an active contract), `submitProof`, `verify` and `makeOverdue`.

The config comes from `.env.local` / `.env` (see `.env.example`): `HOST`, `PORT`, `DATA_DIR` (default `./data`, gitignored, holds `agribids.db`, `uploads/`, `backups/`), `SESSION_TTL_DAYS`, `COOKIE_SECURE`, `DEMO_MODE`, `GEMINI_API_KEY`, `GEMINI_MODEL`. It is validated with zod in `server/config.ts`.

## Target Architecture (being built)

- **Server:** Express 4 run directly by `tsx` (no server compile step). `server/app.ts` (`createApp()`, used by tests) and `server/index.ts` (boot: open DB, migrate, listen, graceful shutdown). All API routes live under `/api`.
  - Failures are thrown as `ApiError(status, code, message)` (`server/middleware/errors.ts`). The client receives `{ error: { code, message } }`.
  - Unknown `/api/*` routes return a JSON 404. They are never sent the SPA fallback.
- **Database:** SQLite through **built-in `node:sqlite` (`DatabaseSync`)**. It was chosen in Slice 0 because it needs no native build, and WAL, CHECK, IMMEDIATE transactions and `VACUUM INTO` were all verified on Node 24. `better-sqlite3` is intentionally not used.
  - `server/db/connection.ts`: `initDb` / `getDb` / `closeDb` / `openDatabase`. Use `runInImmediateTransaction(db, fn)` for every multi-step write. It is `BEGIN IMMEDIATE`, rolls back on throw, and rejects nesting.
  - Migrations are `server/db/migrations/NNN_*.sql`, applied at boot and tracked with `PRAGMA user_version`. Never edit an applied migration; add a new file.
  - `001_init.sql` already holds the full MVP schema. The schema itself enforces one bid per bidder per order and one accepted bid per order.
- **Shared types:** `shared/types.ts`, imported by the server via a relative path and by the client as `@/shared/types`. Its status unions must match the SQL CHECK constraints.
- **Roles:** Each account has a fixed role, `producer` (farmer, formerly "Customer") or `bidder`. *Contractor* is derived per contract (`contracts.contractor_id`) and is never stored as a role. Every permission check happens on the server.
- **Auth (Slice 1):** `bcryptjs` (cost 10) with an opaque 32-byte token in the httpOnly, `SameSite=Lax` cookie `agribids_session`. Only the token's SHA-256 is stored in `sessions`, and expiry is fixed at `SESSION_TTL_DAYS`.
  - Middleware chain on `/api` (`server/app.ts`): `requireCsrfHeader` (every POST/PUT/PATCH/DELETE needs `X-Requested-With: agribids`, else 403), then `loadSession` (sets `req.user`).
  - Gate routes with `requireAuth` / `requireRole('producer' | 'bidder')` from `server/middleware/auth.ts`. Resource ownership checks go in services.
  - Express 4 doesn't catch async rejections, so wrap async handlers in `asyncHandler()` (`middleware/errors.ts`).
  - Routes: `/api/auth/{register,login,logout,me,demo-accounts}` and `/api/legal/:policyKey`. `demo-accounts` returns 404 unless `DEMO_MODE`.
- **Work orders & sealed bids (Slice 2):** `server/services/{workOrders,bids,reputation,expiry}.ts`; routes `/api/work-orders` (`?tab=open`, `/mine?tab=`, `/:id`, `/:id/cancel`, `/:id/bids`) and `/api/bids/mine?tab=`.
  - **Bids are sealed.** Owner and bidder get different DTOs (`WorkOrderForOwner` / `WorkOrderForBidder`), built field by field with no row spreading. A bidder never sees another bidder's data, nor how many bids there are. `bids.test.ts` probes every endpoint for leaks: add new bidder-visible endpoints to it.
  - **Lazy expiry:** `expireOverdueOrders(db, now)` opens its own transaction, so call it *before* `runInImmediateTransaction`, never inside. Otherwise a 409 thrown later would roll the expiry back. Every order/bid read and write calls it; a 30 s throttled middleware covers the rest.
  - Conflicts are 409 `DUPLICATE_BID`, `BIDDING_CLOSED` (deadline passed), `ORDER_NOT_OPEN` (assigned, closed, cancelled) or `BID_NOT_ACCEPTABLE`.
- **Accept & contracts (Slice 3):** `POST /api/work-orders/:id/accept` `{ bidId, termsVersion }` runs `acceptBid` in `server/services/contracts.ts`. One transaction decides every bid, assigns the order, creates the contract (linking the order's latest `ai_recommendation_id`, or NULL), records the Terms and notifies the bidders. `GET /api/contracts?tab=active|archived` and everything under `/api/contracts/:id` are for the two parties only.
- **Contract workspace (Slice 5):** `server/services/{submissions,verification,comments}.ts`, routes in `server/routes/contracts.ts`. Use `findContractOrThrow` (404) and `assertContractParty` (403) from `services/contracts.ts`.
  - `POST /:id/submission` (its Contractor, `active` only, once): multipart `photos` (1–5) + `note`. `assertCanSubmitProof` runs before multer and again inside the transaction, because the contract can change during the upload.
  - `POST /:id/verify` (its Producer, once, final): `{ outcome, rating, review, expectedStatus? }`. **The only route that takes an outcome; never give Contractors one.** From `active`, only `not_done` (no-show). `expectedStatus` is the status the Producer was looking at: if proof arrived meanwhile, the answer is 409 `CONTRACT_CHANGED`.
  - `GET|POST /:id/comments`: both parties in **every** status, including after `verified`.
  - `GET /:id/photos/:photoId`: sent with `Cache-Control: private, no-cache`, so a shared browser never shows a cached proof to the next user.
  - Never put `ai_recommendation_id` in a contract response: that ranking holds the losing bids.
  - `GET /api/users/:id/reputation` (any Producer, or oneself) has no screen yet. Reputation is always read live from verified contracts, so a verdict reaches the next AI ranking by itself.
- **AI ranking (Slice 4):** `POST /api/work-orders/:id/ai-ranking` (order owner, order open, ≥ 1 pending bid) runs `rankBidsForOrder` in `server/services/ranking/`. Advice only: it never accepts a bid.
  - `score.ts` is pure and always runs; it alone decides scores and order. Weights are `RANKING_WEIGHTS` in `shared/constants.ts`. Not Done jobs earn no experience points.
  - `gemini.ts` runs only if `GEMINI_API_KEY` is set (8 s limit). It may recommend a different bid and explain, but not change scores. Any failure returns `null` and the result is `source: 'deterministic'`. The fallback must never fail the request.
  - **Only numbers go to Gemini**, under labels (`Bidder A`). Never add names, contact details, or free text such as bid notes (private, and a prompt-injection route). `ranking.test.ts` checks this.
  - The Gemini call is made outside any transaction; the order is re-checked as open when the result is saved to `ai_recommendations`.
  - `@google/genai` is imported dynamically, on the server only. Don't send `temperature` or a thinking budget: newer Gemini models deprecate them. Model names get retired, so check Google's deprecations page if Gemini stops answering.
- **Notifications (Slice 3):** `server/services/notifications.ts`, routes `/api/notifications` (`/unread-count`, `/:id/read`, `/read-all`), always scoped to `req.user.id`.
  - Call `notify(db, ...)` inside the event's own transaction. Link targets come from `links`. `links.contract(id)` is for the contract's two parties only; losing bidders get a tab.
  - Bids are sealed here too: a losing bidder's text must never name the winner or an amount.
- **Uploads:** `server/middleware/upload.ts`. Multer keeps files in memory (`imageUpload`: 1 image; `imagesUpload`: several; 5 MB each). `saveImage()` / `saveImages()` (all or none) check the magic bytes (JPEG/PNG/WebP; never trust the client's MIME type or file name) and write `DATA_DIR/uploads/<folder>/<uuid>.<ext>` only after the rest of the request is valid; call `removeImage()` / `removeImages()` if the DB write then fails. Put permission checks before the upload middleware.
  - Send stored files with `sendUpload()` (`server/utils/sendUpload.ts`): it sets `nosniff` and the CSP that stops seeded SVGs running scripts.
  - The browser shrinks photos over 4 MB or 2048 px first (`prepareImage` in `src/utils/prepareImage.ts`). Use it in every photo picker.
  - `GET /media/orders/:file` (signed-in users) serves order photos and the seeded SVGs. An order without a photo has `image_path = NULL`, and the UI draws a crop tile.
- **Legal:** `shared/legal.ts` holds the versioned Producer / Bidder T&C text (`v1`). Changing the wording means bumping the version. Each action that needs consent takes the client's `termsVersion`, checks it with `assertCurrentTermsVersion(role, v)`, and inserts `recordAcceptance(...)` in the same transaction (`server/services/legal.ts`). The policy key is always derived from the role.
- **Frontend:**
  - `src/services/api.ts` is a thin `fetch` client. It throws `ApiError`, has no fallbacks, and always sends the CSRF header. Use `errorMessage(err)` for toasts.
  - `src/context/AuthContext.tsx` bootstraps from `GET /api/auth/me`. Its `homePathFor(user)` returns `/producer` or `/marketplace`.
  - `src/context/NotificationsContext.tsx` polls every 15 s: the unread count, plus `AuthContext.refresh()`, which is how a winner's Contractor badge appears. Call `refreshUnread()` after marking anything read. `AuthContext` ignores a refresh that started before a login or logout.
  - `usePolling(load)` (`src/hooks/usePolling.ts`) loads now, every 20 s and on focus. `load` must be wrapped in `useCallback`.
  - Pages: `ProducerDashboard`, `CreateWorkOrder`, `ProducerOrderDetail`, `Marketplace`, `MyBids`, `ContractWorkspace` (`/contracts/:id`, both roles; its pieces are in `src/components/contracts/`), `Notifications`. Tabs live in the URL (`useTab`). Order pieces are in `src/components/orders/`, including `AiAssistPanel` (its ranking is component state, so a reload clears it). `TermsConsent` yields the accepted `termsVersion`; remount it (change its `key`) after `TERMS_VERSION_MISMATCH`.
  - The app runs on plain HTTP on the LAN, where browsers disable secure-context APIs: don't use `crypto.randomUUID`, `navigator.clipboard` or the like in client code.
- **Still to come (see plan):** a login rate limit + sliding sessions (Slice 6).

## Notes

- Firebase, the localStorage demo store, the client-side role toggle and the browser-side Gemini call (`src/services/ai.ts`, `VITE_GEMINI_API_KEY`) were all removed in Slice 1. Don't reintroduce client-side fallbacks.
- Leave the `DISABLE_HMR` handling in `vite.config.ts` alone. The `@` alias points to the repo root, not `src/`.

## Conventions

- UI primitives live in `src/components/ui/` (Button, Input, Modal). Combine class names with `cn()` from `src/utils/cn.ts` (clsx + tailwind-merge).
- Use `react-hot-toast` for user feedback and `lucide-react` for icons.
- Limits and option lists used by both sides (crops, states, image and bid limits, outcome labels) are in `shared/constants.ts`.
- Zod text helpers (`requiredText`, `optionalText`) are in `server/utils/validation.ts`.
- Server code imports with explicit `.ts` extensions (ESM + tsx).
- Money is stored as INTEGER rupees, times as INTEGER epoch ms, and IDs as TEXT UUIDs.
- State transitions are guarded `UPDATE ... WHERE status = ?` statements inside `runInImmediateTransaction`. If `changes !== 1`, the route returns a 409 `ApiError`, which must reach the UI toast.
