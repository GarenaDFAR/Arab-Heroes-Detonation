import { AR } from './ar.js';
import { SNAPSHOT } from './env.js';

/** Server and upload messages are English; show them in Arabic when the page is Arabic. */
const tr = (msg) => (document.documentElement.lang === 'ar' && typeof AR[msg] === 'string' && AR[msg]) || msg;

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

export async function api(path, { method = 'GET', body } = {}) {
  if (SNAPSHOT) {
    if (method === 'GET' && path === '/state') {
      // Always the latest data: GitHub Pages lets browsers reuse files for 10 minutes, which would show old teams or no draw.
      const r = await fetch(`state.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new ApiError(tr('Request failed'), r.status, {});
      return r.json();
    }
    throw new ApiError('Not available in this preview', 0, {});
  }
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'fetch', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(tr(data.error || res.statusText || 'Request failed'), res.status, data);
  return data;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(tr('Could not read that image'))); };
    img.src = url;
  });
}

/**
 * Resize in the browser (so uploads stay small and square), then upload.
 * fit 'contain' keeps logos whole with transparency; 'cover' crops photos to fill.
 */
export async function uploadImage(file, opts = {}) {
  const data = await resizeImage(file, opts);
  const r = await api('/upload', { method: 'POST', body: { data } });
  return r.url;
}

/** Resize an image file in the browser and return it as a data URL (WEBP, or PNG where WEBP isn't supported). */
export async function resizeImage(file, { size = 512, fit = 'contain', width, height, quality = 0.88 } = {}) {
  if (!file || !file.type.startsWith('image/')) throw new Error(tr('Choose an image file (PNG, JPG or WEBP)'));
  if (file.size > 20 * 1024 * 1024) throw new Error(tr('That image is larger than 20 MB'));
  const img = await loadImage(file);
  const CW = width || size, CH = height || size;
  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const w = img.naturalWidth, h = img.naturalHeight;
  const scale = fit === 'cover' ? Math.max(CW / w, CH / h) : Math.min(CW / w, CH / h);
  const dw = w * scale, dh = h * scale;
  ctx.drawImage(img, (CW - dw) / 2, (CH - dh) / 2, dw, dh);
  let data = canvas.toDataURL('image/webp', quality);
  if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/png');
  return data;
}
