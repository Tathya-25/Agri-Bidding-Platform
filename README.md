# AgriBids

## What it is
AgriBids is a two-sided marketplace for agricultural work in India. Farmers (**Customers**) post work orders that give a location, an area, a crop and a crop stage. Contractors (**Bidders**) see open orders update live and bid in ₹. The customer accepts one bid, which assigns the order and rejects the others.

## Roles and flows
- **Customer:** signs up as a Customer, either on the sign-up form or on the role-selection page after Google sign-in. They post a work order from the dashboard, expand **View Bids** to watch bids arrive live, and accept one. The accept is a Firestore transaction: the chosen bid becomes `accepted`, every other bid becomes `rejected`, and the order becomes `assigned`.
- **Bidder:** sees all open work orders in the marketplace, updated live, and can search them by location or crop. Opening an order lets them request an optional **AI insight** (see below) and submit a ₹ bid.

## Tech stack
- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router 7, react-hot-toast, lucide-react, date-fns.
- **Backend (BaaS):** Firebase 12.
  - Authentication: email/password and Google.
  - Cloud Firestore: live `onSnapshot` listeners, `runTransaction` for accepting a bid, and security rules in [`firestore.rules`](firestore.rules).
- **AI (optional):** Gemini through `@google/genai`, called directly from the browser.

## Setup
Prerequisites: Node.js and npm, plus a Firebase project with Firestore enabled.

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create the Firebase config. **This step is required**: `src/config/firebase.ts` imports this file at build time, and the build fails without it.
   ```bash
   cp firebase-applet-config.example.json firebase-applet-config.json
   ```
   Fill in `projectId`, `appId`, `apiKey`, `authDomain`, `storageBucket` and `firestoreDatabaseId` (`"(default)"` unless you use a named database) from your Firebase web app settings. The file is gitignored.
3. In the Firebase console:
   - enable the **Email/Password** and **Google** sign-in providers;
   - publish the rules from [`firestore.rules`](firestore.rules).

   The live listeners combine an equality filter with `orderBy` on another field, so Firestore needs composite indexes for them. The first run logs a Firestore error with a link to create each index. Until the indexes exist, those listeners silently fall back to localStorage.
4. *(Optional)* Turn on the AI insight. It is **off by default**.
   ```bash
   cp .env.example .env.local
   ```
   Set `VITE_GEMINI_API_KEY` in `.env.local`. The code doesn't read the other variables in `.env.example` (`APP_URL`, `VITE_FIREBASE_*`). Firebase config comes only from `firebase-applet-config.json`.
5. Run it:
   ```bash
   npm run dev      # http://localhost:3000
   npm run lint     # tsc --noEmit
   npm run build    # production build into dist/
   ```

## Security model
Summary of [`firestore.rules`](firestore.rules). "Role" means the `role` field in the caller's own `users/{uid}` document.

| Collection | Read | Create | Update | Delete |
|---|---|---|---|---|
| `users/{uid}` | Owner only | Owner only | Owner only (any field, including `role`) | Owner only |
| `work_orders` | Anyone, even signed out, if `status == 'open'`. Otherwise the order's owner, or any user whose role is Bidder | Signed in, role Customer **or no profile yet**, and `customerId == auth.uid` | Order owner only (any field) | Never |
| `bids` | The bidder who placed it, or the owner of its work order | Signed in, role Bidder **or no profile yet**, and `bidderId == auth.uid` | Owner of the bid's work order (any field) | Never |

**Bids are sealed.** A bidder can read only their own bids, so competitors can't see each other's amounts. Only the customer who owns the order sees all bids on it.

The rules check *who* is writing but not *what* they write. There's no validation of amounts, status values or state transitions (see Known limitations).

## Demo mode
The sign-in page has **Demo as Customer** and **Demo as Bidder** buttons. These start a local mock user (`demo-customer-001` / `demo-bidder-001`) without signing in to Firebase.
- In demo mode, every read and write goes to `localStorage` under `agribids_demo_work_orders` and `agribids_demo_bids`. The store starts with three sample orders and two sample bids.
- Updates are pushed to the current tab through a window event. They are **not** synced across tabs.
- A call is routed to localStorage when there is no Firebase user, or when the IDs involved are demo or sample IDs (prefixed `demo-` or `mock-`).
- A signed-in user also sees the sample orders when Firestore has no open orders.
- The **Demo / Dev Mode** button in the navbar switches the UI between the Customer and Bidder views, for testing. It only changes the client-side view. Firestore rules still use the stored role.

## AI insight
In the bid dialog, **Generate Market Insights** makes an on-demand Gemini call (`gemini-3.1-pro-preview`) from the browser. It sends the order's location, crop, area and stage, and shows a short pricing and risk note for bidders.

It's optional and off by default. When `VITE_GEMINI_API_KEY` is unset, the app loads normally, no request is made, and the dialog shows "AI insights are unavailable because the API key is missing."

**Prototype only.** Vite inlines `VITE_*` variables into the JavaScript bundle, so anyone who loads the app can read the key. A production version would call Gemini from a server.

## How it was built
Scaffolded and implemented with Google AI Studio and AI coding agents from my design; reviewed, tested and debugged by me.

## My role
- <!-- TODO(Tathya): fill in -->
- <!-- TODO(Tathya): fill in -->
- <!-- TODO(Tathya): fill in -->

## Known limitations
- **Only `open → assigned` is implemented.** `completed` and `cancelled` exist as types only, with no UI or logic.
- **The role is self-selected and user-writable.** Users pick their role, and the rules let them rewrite their own `users` doc, including `role`. A user with no profile yet passes the role check for creating both orders and bids.
- **Bid amounts aren't validated in the rules.** Only the form's `min="1"` checks them. More broadly, the rules don't validate field values or state transitions. For example:
  - an order owner can set any field on their order or its bids;
  - a bid can be created on an order that isn't open, or with any `status`.
- **A live write failure silently falls back to localStorage.** If creating an order, placing a bid or accepting a bid fails against Firestore, the change is applied to localStorage and a success toast is shown, even though nothing reached Firestore. Listener errors fall back the same way. The one exception: when an accept is rejected because the order is no longer open, or the bid can no longer be accepted, the UI shows an error.
- **A bid placed during an accept can stay `pending`.** Client transactions can't run queries, so the list of bids to reject is read before the transaction. A bid created after that read isn't rejected. The full fix is a server-side Cloud Function and/or a rules check that rejects bids on orders that aren't open.
- **The Gemini key is client-side** (see AI insight).
- **No tests.**
- **A single ~1.5 MB JS bundle:** 1,514 kB minified (≈370 kB gzip), with no code splitting.

## Changelog
**29 Nov 2026: fixes from code review**
- Type-check (`npm run lint`) now passes: added `vite/client` types and `@types/react` / `@types/react-dom`, and renamed the env var to `VITE_GEMINI_API_KEY`.
- Accepting a bid now re-checks inside the transaction (and in demo mode) that the order is still open and the bid is still pending, and shows an error toast when it isn't.
