import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import { removeImages, saveImages } from '../middleware/upload.ts';
import type { UserRow } from './auth.ts';
import { assertContractParty, findContractOrThrow, type ContractGuardRow } from './contracts.ts';
import { links, notify } from './notifications.ts';
import type { ProofSubmission } from '../../shared/types.ts';

/**
 * Only the Contractor of this contract, and only while it is active. Checked before the
 * upload is even parsed, and again inside the transaction that saves it.
 */
export function assertCanSubmitProof(db: Db, contractId: string, user: Pick<UserRow, 'id'>): ContractGuardRow {
  const contract = findContractOrThrow(db, contractId);
  if (contract.contractor_id !== user.id) {
    throw new ApiError(403, 'FORBIDDEN', 'Only the Contractor on this job can submit proof of completion.');
  }
  if (contract.status === 'submitted_for_review') {
    throw new ApiError(409, 'CONTRACT_NOT_ACTIVE', 'You have already submitted proof for this contract.');
  }
  if (contract.status !== 'active') {
    throw new ApiError(409, 'CONTRACT_NOT_ACTIVE', 'This contract has already been verified, so no proof can be submitted.');
  }
  return contract;
}

export interface NewProof {
  contractId: string;
  note: string | null;
  photos: Buffer[];
}

/** Saves the photos and hands the contract over for review. The photos are removed again if that fails. */
export async function submitProof(db: Db, input: NewProof, contractor: UserRow, uploadsDir: string): Promise<void> {
  if (input.photos.length === 0) throw new ApiError(400, 'PHOTOS_REQUIRED', 'Add at least one photo of the finished work.');
  const images = await saveImages(uploadsDir, 'proofs', input.photos);

  try {
    runInImmediateTransaction(db, () => {
      // It may have changed while the photos were uploading: a second tab, or a no-show verdict.
      const contract = assertCanSubmitProof(db, input.contractId, contractor);
      const now = Date.now();
      const submissionId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO completion_submissions (id, contract_id, contractor_id, note, submitted_at) VALUES (?, ?, ?, ?, ?)`,
      ).run(submissionId, contract.id, contractor.id, input.note, now);
      const insertPhoto = db.prepare(
        `INSERT INTO submission_photos (id, submission_id, file_name, mime, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const image of images) insertPhoto.run(crypto.randomUUID(), submissionId, image.path, image.mime, image.sizeBytes, now);

      const { changes } = db
        .prepare(`UPDATE contracts SET status = 'submitted_for_review', submitted_at = ? WHERE id = ? AND status = 'active'`)
        .run(now, contract.id);
      if (Number(changes) !== 1) throw new ApiError(409, 'CONTRACT_NOT_ACTIVE', 'This contract is no longer active.');

      notify(db, {
        userId: contract.producer_id,
        type: 'submission',
        title: 'Proof submitted for review',
        body: `Contractor ${contractor.display_name} submitted harvesting proof for review: ${contract.title}.`,
        link: links.contract(contract.id),
        now,
      });
    });
  } catch (err) {
    await removeImages(uploadsDir, images);
    throw err;
  }
}

/** Not access-checked: the caller has made sure the viewer is a party to the contract. */
export function getProof(db: Db, contractId: string): ProofSubmission | null {
  const submission = db
    .prepare('SELECT id, note, submitted_at FROM completion_submissions WHERE contract_id = ?')
    .get(contractId) as { id: string; note: string | null; submitted_at: number } | undefined;
  if (!submission) return null;
  // rowid: in the order they were uploaded.
  const photos = db
    .prepare('SELECT id, mime FROM submission_photos WHERE submission_id = ? ORDER BY rowid')
    .all(submission.id) as { id: string; mime: string }[];
  return {
    note: submission.note,
    submittedAt: submission.submitted_at,
    photos: photos.map((p) => ({
      id: p.id,
      url: `/api/contracts/${contractId}/photos/${p.id}`,
      isPlaceholder: p.mime === 'image/svg+xml',
    })),
  };
}

/** A proof photo's file, relative to the uploads folder. For the contract's two parties only. */
export function findProofPhoto(db: Db, contractId: string, photoId: string, viewer: Pick<UserRow, 'id'>): string {
  const contract = findContractOrThrow(db, contractId);
  assertContractParty(contract, viewer);
  const photo = db
    .prepare(
      `SELECT p.file_name FROM submission_photos p JOIN completion_submissions s ON s.id = p.submission_id
        WHERE p.id = ? AND s.contract_id = ?`,
    )
    .get(photoId, contract.id) as { file_name: string } | undefined;
  if (!photo) throw new ApiError(404, 'PHOTO_NOT_FOUND', 'This photo does not exist.');
  return photo.file_name;
}
