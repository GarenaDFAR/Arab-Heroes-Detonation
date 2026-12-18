// Saving uploaded images (data URLs from the browser) as files in DATA_DIR/uploads.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_DIR } from './db.js';
import { HttpError } from './tournament.js';

export function saveImage(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, 'Upload a PNG, JPG or WEBP image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 2.5 * 1024 * 1024) throw new HttpError(413, 'Image is too large (max 2.5 MB)');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const sig = {
    png: () => buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    jpg: () => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
    webp: () => buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP',
  };
  if (!sig[ext]()) throw new HttpError(400, 'That file is not a valid image');
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}
