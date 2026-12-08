# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Goals & Engineering Rules (Highest Priority)

- **Role:** Act as a Senior Full-Stack Software Engineer. Prioritize correctness, clean separation of concerns, and server-side security over flashy UI extras.
- **5-Day MVP Deadline:** Optimize for a reliable, demo-ready MVP. Push back if a requested change adds unnecessary complexity or risks the 5-day deadline.
- **Deployment Target (Unused Personal Laptops):** The final app must run self-hosted on my professor's unused personal laptops (moderate hardware, local LAN/Wi-Fi, occasional reboots). Avoid mandatory cloud dependencies (like Firebase) in the target architecture unless explicitly approved.
- **Plan Before Coding:** Before editing more than 2 files, explain your plan, affected files, and trade-offs. Wait for my approval.
- **Server as Source of Truth:** Never rely solely on client-side role toggles, `localStorage`, or unvalidated frontend state for final features.
- **Keep This File Updated:** Whenever we change the stack, database, or commands during our migration, update the sections below so they stay accurate.

## Commands

```bash
npm install
npm run dev      # Vite dev server on http://localhost:3000 (binds 0.0.0.0)
npm run lint     # tsc --noEmit — the only static check; there is no ESLint
npm run build    # production build into dist/
```

There is currently no test framework or test suite. Verify changes with `npm run lint` and by running the app (and add targeted backend tests once the local server is built).

## Current Prototype Architecture (Google AI Studio Baseline)

> Note: This describes the starting prototype before our 5-day refactor. Do not blindly preserve Firebase or localStorage fallbacks once we approve the new self-hosted architecture.

A client-only React 19 + Vite + Tailwind v4 SPA currently backed by Firebase (Auth + Firestore). It has no active server of its own yet: `express`/`tsx` are in `package.json` but unused, and Gemini is called from the browser (`src/services/ai.ts`). Leave the `DISABLE_HMR` handling in `vite.config.ts` alone. The `@` alias points to the repo root, not `src/`.

**Setup notes (current baseline):**
- The build and type-check currently need `firebase-applet-config.json` at the repo root (gitignored) because `src/config/firebase.ts` imports it directly. Create it from `firebase-applet-config.example.json` if missing.
- `VITE_GEMINI_API_KEY` in `.env.local` turns on the optional AI insight. Other variables in `.env.example` are not read by the code.

**Domain.** Customers (farmers) post `work_orders`. Bidders place sealed `bids` in ₹. A customer accepts one bid via `acceptBidTransaction`. Currently it is a Firestore `runTransaction` that sets the winning bid to `accepted`, the others to `rejected`, and the order to `assigned`. It only succeeds while the order is `open` and the bid `pending`, and it throws `AcceptBidError`, which must reach the UI and not be swallowed by fallbacks. Types are in `src/types/index.ts`.

**Current data access (`src/services/api.ts`).** Pages never touch Firestore directly. Each function currently has two backends:
- **Firestore:** `addDoc`, `onSnapshot` listeners, transactions.
- **localStorage "demo store":** keys `agribids_demo_work_orders` / `agribids_demo_bids`, seeded with `mock-*` sample orders and bids. Changes go out via a `agribids_store_change` window event, which only updates the current tab.

Currently, a call routes to `localStorage` when there is no `auth.currentUser`, or when IDs start with `demo-` or `mock-`. Most Firestore failures (including missing composite indexes on listeners) **silently fall back to localStorage**, so a broken query can look like it works.

**Current auth and roles (`src/context/AuthContext.tsx`).** Exposes `user`, `profile` (from `users/{uid}`), and `effectiveRole = devModeRole || profile.role`. `signInDemo` creates a mock user (`demo-customer-001` / `demo-bidder-001`) without Firebase. The navbar "Demo / Dev Mode" toggle changes `devModeRole`, which changes only the client-side view, not backend permissions. `ProtectedRoute` in `src/App.tsx` sends users with no profile to `/role-selection` and routes to `/customer-dashboard` or `/marketplace` based on `effectiveRole`.

**Current security rules (`firestore.rules`).** Bids are sealed: a bid is readable only by its bidder and by the owner of the work order. Rules check who writes but do not validate field values or status transitions.

## Conventions

- UI primitives live in `src/components/ui/` (Button, Input, Modal). Combine class names with `cn()` from `src/utils/cn.ts` (clsx + tailwind-merge).
- Use `react-hot-toast` for user feedback and `lucide-react` for icons.