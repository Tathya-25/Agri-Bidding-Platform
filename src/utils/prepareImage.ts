import { IMAGE_MIME_TYPES, MAX_IMAGE_BYTES } from '@/shared/constants';

/** Plenty to judge a field by, and a few hundred KB instead of a phone's 5–10 MB. */
const MAX_EDGE_PX = 2048;
/** Photos within both limits are sent untouched. */
const RESIZE_ABOVE_BYTES = 4 * 1024 * 1024;
/** Tried in turn until the result is small enough for the server. */
const JPEG_QUALITIES = [0.85, 0.7, 0.5];

/** Reads the photo as it should be seen: browsers apply the camera's rotation (EXIF) here. */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`“${file.name}” could not be read as a photo.`));
    };
    img.src = url;
  });
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/**
 * Makes a chosen photo ready to upload: oversized ones are shrunk to a JPEG that the
 * server accepts. Throws an Error with a message for the user if it cannot be used.
 */
export async function prepareImage(file: File): Promise<File> {
  if (!(IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error(`“${file.name}” is not a JPEG, PNG or WebP photo.`);
  }
  const img = await loadImage(file);
  const longestEdge = Math.max(img.naturalWidth, img.naturalHeight);
  if (file.size <= RESIZE_ABOVE_BYTES && longestEdge <= MAX_EDGE_PX) return file;

  const scale = Math.min(1, MAX_EDGE_PX / longestEdge);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not resize the photo. Please choose a smaller one.');
  // JPEG has no transparency: without this, see-through parts of a PNG turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  for (const quality of JPEG_QUALITIES) {
    const blob = await toJpeg(canvas, quality);
    if (blob && blob.size <= MAX_IMAGE_BYTES) {
      return new File([blob], `${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' });
    }
  }
  throw new Error(`“${file.name}” could not be made small enough. Please choose another photo.`);
}
