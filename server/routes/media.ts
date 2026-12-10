import path from 'node:path';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { fileNotFound, sendUpload } from '../utils/sendUpload.ts';

/** Exactly the names the server generates, so no path from a URL ever reaches the file system. */
const FILE_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp|svg)$/;

/** Order photos, for signed-in users. Proof photos are private to a contract: see routes/contracts.ts. */
export function createMediaRouter({ uploadsDir }: { uploadsDir: string }) {
  const router = Router();

  router.get('/orders/:file', requireAuth, (req, res, next) => {
    const { file } = req.params;
    if (!FILE_NAME.test(file)) throw fileNotFound();
    // A file's content never changes under its UUID name.
    sendUpload(res, next, path.join(uploadsDir, 'orders'), file, 'private, max-age=86400, immutable');
  });

  router.use((_req, _res, next) => next(fileNotFound()));
  return router;
}
