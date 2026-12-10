import { Router } from 'express';
import { ApiError } from '../middleware/errors.ts';
import { isPolicyKey, LEGAL_POLICIES } from '../../shared/legal.ts';

export const legalRouter = Router();

legalRouter.get('/:policyKey', (req, res) => {
  const { policyKey } = req.params;
  if (!isPolicyKey(policyKey)) {
    throw new ApiError(404, 'POLICY_NOT_FOUND', `No policy named "${policyKey}".`);
  }
  res.json(LEGAL_POLICIES[policyKey]);
});
