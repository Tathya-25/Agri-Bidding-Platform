import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import type { UserRow } from './auth.ts';
import { findContractOrThrow } from './contracts.ts';
import { links, notify } from './notifications.ts';
import { OUTCOME_LABELS } from '../../shared/constants.ts';
import type { ContractReview, VerifyContractRequest } from '../../shared/types.ts';

/**
 * The Producer's final verdict. Once proof is in, any outcome. Before that only Not Done,
 * for a Contractor who never turned up. There is no way back from `verified`.
 *
 * Contract, review, order and notification are written together or not at all. Nothing
 * else needs updating: reputations, and so AI rankings, are read from verified contracts.
 */
export function verifyContract(db: Db, contractId: string, input: VerifyContractRequest, producer: UserRow, now = Date.now()): void {
  runInImmediateTransaction(db, () => {
    const contract = findContractOrThrow(db, contractId);
    if (contract.producer_id !== producer.id) {
      throw new ApiError(403, 'FORBIDDEN', 'Only the Producer on this contract can verify the work.');
    }
    const alreadyVerified = () => new ApiError(409, 'CONTRACT_VERIFIED', 'This contract has already been verified. The verdict is final.');
    if (contract.status === 'verified') throw alreadyVerified();
    if (input.expectedStatus && input.expectedStatus !== contract.status) {
      throw new ApiError(
        409,
        'CONTRACT_CHANGED',
        contract.status === 'submitted_for_review'
          ? 'The Contractor has just submitted proof. Please look at it before you decide.'
          : 'This contract has changed. Please look at it again before you decide.',
      );
    }
    if (contract.status === 'active' && input.outcome !== 'not_done') {
      throw new ApiError(409, 'PROOF_NOT_SUBMITTED', 'The Contractor has not submitted proof yet, so this can only be marked Not Done.');
    }

    const verified = db
      .prepare(`UPDATE contracts SET status = 'verified', verification_outcome = ?, verified_at = ? WHERE id = ? AND status = ?`)
      .run(input.outcome, now, contract.id, contract.status);
    if (Number(verified.changes) !== 1) throw alreadyVerified();

    db.prepare(
      `INSERT INTO reviews (id, contract_id, producer_id, contractor_id, rating, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), contract.id, producer.id, contract.contractor_id, input.rating, input.review, now);

    const closed = db
      .prepare(`UPDATE work_orders SET status = 'closed', updated_at = ? WHERE id = ? AND status = 'assigned'`)
      .run(now, contract.work_order_id);
    if (Number(closed.changes) !== 1) {
      throw new ApiError(409, 'ORDER_NOT_ASSIGNED', 'This work order is not assigned, so it cannot be closed.');
    }

    const outcome = OUTCOME_LABELS[input.outcome];
    notify(db, {
      userId: contract.contractor_id,
      type: 'verified',
      title: `Work verified: ${outcome}`,
      body: `${producer.display_name} marked ${contract.title} as ${outcome} and rated it ${input.rating} out of 5.`,
      link: links.contract(contract.id),
      now,
    });
  });
}

/** Not access-checked: the caller has made sure the viewer is a party to the contract. */
export function getReview(db: Db, contractId: string): ContractReview | null {
  const row = db.prepare('SELECT rating, body, created_at FROM reviews WHERE contract_id = ?').get(contractId) as
    | { rating: number; body: string; created_at: number }
    | undefined;
  return row ? { rating: row.rating, body: row.body, createdAt: row.created_at } : null;
}
