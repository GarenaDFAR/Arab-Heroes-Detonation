// First start of a hosted server: copy the tournament as it is on the public site (static-site/state.json) into the
// empty database, so teams, logos, map images, settings and brackets carry over. Runs only when the database has
// no teams and no stages. Set SEED_FROM_STATIC=0 to start empty instead.
import fs from 'node:fs';
import path from 'node:path';
import { db, ROOT, tx, kvSet, getTeams, getStages, now } from './db.js';
import { saveImage } from './images.js';

const isDataImage = (v) => typeof v === 'string' && v.startsWith('data:image/');

export function seedFromStatic() {
  if (process.env.SEED_FROM_STATIC === '0') return null;
  if (getTeams().length || getStages().length) return null;
  const file = path.join(ROOT, 'static-site', 'state.json');
  if (!fs.existsSync(file)) return null;
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  // Images in the static copy are inline data; the server keeps them as files.
  const img = (v) => {
    if (!isDataImage(v)) return v && String(v).startsWith('/uploads/') ? v : null;
    try { return saveImage(v); } catch { return null; }
  };
  const settings = { ...(s.settings || {}) };
  for (const k of ['logo', 'heroImage']) if (k in settings) settings[k] = img(settings[k]);
  if (Array.isArray(settings.maps)) settings.maps = settings.maps.map((m) => ({ ...m, image: img(m.image) }));
  tx(() => {
    kvSet('settings', settings);
    for (const t of s.teams || []) {
      const roster = (t.roster || []).map((p) => ({ ...p, photo: img(p.photo) }));
      db.prepare(`INSERT INTO teams (id, name, tag, country, logo, status, roster, contact, notes, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(t.id, t.name, t.tag || '', t.country || '', img(t.logo), t.status || 'approved', JSON.stringify(roster), '{}', '', null, now());
    }
    for (const st of s.stages || []) {
      const { id, idx, ...rest } = st;
      db.prepare('INSERT INTO stages (id, idx, data) VALUES (?, ?, ?)').run(id, idx, JSON.stringify(rest));
    }
    kvSet('formatSet', !!s.setupDone || (s.stages || []).length > 0);
  });
  return `${(s.teams || []).length} teams and ${(s.stages || []).length} stages`;
}
