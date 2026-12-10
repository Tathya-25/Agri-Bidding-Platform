// Demo dataset that fills every view of the app (run via `npm run seed`, CLI in
// server/scripts/seed.ts). Idempotent: it wipes all rows and the seeded upload
// folders, then reinserts the same accounts and scenario with times relative to now.
//
// Rows are inserted directly (not via services) so the seed can describe states
// that later slices' services produce: active / submitted / verified contracts,
// expired orders, reviews.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type Db, runInImmediateTransaction } from './connection.ts';
import { DEMO_EMAIL_DOMAIN, isDemoEmail } from './demo.ts';
import { links } from '../services/notifications.ts';
import { cropPlaceholderSvg, proofPlaceholderSvg } from './seedAssets.ts';
import { CURRENT_TERMS_VERSIONS, policyKeyForRole } from '../../shared/legal.ts';
import type {
  BidStatus,
  ContractStatus,
  LegalContext,
  NotificationType,
  UserRole,
  VerificationOutcome,
  WorkOrderStatus,
} from '../../shared/types.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Child tables first, so foreign keys are never violated mid-wipe. */
const TABLES_IN_DELETE_ORDER = [
  'notifications',
  'reviews',
  'comments',
  'submission_photos',
  'completion_submissions',
  'contracts',
  'ai_recommendations',
  'bids',
  'work_orders',
  'legal_acceptances',
  'sessions',
  'users',
];

/** Upload subfolders the seed owns and recreates. */
export const SEED_UPLOAD_DIRS = ['orders', 'proofs'] as const;

export interface SeedOptions {
  /** DATA_DIR/uploads (or a temp dir in tests). */
  uploadsDir: string;
  /** bcrypt hash of the shared demo password (hashed once by the caller). */
  passwordHash: string;
  now?: number;
}

export interface SeedSummary {
  users: number;
  workOrders: Record<WorkOrderStatus, number>;
  bids: number;
  contracts: Record<ContractStatus, number>;
  reviews: number;
  files: number;
}

/** True if the DB holds any account that the seed did not create: wiping would destroy real data. */
export function hasNonDemoUsers(db: Db): boolean {
  const rows = db.prepare('SELECT email FROM users').all() as { email: string }[];
  return rows.some((r) => !isDemoEmail(r.email));
}

