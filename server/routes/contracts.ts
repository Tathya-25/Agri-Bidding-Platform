import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.ts';
import { requireAuth } from '../middleware/auth.ts';
import { getContract, listContracts } from '../services/contracts.ts';

const ListQuery = z.object({ tab: z.enum(['active', 'archived']).default('active') });

// No role gate: being the Contractor is a fact about one contract, not a role.
export const contractsRouter = Router();
contractsRouter.use(requireAuth);

contractsRouter.get('/', (req, res) => {
  const { tab } = ListQuery.parse(req.query);
  res.json(listContracts(getDb(), req.user!, tab));
});

contractsRouter.get('/:id', (req, res) => {
  res.json({ contract: getContract(getDb(), req.params.id, req.user!) });
});
