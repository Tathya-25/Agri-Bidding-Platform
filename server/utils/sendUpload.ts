import type { NextFunction, Response } from 'express';
import { ApiError } from '../middleware/errors.ts';

export const fileNotFound = () => new ApiError(404, 'NOT_FOUND', 'File not found.');

/** Sends an uploaded file. `file` must be a name this server generated, never raw text from a URL. */
export function sendUpload(res: Response, next: NextFunction, root: string, file: string, cacheControl: string): void {
  res.sendFile(
    file,
    {
      root,
      headers: {
        'Cache-Control': cacheControl,
        'X-Content-Type-Options': 'nosniff',
        // Seeded placeholders are SVG: opened directly, one must not be able to run anything.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    },
    (err) => {
      // headersSent: the browser went away mid-download, so there is nothing left to answer.
      if (!err || res.headersSent) return;
      res.removeHeader('Cache-Control');
      next((err as { status?: number }).status === 404 ? fileNotFound() : err);
    },
  );
}
