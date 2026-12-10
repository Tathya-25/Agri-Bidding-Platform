import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { ApiError } from './errors.ts';
import { IMAGE_MIME_TYPES, MAX_IMAGE_BYTES } from '../../shared/constants.ts';

// Uploads are held in memory (one image, 5 MB cap) and only written to disk by
// saveImage(), after the form, the Terms and the file's actual bytes have been
// checked. A rejected request therefore never leaves a file behind.

const unsupportedType = () =>
  new ApiError(415, 'UNSUPPORTED_IMAGE_TYPE', 'Only JPEG, PNG or WebP photos can be uploaded.');

const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
    fields: 30,
    fieldSize: 10 * 1024,
  },
  // First check on the declared type; saveImage() then checks the content itself.
  fileFilter: (_req, file, cb) => {
    if ((IMAGE_MIME_TYPES as readonly string[]).includes(file.mimetype)) cb(null, true);
    else cb(unsupportedType());
  },
});

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new ApiError(413, 'FILE_TOO_LARGE', `The photo is too large. The limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
    }
    return new ApiError(400, 'BAD_UPLOAD', `Upload rejected: ${err.message}.`);
  }
  // Anything else here is a malformed multipart body (bad boundary, cut-off stream...).
  return new ApiError(400, 'BAD_UPLOAD', 'The upload was incomplete or malformed. Please try again.');
}

/** Parses a multipart form with at most one image in `field` (into `req.file`). Put role gates before it. */
export function imageUpload(field: string): RequestHandler {
  const handler = multerUpload.single(field);
  return (req, res, next) => {
    handler(req, res, (err: unknown) => (err ? next(toApiError(err)) : next()));
  };
}

export type ImageExtension = 'jpg' | 'png' | 'webp';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Identifies an image by its leading bytes. The client's file name and MIME type are never trusted. */
export function detectImageType(data: Buffer): ImageExtension | null {
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
  if (data.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Writes an image under a fresh UUID name. Returns its path relative to the uploads folder, e.g. `orders/<uuid>.jpg`. */
export async function saveImage(uploadsDir: string, folder: 'orders' | 'proofs', data: Buffer): Promise<string> {
  const ext = detectImageType(data);
  if (!ext) throw unsupportedType();
  const relativePath = `${folder}/${crypto.randomUUID()}.${ext}`;
  await fs.mkdir(path.join(uploadsDir, folder), { recursive: true });
  await fs.writeFile(path.join(uploadsDir, relativePath), data, { flag: 'wx' });
  return relativePath;
}

/** Removes an image saved by saveImage(), when the database write it belonged to failed. */
export async function removeImage(uploadsDir: string, relativePath: string): Promise<void> {
  await fs.rm(path.join(uploadsDir, relativePath), { force: true });
}
