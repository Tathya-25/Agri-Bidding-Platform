import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.ts';
import { requireRole } from '../middleware/auth.ts';
import { listMyBids } from '../services/bids.ts';

const MineQuery = z.object({ tab: z.enum(['submitted', 'approved', 'archived']).default('submitted') });

export const bidsRouter = Router();

bidsRouter.get('/mine', requireRole('bidder'), (req, res) => {
  const { tab } = MineQuery.parse(req.query);
  res.json(listMyBids(getDb(), req.user!, tab));
});
