import path from 'node:path';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { ApiError } from '../middleware/errors.ts';

/** Exactly the names the server generates, so no path from a URL ever reaches the file system. */
const FILE_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp|svg)$/;

const notFound = () => new ApiError(404, 'NOT_FOUND', 'File not found.');

/** Order photos, for signed-in users. (Proof photos are private to a contract: Slice 5.) */
export function createMediaRouter({ uploadsDir }: { uploadsDir: string }) {
  const router = Router();

  router.get('/orders/:file', requireAuth, (req, res, next) => {
    const { file } = req.params;
    if (!FILE_NAME.test(file)) throw notFound();
    res.sendFile(
      file,
      {
        root: path.join(uploadsDir, 'orders'),
        headers: {
          // A file's content never changes under its UUID name.
          'Cache-Control': 'private, max-age=86400, immutable',
          'X-Content-Type-Options': 'nosniff',
          // Seeded placeholders are SVG: opened directly, one must not be able to run anything.
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        },
      },
      (err) => {
        // headersSent: the browser went away mid-download, so there is nothing left to answer.
        if (!err || res.headersSent) return;
        res.removeHeader('Cache-Control');
        next((err as { status?: number }).status === 404 ? notFound() : err);
      },
    );
  });

  router.use((_req, _res, next) => next(notFound()));
  return router;
}