export function seedDemoData(db: Db, { uploadsDir, passwordHash, now = Date.now() }: SeedOptions): SeedSummary {
  const files: { rel: string; content: string }[] = [];
  const id = () => crypto.randomUUID();

  runInImmediateTransaction(db, () => {
    for (const table of TABLES_IN_DELETE_ORDER) db.exec(`DELETE FROM ${table}`);

    // ---- helpers ----
    const accept = (userId: string, role: UserRole, context: LegalContext, at: number, subjectId: string | null = null) => {
      const policyKey = policyKeyForRole(role);
      db.prepare(
        `INSERT INTO legal_acceptances (id, user_id, policy_key, policy_version, context, subject_id, accepted_at, ip, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, '127.0.0.1', 'agribids-seed')`,
      ).run(id(), userId, policyKey, CURRENT_TERMS_VERSIONS[policyKey], context, subjectId, at);
    };

    const user = (local: string, role: UserRole, displayName: string, orgName: string, phone: string) => {
      const userId = id();
      const createdAt = now - 120 * DAY;
      db.prepare(
        `INSERT INTO users (id, email, password_hash, role, display_name, org_name, phone, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(userId, `${local}@${DEMO_EMAIL_DOMAIN}`, passwordHash, role, displayName, orgName, phone, createdAt);
      accept(userId, role, 'registration', createdAt);
      return userId;
    };

    interface OrderInput {
      producerId: string;
      crop: string;
      title: string;
      acres: number;
      village: string;
      district: string;
      state: string;
      description: string;
      status: WorkOrderStatus;
      createdAt: number;
      closesAt: number;
      harvestStart: number;
    }
    const order = (o: OrderInput) => {
      const orderId = id();
      const rel = `orders/${id()}.svg`;
      files.push({ rel, content: cropPlaceholderSvg(o.crop, `${o.village}, ${o.district}`) });
      db.prepare(
        `INSERT INTO work_orders (id, producer_id, title, crop_type, area_acres, village, district, state, location_note,
                                  description, image_path, image_is_placeholder, harvest_window_start, harvest_window_end,
                                  bidding_closes_at, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      ).run(
        orderId, o.producerId, o.title, o.crop, o.acres, o.village, o.district, o.state,
        'Access via the village pucca road; ask for the farm at the gurdwara/temple chowk.',
        o.description, rel, o.harvestStart, o.harvestStart + 4 * DAY, o.closesAt, o.status, o.createdAt,
        Math.max(o.createdAt, Math.min(now, o.closesAt)),
      );
      accept(o.producerId, 'producer', 'post_order', o.createdAt, orderId);
      return orderId;
    };

    const bid = (orderId: string, bidderId: string, amount: number, status: BidStatus, at: number, note: string, decidedAt: number | null = null) => {
      const bidId = id();
      db.prepare(
        `INSERT INTO bids (id, work_order_id, bidder_id, amount_inr, note, status, created_at, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(bidId, orderId, bidderId, amount, note, status, at, decidedAt);
      accept(bidderId, 'bidder', 'place_bid', at, bidId);
      return bidId;
    };

    interface ContractInput {
      orderId: string;
      bidId: string;
      producerId: string;
      contractorId: string;
      amount: number;
      createdAt: number;
      status: ContractStatus;
      submittedAt?: number;
      verifiedAt?: number;
      outcome?: VerificationOutcome;
    }
    const contract = (c: ContractInput) => {
      const contractId = id();
      db.prepare(
        `INSERT INTO contracts (id, work_order_id, bid_id, producer_id, contractor_id, agreed_amount_inr, status,
                                verification_outcome, created_at, submitted_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        contractId, c.orderId, c.bidId, c.producerId, c.contractorId, c.amount, c.status,
        c.outcome ?? null, c.createdAt, c.submittedAt ?? null, c.verifiedAt ?? null,
      );
      accept(c.producerId, 'producer', 'accept_bid', c.createdAt, c.bidId);
      return contractId;
    };

    const submission = (contractId: string, contractorId: string, note: string, at: number, caption: string) => {
      const submissionId = id();
      db.prepare(
        `INSERT INTO completion_submissions (id, contract_id, contractor_id, note, submitted_at) VALUES (?, ?, ?, ?, ?)`,
      ).run(submissionId, contractId, contractorId, note, at);
      const rel = `proofs/${id()}.svg`;
      const content = proofPlaceholderSvg(caption);
      files.push({ rel, content });
      db.prepare(
        `INSERT INTO submission_photos (id, submission_id, file_name, mime, size_bytes, created_at)
         VALUES (?, ?, ?, 'image/svg+xml', ?, ?)`,
      ).run(id(), submissionId, rel, Buffer.byteLength(content), at);
    };

    const review = (contractId: string, producerId: string, contractorId: string, rating: number, body: string, at: number) =>
      db.prepare(
        `INSERT INTO reviews (id, contract_id, producer_id, contractor_id, rating, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id(), contractId, producerId, contractorId, rating, body, at);

    const comment = (contractId: string, authorId: string, body: string, at: number) =>
      db.prepare(`INSERT INTO comments (id, contract_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)`).run(
        id(), contractId, authorId, body, at,
      );

    const notify = (userId: string, type: NotificationType, title: string, body: string, link: string, at: number, isRead = false) =>
      db.prepare(
        `INSERT INTO notifications (id, user_id, type, title, body, link, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id(), userId, type, title, body, link, isRead ? 1 : 0, at);

    // ---- users ----
    const rajesh = user('rajesh', 'producer', 'Rajesh Patel', 'Patel Farms, Jagraon', '+91 98140 11223');
    const sunita = user('sunita', 'producer', 'Sunita Devi', 'Devi Agro Farm, Karnal', '+91 94160 44551');
    const karan = user('karan', 'bidder', 'Karan Singh', 'Karan Agro Machinery', '+91 98720 33445');
    const harpreet = user('harpreet', 'bidder', 'Harpreet Kaur', 'Kaur Harvesters', '+91 99150 77889');
    const vikram = user('vikram', 'bidder', 'Vikram Yadav', 'Yadav Combine Services', '+91 94670 22110');

    // ---- open orders with pending bids ----
    const wheat = order({
      producerId: rajesh, crop: 'Wheat', title: 'Wheat harvesting – 25 acres', acres: 25,
      village: 'Jagraon', district: 'Ludhiana', state: 'Punjab', status: 'open',
      description: 'HD-3086 wheat, standing well. Need a combine harvester with straw management system (SMS).',
      createdAt: now - 1 * DAY, closesAt: now + 3 * DAY, harvestStart: now + 5 * DAY,
    });
    bid(wheat, karan, 42000, 'pending', now - 20 * HOUR, 'Claas combine with SMS, 2 operators. Can finish in 2 days.');
    bid(wheat, harpreet, 38500, 'pending', now - 16 * HOUR, 'New Holland TC5.30, available from day 1 of the window.');
    bid(wheat, vikram, 36000, 'pending', now - 6 * HOUR, 'Lowest rate; straw baling extra if needed.');

    const paddy = order({
      producerId: sunita, crop: 'Paddy', title: 'Paddy (PR-126) harvesting – 18 acres', acres: 18,
      village: 'Gharaunda', district: 'Karnal', state: 'Haryana', status: 'open',
      description: 'Basmati-adjacent field, some lodging in the north corner. Track-type combine preferred.',
      createdAt: now - 2 * DAY, closesAt: now + 2 * DAY, harvestStart: now + 4 * DAY,
    });
    bid(paddy, karan, 30000, 'pending', now - 30 * HOUR, 'Track combine available. Includes transport.');
    bid(paddy, vikram, 27500, 'pending', now - 10 * HOUR, 'Wheel combine; can handle light lodging.');

    order({
      producerId: rajesh, crop: 'Mustard', title: 'Mustard harvesting & threshing – 12 acres', acres: 12,
      village: 'Raikot', district: 'Ludhiana', state: 'Punjab', status: 'open',
      description: 'Mustard cutting plus threshing. Labour team acceptable if machine unavailable.',
      createdAt: now - 3 * HOUR, closesAt: now + 5 * DAY, harvestStart: now + 7 * DAY,
    });

    // ---- active contract (Sunita → Harpreet) ----
    const maize = order({
      producerId: sunita, crop: 'Maize', title: 'Maize harvesting – 15 acres', acres: 15,
      village: 'Nilokheri', district: 'Karnal', state: 'Haryana', status: 'assigned',
      description: 'Kharif maize, cobs dry. Need picker-sheller or combine with maize header.',
      createdAt: now - 6 * DAY, closesAt: now - 2 * DAY, harvestStart: now + 1 * DAY,
    });
    const maizeWin = bid(maize, harpreet, 24000, 'accepted', now - 5 * DAY, 'Maize header fitted. 1.5 days.', now - 2 * DAY);
    bid(maize, vikram, 26000, 'rejected', now - 4 * DAY, 'Available any day this week.', now - 2 * DAY);
    const maizeContract = contract({
      orderId: maize, bidId: maizeWin, producerId: sunita, contractorId: harpreet, amount: 24000,
      createdAt: now - 2 * DAY, status: 'active',
    });
    comment(maizeContract, sunita, 'Field access is from the canal road side; the main gate is narrow.', now - 40 * HOUR);
    comment(maizeContract, harpreet, 'Noted. Machine will arrive the morning of day 1 of the window.', now - 38 * HOUR);
    notify(harpreet, 'bid_accepted', 'Bid accepted: you are now the Contractor', 'Sunita Devi accepted your bid for Maize harvesting – 15 acres.', links.contract(maizeContract), now - 2 * DAY, true);
    notify(vikram, 'bid_rejected', 'Bid not selected', 'Another bid was accepted for Maize harvesting – 15 acres.', links.archivedBids, now - 2 * DAY);

    // ---- submitted_for_review contract (Rajesh → Karan) with proof photo ----
    const cotton = order({
      producerId: rajesh, crop: 'Cotton', title: 'Cotton stalk clearing & harvest – 20 acres', acres: 20,
      village: 'Samrala', district: 'Ludhiana', state: 'Punjab', status: 'assigned',
      description: 'Final picking done; need stalk cutting and field clearing before wheat sowing.',
      createdAt: now - 9 * DAY, closesAt: now - 5 * DAY, harvestStart: now - 3 * DAY,
    });
    const cottonWin = bid(cotton, karan, 31000, 'accepted', now - 8 * DAY, 'Stalk shredder + tractor, 2 days.', now - 5 * DAY);
    bid(cotton, harpreet, 33000, 'rejected', now - 7 * DAY, 'Can start immediately.', now - 5 * DAY);
    const cottonContract = contract({
      orderId: cotton, bidId: cottonWin, producerId: rajesh, contractorId: karan, amount: 31000,
      createdAt: now - 5 * DAY, status: 'submitted_for_review', submittedAt: now - 6 * HOUR,
    });
    submission(cottonContract, karan, 'All 20 acres cleared and stalks shredded. Photos taken from the east boundary.', now - 6 * HOUR, 'Samrala, Ludhiana');
    comment(cottonContract, karan, 'Work finished this morning, proof photos uploaded.', now - 6 * HOUR);
    comment(cottonContract, rajesh, 'Thanks, I will check the field this evening.', now - 5 * HOUR);
    notify(rajesh, 'submission', 'Proof submitted for review', 'Karan Singh submitted completion proof for Cotton stalk clearing & harvest – 20 acres.', links.contract(cottonContract), now - 6 * HOUR);
    notify(rajesh, 'bid_placed', 'New bid received', 'Vikram Yadav placed a bid on Wheat harvesting – 25 acres.', links.producerOrder(wheat), now - 6 * HOUR);
    notify(sunita, 'bid_placed', 'New bid received', 'Vikram Yadav placed a bid on Paddy (PR-126) harvesting – 18 acres.', links.producerOrder(paddy), now - 10 * HOUR);

    // ---- historic verified contracts (reputation for AI ranking) ----
    interface History {
      producerId: string; contractorId: string; loserId: string; crop: string; title: string; acres: number;
      village: string; district: string; state: string; amount: number; daysAgo: number;
      outcome: VerificationOutcome; rating: number; reviewText: string; proofNote: string | null;
    }
    const history: History[] = [
      {
        producerId: rajesh, contractorId: karan, loserId: vikram, crop: 'Wheat', title: 'Wheat harvesting – 30 acres', acres: 30,
        village: 'Jagraon', district: 'Ludhiana', state: 'Punjab', amount: 45000, daysAgo: 60, outcome: 'done', rating: 5,
        reviewText: 'Arrived on time, clean cut with very low grain loss. Would hire again.',
        proofNote: 'All 30 acres harvested; grain delivered to the farm store.',
      },
      {
        producerId: sunita, contractorId: vikram, loserId: karan, crop: 'Paddy', title: 'Paddy harvesting – 22 acres', acres: 22,
        village: 'Gharaunda', district: 'Karnal', state: 'Haryana', amount: 33000, daysAgo: 45, outcome: 'half_done', rating: 3,
        reviewText: 'Finished about 12 of 22 acres before the machine broke down; the rest had to be done by someone else.',
        proofNote: 'Harvested the main block; combine hydraulics failed on day 2.',
      },
      {
        producerId: rajesh, contractorId: harpreet, loserId: karan, crop: 'Paddy', title: 'Paddy harvesting – 16 acres', acres: 16,
        village: 'Raikot', district: 'Ludhiana', state: 'Punjab', amount: 25000, daysAgo: 30, outcome: 'not_done', rating: 2,
        reviewText: 'Did not turn up in the agreed window and stopped answering calls. Marked as a no-show.',
        proofNote: null, // no-show: no completion submission
      },
    ];
    for (const h of history) {
      const created = now - h.daysAgo * DAY;
      const orderId = order({
        producerId: h.producerId, crop: h.crop, title: h.title, acres: h.acres, village: h.village, district: h.district,
        state: h.state, status: 'closed', description: 'Completed job (historic seed data).',
        createdAt: created, closesAt: created + 3 * DAY, harvestStart: created + 5 * DAY,
      });
      const winner = bid(orderId, h.contractorId, h.amount, 'accepted', created + 1 * DAY, 'Experienced crew.', created + 3 * DAY);
      bid(orderId, h.loserId, h.amount + 3000, 'rejected', created + 2 * DAY, 'Available in the window.', created + 3 * DAY);
      const submittedAt = h.proofNote ? created + 8 * DAY : undefined;
      const verifiedAt = created + 9 * DAY;
      const contractId = contract({
        orderId, bidId: winner, producerId: h.producerId, contractorId: h.contractorId, amount: h.amount,
        createdAt: created + 3 * DAY, status: 'verified', outcome: h.outcome, submittedAt, verifiedAt,
      });
      if (h.proofNote && submittedAt) submission(contractId, h.contractorId, h.proofNote, submittedAt, `${h.village}, ${h.district}`);
      review(contractId, h.producerId, h.contractorId, h.rating, h.reviewText, verifiedAt);
      notify(h.contractorId, 'verified', 'Work verified', `Your work on ${h.title} was verified.`, links.contract(contractId), verifiedAt, true);
    }

    // ---- expired order (deadline passed with no acceptance) ----
    const expired = order({
      producerId: sunita, crop: 'Wheat', title: 'Wheat harvesting – 10 acres', acres: 10,
      village: 'Indri', district: 'Karnal', state: 'Haryana', status: 'expired',
      description: 'Small plot near the canal.', createdAt: now - 8 * DAY, closesAt: now - 1 * DAY, harvestStart: now + 1 * DAY,
    });
    bid(expired, karan, 16000, 'expired', now - 6 * DAY, 'Can combine with the Jagraon job.', now - 1 * DAY);
    notify(sunita, 'order_expired', 'Work order expired', 'Bidding on Wheat harvesting – 10 acres closed without an accepted bid.', links.producerOrder(expired), now - 1 * DAY, true);
  });

  // Files after the DB commit: replace the seed-owned upload folders wholesale.
  for (const dir of SEED_UPLOAD_DIRS) {
    fs.rmSync(path.join(uploadsDir, dir), { recursive: true, force: true });
    fs.mkdirSync(path.join(uploadsDir, dir), { recursive: true });
  }
  for (const f of files) fs.writeFileSync(path.join(uploadsDir, f.rel), f.content, 'utf8');

  return summarize(db, files.length);
}

function summarize(db: Db, fileCount: number): SeedSummary {
  const count = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
  const byStatus = <S extends string>(table: string, statuses: readonly S[]) =>
    Object.fromEntries(statuses.map((s) => [s, count(`SELECT COUNT(*) AS n FROM ${table} WHERE status = '${s}'`)])) as Record<S, number>;
  return {
    users: count('SELECT COUNT(*) AS n FROM users'),
    workOrders: byStatus('work_orders', ['open', 'assigned', 'closed', 'expired', 'cancelled'] as const),
    bids: count('SELECT COUNT(*) AS n FROM bids'),
    contracts: byStatus('contracts', ['active', 'submitted_for_review', 'verified'] as const),
    reviews: count('SELECT COUNT(*) AS n FROM reviews'),
    files: fileCount,
  };
}
