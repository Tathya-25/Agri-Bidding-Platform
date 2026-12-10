import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errors.ts';
import { imageUpload } from '../middleware/upload.ts';
import { listBidsForOrder, placeBid } from '../services/bids.ts';
import { acceptBid } from '../services/contracts.ts';
import type { GeminiBackend } from '../services/ranking/gemini.ts';
import { rankBidsForOrder } from '../services/ranking/index.ts';
import { cancelWorkOrder, createWorkOrder, getOrderDetail, listMyOrders, listOpenOrders } from '../services/workOrders.ts';
import { clientInfo } from '../utils/http.ts';
import { MAX_AREA_ACRES, MAX_BID_INR, MAX_BIDDING_DAYS } from '../../shared/constants.ts';

const DAY = 24 * 60 * 60 * 1000;

const requiredText = (label: string, max: number) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be at most ${max} characters.`);

const optionalText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters.`)
    .optional()
    .transform((v) => (v ? v : null));

const termsVersion = requiredText('Acceptance of the Terms & Conditions', 20);

// Multipart fields always arrive as strings, hence the coercion.
const epochMs = (label: string) =>
  z.coerce.number({ error: `${label} is required.` }).int(`${label} is required.`).positive(`${label} is required.`);

const CreateOrderSchema = z
  .object({
    title: optionalText('Title', 120),
    cropType: requiredText('Crop', 40),
    areaAcres: z.coerce
      .number({ error: 'Enter the area in acres.' })
      .positive('The area must be more than 0 acres.')
      .max(MAX_AREA_ACRES, `The area must be at most ${MAX_AREA_ACRES} acres.`),
    village: requiredText('Village', 80),
    district: requiredText('District', 80),
    state: requiredText('State', 80),
    locationNote: optionalText('Location note', 300),
    description: optionalText('Description', 2000),
    harvestWindowStart: epochMs('Harvest window start'),
    harvestWindowEnd: epochMs('Harvest window end'),
    biddingClosesAt: epochMs('Bidding deadline'),
    termsVersion,
  })
  .superRefine((o, ctx) => {
    const now = Date.now();
    const fail = (field: string, message: string) => ctx.addIssue({ code: 'custom', path: [field], message });
    if (o.harvestWindowEnd < o.harvestWindowStart) {
      fail('harvestWindowEnd', 'The harvest window must end on or after the day it starts.');
    }
    if (o.biddingClosesAt <= now) {
      fail('biddingClosesAt', 'The bidding deadline must be in the future.');
    } else if (o.biddingClosesAt > now + MAX_BIDDING_DAYS * DAY) {
      fail('biddingClosesAt', `The bidding deadline must be within ${MAX_BIDDING_DAYS} days.`);
    } else if (o.biddingClosesAt >= o.harvestWindowEnd) {
      fail('biddingClosesAt', 'Bidding must close before the harvest window ends.');
    }
  });

const PlaceBidSchema = z.object({
  amountInr: z
    .number({ error: 'Enter your bid amount in rupees.' })
    .int('Enter the amount in whole rupees.')
    .positive('The bid must be more than ₹0.')
    .max(MAX_BID_INR, `The bid must be at most ₹${MAX_BID_INR.toLocaleString('en-IN')}.`),
  note: optionalText('Note', 500),
  termsVersion,
});

const AcceptBidSchema = z.object({ bidId: requiredText('Bid', 64), termsVersion });

const MarketplaceQuery = z.object({ tab: z.literal('open').default('open') });
const MineQuery = z.object({ tab: z.enum(['open', 'archived']).default('open') });

export interface WorkOrdersRouterOptions {
  uploadsDir: string;
  gemini: GeminiBackend | null;
}

export function createWorkOrdersRouter({ uploadsDir, gemini }: WorkOrdersRouterOptions) {
  const router = Router();

  router.get('/', requireAuth, (req, res) => {
    MarketplaceQuery.parse(req.query);
    res.json({ orders: listOpenOrders(getDb(), req.user!) });
  });

  // Before '/:id', or "mine" would be read as an order id.
  router.get('/mine', requireRole('producer'), (req, res) => {
    const { tab } = MineQuery.parse(req.query);
    res.json(listMyOrders(getDb(), req.user!, tab));
  });

  // The role gate runs before multer, so a refused request's upload is never parsed.
  router.post('/', requireRole('producer'), imageUpload('image'), asyncHandler(async (req, res) => {
    const input = CreateOrderSchema.parse(req.body ?? {});
    const order = await createWorkOrder(getDb(), input, {
      producer: req.user!,
      image: req.file?.buffer ?? null,
      uploadsDir,
      client: clientInfo(req),
    });
    res.status(201).json({ order });
  }));

  router.get('/:id', requireAuth, (req, res) => {
    res.json({ order: getOrderDetail(getDb(), req.params.id, req.user!) });
  });

  router.post('/:id/cancel', requireRole('producer'), (req, res) => {
    res.json({ order: cancelWorkOrder(getDb(), req.params.id, req.user!) });
  });

  router.post('/:id/bids', requireRole('bidder'), (req, res) => {
    const body = PlaceBidSchema.parse(req.body ?? {});
    const bid = placeBid(
      getDb(),
      { orderId: req.params.id, amountInr: body.amountInr, note: body.note ?? null, termsVersion: body.termsVersion },
      req.user!,
      clientInfo(req),
    );
    res.status(201).json({ bid });
  });

  // Sealed bids: the service lets only the order's owner through.
  router.get('/:id/bids', requireRole('producer'), (req, res) => {
    res.json({ bids: listBidsForOrder(getDb(), req.params.id, req.user!) });
  });

  // Advice only: nothing is accepted here.
  router.post('/:id/ai-ranking', requireRole('producer'), asyncHandler(async (req, res) => {
    res.json({ ranking: await rankBidsForOrder(getDb(), req.params.id, req.user!, gemini) });
  }));

  router.post('/:id/accept', requireRole('producer'), (req, res) => {
    const body = AcceptBidSchema.parse(req.body ?? {});
    const contract = acceptBid(getDb(), { orderId: req.params.id, ...body }, req.user!, clientInfo(req));
    res.status(201).json({ contract });
  });

  return router;
}
