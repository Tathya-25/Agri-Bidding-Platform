import { Router } from 'express';
import { getDb } from '../db/connection.ts';
import { requireAuth } from '../middleware/auth.ts';
import { ApiError } from '../middleware/errors.ts';
import { getUserReputation } from '../services/reputation.ts';

export const usersRouter = Router();

/** For any Producer, or the user themselves. A bidder may not look up the competition. */
usersRouter.get('/:id/reputation', requireAuth, (req, res) => {
  const { id } = req.params;
  if (req.user!.role !== 'producer' && req.user!.id !== id) {
    throw new ApiError(403, 'FORBIDDEN', "Only Producers can see other users' track records.");
  }
  res.json(getUserReputation(getDb(), id));
});
