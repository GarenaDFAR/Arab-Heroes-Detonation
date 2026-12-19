const loc = (lang) => (lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB');

// The published site shows every time exactly as the organisers wrote it (the tournament's time zone), not converted
// to each visitor's own zone. setDisplayZone is called with that zone; null keeps the visitor's zone (server version).
let DISPLAY_TZ = null;
export const setDisplayZone = (tz) => { DISPLAY_TZ = tz || null; };
export const fixedZone = () => DISPLAY_TZ;

const fmt = (lang, opts, tz) => {
  const zone = tz || DISPLAY_TZ;
  try { return new Intl.DateTimeFormat(loc(lang), zone ? { ...opts, timeZone: zone } : opts); } catch { return new Intl.DateTimeFormat(loc(lang), opts); }
};

export const fmtTime = (iso, lang, tz) => fmt(lang, { hour: '2-digit', minute: '2-digit', hour12: false }, tz).format(new Date(iso));
export const fmtDay = (iso, lang) => fmt(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
export const fmtDayLong = (iso, lang) => fmt(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
export const fmtDate = (iso, lang) => fmt(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
export const fmtStamp = (iso, lang) => fmt(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

export function dayKey(iso) {
  if (DISPLAY_TZ) {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: DISPLAY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); } catch { /* below */ }
  }
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function tzName(tz, lang) {
  try {
    const parts = new Intl.DateTimeFormat(loc(lang), { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date());
    return parts.find((p) => p.type === 'timeZoneName')?.value || tz;
  } catch { return tz; }
}

export const localTzName = (lang) => tzName(Intl.DateTimeFormat().resolvedOptions().timeZone, lang);
export const sameTz = (tz) => {
  if (DISPLAY_TZ) return true; // times are already shown in the tournament's zone
  try {
    const now = new Date();
    const a = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(now);
    const b = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(now);
    return a === b;
  } catch { return true; }
};

export function relative(iso, lang) {
  const diff = Date.parse(iso) - Date.now();
  const rtf = new Intl.RelativeTimeFormat(loc(lang), { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60e3) return rtf.format(Math.round(diff / 1e3), 'second');
  if (abs < 3600e3) return rtf.format(Math.round(diff / 60e3), 'minute');
  if (abs < 86400e3) return rtf.format(Math.round(diff / 3600e3), 'hour');
  return rtf.format(Math.round(diff / 86400e3), 'day');
}

export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
