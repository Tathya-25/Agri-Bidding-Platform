# AgriBids

A self-hosted harvesting bidding platform. Farmland **Producers** post harvesting work orders, and **Bidders** (harvesting service providers) place sealed ₹ bids. When a Producer accepts a bid, that Bidder becomes the **Contractor** on that job, does the work, and submits proof. The Producer then verifies it as Done, Half Done or Not Done and leaves a review.

It runs entirely on one laptop on a local network: Node + Express + SQLite. There are no cloud services. The optional Gemini AI ranking falls back to offline scoring when unavailable.

> **Status:** under active development in slices. See [`docs/ARCHITECTURE_AND_PLAN.md`](docs/ARCHITECTURE_AND_PLAN.md).
> **Done:**
> - Server, database and health check.
> - Accounts with cookie sessions.
> - Server-side role checks.
> - Versioned Terms & Conditions accepted at sign-up.
> - Demo seed data.
>
> **Next:** work orders and bidding.

## Requirements
- Node.js **22.13+** (developed on Node 24). Nothing needs a native/C++ build.

## Setup
```bash
npm install
cp .env.example .env.local   # optional; defaults work out of the box
npm run seed                 # demo data: 2 producers, 3 bidders, orders, bids, contracts
npm run dev                  # http://localhost:3000 (API on :8080)
```

The demo accounts all use the password `demo1234`:

| Role | Email |
|---|---|
| Producer | `rajesh@agribids.demo` |
| Producer | `sunita@agribids.demo` |
| Bidder | `karan@agribids.demo` |
| Bidder | `harpreet@agribids.demo` |
| Bidder | `vikram@agribids.demo` |

With `DEMO_MODE=true`, the sign-in page shows one-click buttons for these accounts.

## Running on the LAN (production)
```bash
npm run build
npm start                    # serves the app + API on http://<laptop-ip>:8080
```
Data (the SQLite DB and uploaded photos) lives in `DATA_DIR` (default `./data`).

## Admin commands
```bash
npm run backup                                  # snapshot the DB into data/backups/
npm run reset-password -- user@example.in       # prints a new random password, signs the user out
npm run reset-password -- user@example.in NewPass123
npm run seed -- --force                         # WIPES everything and reloads demo data
```
`npm run seed` refuses to run if real (non-demo) accounts exist, unless you pass `--force`.

## Development
```bash
npm run lint    # tsc --noEmit (client, server, shared)
npm test        # node:test suites in server/tests
npm run build   # Vite production build
```

## Security model (summary)
- Passwords are hashed with bcrypt. Sessions are random tokens in an httpOnly, `SameSite=Lax` cookie, and only a SHA-256 hash of each token is stored, so sessions can be revoked.
- Every state-changing request must send `X-Requested-With: agribids`, which protects against CSRF.
- Roles are fixed at sign-up, and every permission is checked on the server.
- Each Terms acceptance is recorded with its policy version, time, IP address and browser.
