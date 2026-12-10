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

**Slice status:** ✅ Slice 0 (server skeleton + DB + health + Vite proxy) · ✅ Slice 1 (auth, sessions, T&C, seed, remove Firebase) · ⏳ Slice 2 (orders, images, bids, expiry) · Slice 3 (accept, contracts, notifications) · Slice 4 (AI ranking) · Slice 5 (contract workspace) · Slice 6 (legal polish, hardening, deploy).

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

The demo accounts are `rajesh` and `sunita` (producers) and `karan`, `harpreet` and `vikram` (bidders), each `@agribids.demo` with password `demo1234`. Tests are one file per area: use `initDb(':memory:')` + `createApp()` with `listen(0)`, and look at `server/tests/auth.test.ts` for the cookie-jar `Client` helper and the `extraApiRoutes` probe pattern.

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
- **Legal:** `shared/legal.ts` holds the versioned Producer / Bidder T&C text (`v1`). Changing the wording means bumping the version. Each action that needs consent takes the client's `termsVersion`, checks it with `assertCurrentTermsVersion(role, v)`, and inserts `recordAcceptance(...)` in the same transaction (`server/services/legal.ts`). The policy key is always derived from the role.
- **Frontend:**
  - `src/services/api.ts` is a thin `fetch` client. It throws `ApiError`, has no fallbacks, and always sends the CSRF header. Use `errorMessage(err)` for toasts.
  - `src/context/AuthContext.tsx` bootstraps from `GET /api/auth/me`. Its `homePathFor(user)` returns `/producer` or `/marketplace`.
  - `ProducerHome` and `BidderHome` are placeholder shells until Slice 2. The old `CustomerDashboard` and `BidderMarketplace` JSX can be recovered from commit `eb66c2d` for reuse.
- **Still to come (see plan):** multer uploads to `DATA_DIR/uploads` (the seed already writes SVG placeholders to `uploads/orders` and `uploads/proofs`), server-side Gemini with a deterministic fallback, polling-based notifications, and a login rate limit + sliding sessions (Slice 6).

## Notes

- Firebase, the localStorage demo store, the client-side role toggle and the browser-side Gemini call (`src/services/ai.ts`, `VITE_GEMINI_API_KEY`) were all removed in Slice 1. Don't reintroduce client-side fallbacks.
- Leave the `DISABLE_HMR` handling in `vite.config.ts` alone. The `@` alias points to the repo root, not `src/`.

## Conventions

- UI primitives live in `src/components/ui/` (Button, Input, Modal). Combine class names with `cn()` from `src/utils/cn.ts` (clsx + tailwind-merge).
- Use `react-hot-toast` for user feedback and `lucide-react` for icons.
- Server code imports with explicit `.ts` extensions (ESM + tsx).
- Money is stored as INTEGER rupees, times as INTEGER epoch ms, and IDs as TEXT UUIDs.
- State transitions are guarded `UPDATE ... WHERE status = ?` statements inside `runInImmediateTransaction`. If `changes !== 1`, the route returns a 409 `ApiError`, which must reach the UI toast.
