import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errors.ts';
import { imagesUpload } from '../middleware/upload.ts';
import { addComment, listComments } from '../services/comments.ts';
import { getContractDetail, listContracts } from '../services/contracts.ts';
import { assertCanSubmitProof, findProofPhoto, submitProof } from '../services/submissions.ts';
import { verifyContract } from '../services/verification.ts';
import { sendUpload } from '../utils/sendUpload.ts';
import { optionalText, requiredText } from '../utils/validation.ts';
import { MAX_COMMENT_LENGTH, MAX_PROOF_NOTE_LENGTH, MAX_PROOF_PHOTOS, MAX_REVIEW_LENGTH } from '../../shared/constants.ts';

const ListQuery = z.object({ tab: z.enum(['active', 'archived']).default('active') });

const SubmissionSchema = z.object({ note: optionalText('Note', MAX_PROOF_NOTE_LENGTH) });

const BAD_RATING = 'Choose a rating from 1 to 5 stars.';
const VerifySchema = z.object({
  outcome: z.enum(['done', 'half_done', 'not_done'], { error: 'Choose Done, Half Done or Not Done.' }),
  rating: z.number({ error: BAD_RATING }).int(BAD_RATING).min(1, BAD_RATING).max(5, BAD_RATING),
  review: requiredText('A review', MAX_REVIEW_LENGTH),
  expectedStatus: z.enum(['active', 'submitted_for_review', 'verified']).optional(),
});

const CommentSchema = z.object({ body: requiredText('A comment', MAX_COMMENT_LENGTH) });

/** Runs before the upload is parsed, so a refused request's photos are never read. */
const canSubmitProof: RequestHandler = (req, _res, next) => {
  assertCanSubmitProof(getDb(), req.params.id, req.user!);
  next();
};

// Being the Contractor is a fact about one contract, not a role, so it is the services
// that check which party of the contract is asking.
export function createContractsRouter({ uploadsDir }: { uploadsDir: string }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req, res) => {
    const { tab } = ListQuery.parse(req.query);
    res.json(listContracts(getDb(), req.user!, tab));
  });

  router.get('/:id', (req, res) => {
    res.json({ contract: getContractDetail(getDb(), req.params.id, req.user!) });
  });

  // ---- Proof of completion: submitted by the Contractor ----

  router.post('/:id/submission', canSubmitProof, imagesUpload('photos', MAX_PROOF_PHOTOS), asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { note } = SubmissionSchema.parse(req.body ?? {});
    const photos = ((req.files ?? []) as Express.Multer.File[]).map((file) => file.buffer);
    await submitProof(getDb(), { contractId: id, note, photos }, req.user!, uploadsDir);
    res.status(201).json({ contract: getContractDetail(getDb(), id, req.user!) });
  }));

  router.get('/:id/photos/:photoId', (req, res, next) => {
    const file = findProofPhoto(getDb(), req.params.id, req.params.photoId, req.user!);
    // no-cache: the browser asks again every time, so a copy cached for one user
    // is not shown to the next person who signs in on the same machine.
    sendUpload(res, next, uploadsDir, file, 'private, no-cache');
  });

  // ---- The verdict: the Producer's. No other route takes an outcome. ----

  router.post('/:id/verify', requireRole('producer'), (req, res) => {
    const { id } = req.params;
    const body = VerifySchema.parse(req.body ?? {});
    verifyContract(getDb(), id, body, req.user!);
    res.json({ contract: getContractDetail(getDb(), id, req.user!) });
  });

  // ---- Comments: both parties, at any time ----

  router.get('/:id/comments', (req, res) => {
    res.json({ comments: listComments(getDb(), req.params.id, req.user!) });
  });

  router.post('/:id/comments', (req, res) => {
    const { body } = CommentSchema.parse(req.body ?? {});
    res.status(201).json({ comment: addComment(getDb(), req.params.id, body, req.user!) });
  });

  return router;
}
