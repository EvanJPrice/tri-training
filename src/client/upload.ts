// Getting a lab report from the file picker (or camera) into a request: a PDF goes as is, a photo is shrunk to a
// JPEG first so a 12-megapixel shot doesn't become a 10 MB upload.

import { REPORT_MAX_BYTES } from '../shared/report.ts';

const PHOTO_MAX_PX = 1800;
const PHOTO_QUALITY = 0.85;

export interface ReportFile {
  type: string;
  /** Base64, no data: prefix. */
  data: string;
}

/** The file as `{ type, data }` for the server, or a message saying why it can't be sent. */
export async function prepareReport(file: File): Promise<ReportFile | string> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > REPORT_MAX_BYTES) return `That PDF is ${(file.size / 1e6).toFixed(1)} MB; reports up to ${Math.round(REPORT_MAX_BYTES / 1e6)} MB. Try a photo of the page instead.`;
    return { type: 'application/pdf', data: await base64Of(file) };
  }
  if (/^text\/(csv|plain)$/.test(file.type) || /\.(csv|txt)$/i.test(file.name)) {
    if (file.size > REPORT_MAX_BYTES) return `That file is ${(file.size / 1e6).toFixed(1)} MB; reports up to ${Math.round(REPORT_MAX_BYTES / 1e6)} MB.`;
    return { type: 'text/csv', data: await base64Of(file) };
  }
  if (!file.type.startsWith('image/') && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) return 'Upload a PDF, a CSV or a photo of the report.';
  try {
    const blob = await shrinkPhoto(file);
    if (blob.size > REPORT_MAX_BYTES) return 'That photo is too big even after shrinking. Try a PDF.';
    return { type: 'image/jpeg', data: await base64Of(blob) };
  } catch {
    return "Couldn't read that photo. Try a JPEG or PNG, or a PDF.";
  }
}

/** A meal photo as a JPEG `{ type, data }`, shrunk to `maxPx` on its long side, or why it can't be sent. */
export async function preparePhoto(file: File, maxPx: number, quality = PHOTO_QUALITY): Promise<ReportFile | string> {
  if (!file.type.startsWith('image/') && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) return 'Pick a photo.';
  try {
    return { type: 'image/jpeg', data: await base64Of(await shrinkPhoto(file, maxPx, quality)) };
  } catch {
    return "Couldn't read that photo. Try a JPEG or PNG.";
  }
}

async function shrinkPhoto(file: File, maxPx = PHOTO_MAX_PX, quality = PHOTO_QUALITY): Promise<Blob> {
  const img = await loadImage(file);
  const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if ('close' in img) img.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality));
}

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      // Honours the photo's orientation tag, so a portrait shot stays portrait.
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Fall through to an <img>, which some browsers decode (HEIC on Safari) where createImageBitmap won't.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode failed'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
