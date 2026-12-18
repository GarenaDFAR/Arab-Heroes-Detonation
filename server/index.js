// Arab Heroes · Detonation — tournament server
// npm run dev   → development (hot reload UI)
// npm start     → production (serves the built UI from /dist)
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  db, now, tx, ROOT, UPLOAD_DIR, getSettings, saveSettings, kvGet, kvSet, getTeams, getTeam, insertTeam,
  updateTeam, deleteTeam, getStages, saveStage, deleteStage, audit, getAudit,
} from './db.js';
import {
  hashPassword, verifyPassword, tempPassword, publicUser, createSession, destroySession, destroyUserSessions,
  loadUser, requireStaff, requireAdmin, userCount, activeAdminCount, rateLimit,
} from './auth.js';
import {
  HttpError, syncStages, setFormat, findStage, findMatch, pullQualifiers, startStage, unstartStage,
  publicState, stageHasResults, assertNoRunningDraw, drawStart, drawNext, drawUndo, drawReset,
} from './tournament.js';
import {
  resolveStage, normaliseResult, bestOfFor, downstream, clearResult, swissNextRound, BYE,
} from '../shared/engine.js';
import { DEFAULT_SETTINGS, SETTINGS_KEYS, CONTENT_KEYS, CLASSES } from './defaults.js';
import { COUNTRY_CODES } from '../shared/countries.js';
import { saveImage } from './images.js';
import { seedFromStatic } from './seed.js';
import { fetchSheetValues, parseTeamsSheet, planSync, sheetConfig, SheetError } from './sheets.js';

const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);

// ---------- live updates (Server-Sent Events) ----------
let version = Date.now();
const clients = new Set();
function changed() {
  version++;
  const msg = `data: ${JSON.stringify({ v: version })}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25_000).unref();

// ---------- first-run setup code ----------
let setupCode = null;
function ensureSetupCode() {
  if (userCount() > 0) { setupCode = null; return; }
  if (!setupCode) setupCode = process.env.SETUP_CODE || crypto.randomBytes(4).toString('hex').toUpperCase();
  console.log('\n  ┌──────────────────────────────────────────────────┐');
  console.log('  │  No staff accounts yet. Open /staff and use this  │');
  console.log(`  │  setup code to create the first admin: ${setupCode.padEnd(10)}│`);
  console.log('  └──────────────────────────────────────────────────┘\n');
}

// ---------- middleware ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true, fallthrough: false }));
app.use('/api', express.json({ limit: '5mb' }));
app.use('/api', loadUser);
// CSRF guard: browsers can't send this header cross-site without CORS approval.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'fetch') return res.status(403).json({ error: 'Bad request origin' });
  next();
});

const wrap = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) { next(e); }
};
const ip = (req) => req.ip || req.socket.remoteAddress || 'unknown';
const actor = (req) => req.user;

// ---------- helpers ----------
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const isUpload = (u) => u == null || u === '' || /^\/uploads\/[a-f0-9-]{36}\.(png|jpg|webp)$/.test(u);
const isUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:'; } catch { return false; } };
const teamName = (id) => (id === BYE ? 'BYE' : getTeam(id)?.name || 'TBD');

/** Validate a team payload from the staff editor or the public registration form. */
function cleanTeam(input, { isPublic, existingId }) {
  const s = getSettings();
  const name = str(input.name, 32);
  if (name.length < 2) throw new HttpError(400, 'Team name needs at least 2 characters');
  const clash = getTeams().find((t) => t.id !== existingId && t.status !== 'rejected' && t.name.toLowerCase() === name.toLowerCase());
  if (clash) throw new HttpError(409, 'Another team already uses this name');
  const tag = str(input.tag, 5).toUpperCase();
  if (!tag) throw new HttpError(400, 'Add a short team tag (1–5 characters)');
  const country = COUNTRY_CODES.includes(input.country) ? input.country : '';
  if (!isUpload(input.logo)) throw new HttpError(400, 'Invalid logo');
  const max = Math.max(1, s.maxPlayers | 0);
  const rosterIn = Array.isArray(input.roster) ? input.roster.slice(0, max) : [];
  const seen = new Set();
  const roster = [];
  for (const p of rosterIn) {
    const ign = str(p.ign, 24);
    if (!ign) continue;
    if (seen.has(ign.toLowerCase())) throw new HttpError(400, `Player "${ign}" is listed twice`);
    seen.add(ign.toLowerCase());
    if (!isUpload(p.photo)) throw new HttpError(400, 'Invalid player photo');
    roster.push({
      id: /^[a-z0-9]{6,16}$/.test(p.id || '') ? p.id : crypto.randomBytes(5).toString('hex'),
      ign, uid: str(p.uid, 24), discord: str(p.discord, 40), cls: CLASSES.includes(p.cls) ? p.cls : null,
      photo: p.photo || null, captain: !!p.captain, sub: !!p.sub,
    });
  }
  if (isPublic && roster.length < (s.minPlayers | 0)) throw new HttpError(400, `A team needs at least ${s.minPlayers} players`);
  const caps = roster.filter((p) => p.captain);
  if (roster.length && caps.length !== 1) {
    roster.forEach((p) => { p.captain = false; });
    (caps[0] ? roster.find((p) => p.id === caps[0].id) : roster[0]).captain = true;
  }
  const contact = { discord: str(input.contact?.discord, 40), email: str(input.contact?.email, 80), phone: str(input.contact?.phone, 24) };
  if (isPublic && !contact.discord && !contact.email && !contact.phone) throw new HttpError(400, 'Add a way for us to contact the captain');
  return { name, tag, country, logo: input.logo || null, roster, contact, notes: isPublic ? '' : str(input.notes, 500) };
}

function teamInLiveStage(id) {
  return getStages().some((st) => st.status !== 'setup' && st.seeding.includes(id));
}

// =====================================================================
// Public
// =====================================================================
app.get('/api/state', wrap(() => publicState(version)));

app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.write(`data: ${JSON.stringify({ v: version })}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

app.post('/api/upload', wrap((req) => {
  if (!req.user) {
    if (!getSettings().registrationOpen) throw new HttpError(403, 'Registration is closed');
    if (!rateLimit(`up:${ip(req)}`, 30, 3600_000)) throw new HttpError(429, 'Too many uploads, try again later');
  }
  return { url: saveImage(req.body?.data) };
}));

app.post('/api/register', wrap((req) => {
  const s = getSettings();
  if (!s.registrationOpen) throw new HttpError(403, 'Registration is closed');
  if (!rateLimit(`reg:${ip(req)}`, 5, 3600_000)) throw new HttpError(429, 'Too many registrations from this connection, try again later');
  if (!req.body?.agree) throw new HttpError(400, 'Please accept the rules');
  const t = cleanTeam(req.body, { isPublic: true });
  const ref = crypto.randomBytes(3).toString('hex').toUpperCase();
  const approved = getTeams().filter((x) => x.status === 'approved').length;
  const id = insertTeam({ ...t, status: 'pending', ref });
  audit(null, 'team.register', `${t.name} registered (ref ${ref})`);
  changed();
  return { id, ref, waitlist: approved >= (s.maxTeams | 0) };
}));

// =====================================================================
// Auth
// =====================================================================
app.get('/api/auth/me', wrap((req) => ({ user: publicUser(req.user), setupRequired: userCount() === 0 })));

app.post('/api/auth/setup', wrap((req, res) => {
  if (userCount() > 0) throw new HttpError(409, 'Setup is already done');
  if (!rateLimit(`setup:${ip(req)}`, 10, 600_000)) throw new HttpError(429, 'Too many attempts');
  const { code, username, password, displayName } = req.body || {};
  if (!setupCode || String(code || '').trim().toUpperCase() !== setupCode) throw new HttpError(403, 'Wrong setup code. It is printed in the server console.');
  const u = str(username, 32);
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(u)) throw new HttpError(400, 'Username: 3–32 letters, numbers, dots, dashes or underscores');
  if (String(password || '').length < 8) throw new HttpError(400, 'Password needs at least 8 characters');
  const info = db.prepare('INSERT INTO users (username, display_name, role, pass, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(u, str(displayName, 40) || u, 'admin', hashPassword(password), now());
  setupCode = null;
  createSession(res, req, Number(info.lastInsertRowid));
  audit({ username: u }, 'setup', 'First admin account created');
  return { ok: true };
}));

app.post('/api/auth/login', wrap((req, res) => {
  const { username, password } = req.body || {};
  if (!rateLimit(`login:${ip(req)}`, 10, 600_000)) throw new HttpError(429, 'Too many sign-in attempts. Wait 10 minutes.');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(str(username, 32));
  if (!u || !verifyPassword(String(password || ''), u.pass)) throw new HttpError(401, 'Wrong username or password');
  if (u.disabled) throw new HttpError(403, 'This account is disabled. Ask an admin.');
  createSession(res, req, u.id);
  audit(u, 'login');
  return { user: publicUser(u) };
}));

app.post('/api/auth/logout', wrap((req, res) => { destroySession(req, res); return { ok: true }; }));

app.post('/api/auth/password', requireStaff, wrap((req) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(String(current || ''), req.user.pass)) throw new HttpError(401, 'Current password is wrong');
  if (String(next || '').length < 8) throw new HttpError(400, 'New password needs at least 8 characters');
  db.prepare('UPDATE users SET pass = ?, must_change = 0 WHERE id = ?').run(hashPassword(next), req.user.id);
  audit(actor(req), 'password.change');
  return { ok: true };
}));

// =====================================================================
// Staff: teams
// =====================================================================
app.get('/api/staff/teams', requireStaff, wrap(() => ({ teams: getTeams() })));

app.post('/api/teams', requireStaff, wrap((req) => {
  assertNoRunningDraw();
  const t = cleanTeam(req.body || {}, { isPublic: false });
  const status = ['approved', 'pending'].includes(req.body.status) ? req.body.status : 'approved';
  const id = insertTeam({ ...t, status });
  syncStages();
  audit(actor(req), 'team.create', t.name);
  changed();
  return { id };
}));

app.put('/api/teams/:id', requireStaff, wrap((req) => {
  const cur = getTeam(Number(req.params.id));
  if (!cur) throw new HttpError(404, 'Team not found');
  const t = cleanTeam(req.body || {}, { isPublic: false, existingId: cur.id });
  updateTeam(cur.id, { ...t, status: cur.status });
  audit(actor(req), 'team.update', t.name);
  changed();
  return { ok: true };
}));

app.post('/api/teams/:id/status', requireStaff, wrap((req) => {
  const cur = getTeam(Number(req.params.id));
  if (!cur) throw new HttpError(404, 'Team not found');
  const status = req.body?.status;
  if (!['approved', 'pending', 'rejected', 'disqualified'].includes(status)) throw new HttpError(400, 'Unknown status');
  if (status !== cur.status) assertNoRunningDraw();
  if (teamInLiveStage(cur.id) && !['approved', 'disqualified'].includes(status)) {
    throw new HttpError(409, 'This team is in a stage that has started. Disqualify it instead.');
  }
  updateTeam(cur.id, { ...cur, status });
  syncStages();
  audit(actor(req), `team.${status}`, cur.name);
  changed();
  return { ok: true };
}));

app.delete('/api/teams/:id', requireStaff, wrap((req) => {
  const cur = getTeam(Number(req.params.id));
  if (!cur) throw new HttpError(404, 'Team not found');
  if (teamInLiveStage(cur.id)) throw new HttpError(409, 'This team is in a stage that has started. Disqualify it instead.');
  if (cur.status === 'approved') assertNoRunningDraw();
  deleteTeam(cur.id);
  syncStages();
  audit(actor(req), 'team.delete', cur.name);
  changed();
  return { ok: true };
}));

// =====================================================================
// Staff: format & stages
// =====================================================================
app.put('/api/format', requireStaff, wrap((req) => {
  assertNoRunningDraw();
  setFormat(req.body?.stages);
  kvSet('formatSet', true);
  audit(actor(req), 'format.update', (req.body.stages || []).map((s) => `${s.name} (${s.type})`).join(' → '));
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/seeding', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  if (st.status !== 'setup') throw new HttpError(409, 'Seeding is locked once a stage starts');
  if (st.draw?.status === 'running') throw new HttpError(409, 'The draw is in progress. Finish or reset it first.');
  const seeding = req.body?.seeding;
  if (!Array.isArray(seeding) || seeding.length !== st.size) throw new HttpError(400, `Seeding needs exactly ${st.size} entries`);
  const valid = new Set(getTeams().filter((t) => t.status === 'approved' || (st.idx > 0 && t.status !== 'rejected')).map((t) => t.id));
  const used = new Set();
  for (const t of seeding) {
    if (t == null) continue;
    if (!valid.has(t)) throw new HttpError(400, 'Unknown team in seeding');
    if (used.has(t)) throw new HttpError(400, 'A team is seeded twice');
    used.add(t);
  }
  st.seeding = seeding;
  if (Array.isArray(req.body.labels)) st.seedLabels = req.body.labels.slice(0, st.size).map((l) => (l ? str(l, 12) : null));
  resolveStage(st);
  saveStage(st);
  audit(actor(req), 'stage.seeding', st.name);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/pull', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  if (st.status !== 'setup') throw new HttpError(409, 'Seeding is locked once a stage starts');
  pullQualifiers(st, !!req.body?.force);
  audit(actor(req), 'stage.pull', st.name);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/start', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  startStage(st);
  audit(actor(req), 'stage.start', st.name);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/unstart', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  unstartStage(st);
  audit(actor(req), 'stage.unstart', st.name);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/clear', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  const next = getStages().find((s) => s.idx === st.idx + 1);
  if (next && next.status !== 'setup') throw new HttpError(409, `Move "${next.name}" back to setup first`);
  if (st.type === 'swiss') st.matches = st.matches.filter((m) => m.round === 1);
  for (const m of st.matches) { m.result = null; m.live = false; }
  st.rankOverride = {};
  resolveStage(st);
  saveStage(st);
  syncStages();
  audit(actor(req), 'stage.clear', st.name);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/swiss-next', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  if (st.type !== 'swiss' || st.status !== 'live') throw new HttpError(400, 'Not a running swiss stage');
  const out = swissNextRound(st);
  if (out.error) throw new HttpError(409, out.error);
  st.matches.push(...out.matches);
  resolveStage(st);
  saveStage(st);
  syncStages();
  audit(actor(req), 'swiss.next', `${st.name} round ${out.matches[0]?.round}`);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/rank-override', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  const g = Number(req.body?.group) || 0;
  st.rankOverride = st.rankOverride || {};
  if (Array.isArray(req.body?.order)) st.rankOverride[g] = req.body.order;
  else delete st.rankOverride[g];
  resolveStage(st);
  saveStage(st);
  syncStages();
  audit(actor(req), 'standings.override', `${st.name} ${st.groups?.[g]?.name || ''}`.trim());
  changed();
  return { ok: true };
}));

// ---------- live draw ----------
app.post('/api/stages/:id/draw/start', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  drawStart(st);
  audit(actor(req), 'draw.start', `${st.name}: ${st.size} teams`);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/draw/next', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  const { team, seed } = drawNext(st);
  audit(actor(req), 'draw.pick', `${st.name}: #${st.draw.picks.length} ${teamName(team)} → seed ${seed}`);
  changed();
  return { team, seed, left: st.draw.pool.length };
}));

app.post('/api/stages/:id/draw/undo', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  const last = drawUndo(st);
  audit(actor(req), 'draw.undo', `${st.name}: ${teamName(last.team)} returned to the pot`);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/draw/reset', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  drawReset(st);
  audit(actor(req), 'draw.reset', st.name);
  changed();
  return { ok: true };
}));

// ---------- matches ----------
app.patch('/api/stages/:id/matches/:mid', requireStaff, wrap((req) => {
  const st = findStage(req.params.id);
  const m = findMatch(st, req.params.mid);
  const b = req.body || {};
  const notes = [];
  if ('scheduledAt' in b) {
    if (b.scheduledAt && Number.isNaN(Date.parse(b.scheduledAt))) throw new HttpError(400, 'Invalid date');
    m.scheduledAt = b.scheduledAt ? new Date(b.scheduledAt).toISOString() : null;
    notes.push('time');
  }
  if ('stream' in b) {
    if (b.stream && !isUrl(b.stream)) throw new HttpError(400, 'Stream link must start with https://');
    m.stream = b.stream || null;
    notes.push('stream');
  }
  if ('bestOf' in b) { m.bestOf = [1, 3, 5, 7].includes(Number(b.bestOf)) ? Number(b.bestOf) : null; notes.push('best-of'); }
  if ('live' in b) {
    if (b.live && st.status !== 'live') throw new HttpError(409, 'Start the stage first');
    if (b.live && !['ready', 'live'].includes(m.status)) throw new HttpError(409, 'Both teams must be known before going live');
    m.live = !!b.live;
    notes.push(b.live ? 'live' : 'not live');
  }
  if ('veto' in b) {
    const maps = new Set(getSettings().maps.map((x) => x.id));
    m.veto = (Array.isArray(b.veto) ? b.veto : []).slice(0, 12).map((v) => ({
      team: v.team === 0 || v.team === 1 ? v.team : null,
      action: ['ban', 'pick', 'decider'].includes(v.action) ? v.action : 'ban',
      map: maps.has(v.map) ? v.map : null,
    }));
    notes.push('veto');
  }
  if ('slots' in b) {
    if (!['single_elim', 'double_elim'].includes(st.type)) throw new HttpError(400, 'Teams can only be swapped in elimination brackets');
    if (m.result) throw new HttpError(409, 'Reset this match before changing its teams');
    const ids = new Set(getTeams().map((t) => t.id));
    if (!Array.isArray(b.slots) || b.slots.length !== 2) throw new HttpError(400, 'Bad slots');
    b.slots.forEach((v, i) => {
      if (v == null) delete m.slots[i].override;
      else if (v === BYE || ids.has(v)) m.slots[i].override = v;
      else throw new HttpError(400, 'Unknown team');
    });
    notes.push('teams');
  }
  resolveStage(st);
  saveStage(st);
  audit(actor(req), 'match.edit', `${st.name} · M${m.num ?? m.id}: ${notes.join(', ')}`);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/matches/:mid/report', requireStaff, wrap((req, res) => {
  const st = findStage(req.params.id);
  const m = findMatch(st, req.params.mid);
  if (st.status !== 'live') throw new HttpError(409, 'Start the stage before reporting scores');
  if (!['ready', 'live', 'done'].includes(m.status)) throw new HttpError(409, 'Both teams must be known before reporting');
  const { result, error } = normaliseResult(req.body || {}, bestOfFor(st, m));
  if (error) throw new HttpError(400, error);
  const affected = downstream(st, m.id).filter((d) => d.result);
  const winnerChanged = m.status === 'done' && m.winner !== result.winner;
  if (winnerChanged && affected.length) {
    if (!req.body.cascade) {
      res.status(409).json({ error: 'Changing the winner also clears later results', needsCascade: true, affected: affected.map((d) => d.num ?? d.id) });
      return;
    }
    for (const d of affected) { d.result = null; d.live = false; }
  }
  m.result = result;
  m.live = false;
  resolveStage(st);
  saveStage(st);
  syncStages();
  const [a, b] = m.slots.map((s) => teamName(s.team));
  audit(actor(req), 'match.report', `${st.name} · M${m.num}: ${a} ${result.score[0]}–${result.score[1]} ${b}${result.forfeit != null ? ' (forfeit)' : ''}`);
  changed();
  return { ok: true };
}));

app.post('/api/stages/:id/matches/:mid/reset', requireStaff, wrap((req, res) => {
  const st = findStage(req.params.id);
  const m = findMatch(st, req.params.mid);
  const affected = downstream(st, m.id).filter((d) => d.result);
  if (affected.length && !req.body?.cascade) {
    res.status(409).json({ error: 'Later matches depend on this result', needsCascade: true, affected: affected.map((d) => d.num ?? d.id) });
    return;
  }
  clearResult(st, m.id, true);
  saveStage(st);
  syncStages();
  audit(actor(req), 'match.reset', `${st.name} · M${m.num ?? m.id}`);
  changed();
  return { ok: true };
}));

// =====================================================================
// Content (moderators + admins) & settings (admins)
// =====================================================================
app.put('/api/content', requireStaff, wrap((req) => {
  const patch = {};
  if (typeof req.body?.rules_en === 'string') patch.rules_en = req.body.rules_en.slice(0, 20000);
  if (typeof req.body?.rules_ar === 'string') patch.rules_ar = req.body.rules_ar.slice(0, 20000);
  if (req.body?.announcement) {
    const a = req.body.announcement;
    if (a.link && !isUrl(a.link)) throw new HttpError(400, 'Announcement link must start with https://');
    patch.announcement = { text_en: str(a.text_en, 200), text_ar: str(a.text_ar, 200), link: a.link || '' };
  }
  saveSettings(patch);
  audit(actor(req), 'content.update', Object.keys(patch).join(', '));
  changed();
  return { ok: true };
}));

app.get('/api/admin/settings', requireAdmin, wrap(() => ({ settings: getSettings(), defaults: DEFAULT_SETTINGS })));

app.put('/api/admin/settings', requireAdmin, wrap((req) => {
  const b = req.body || {};
  const patch = {};
  for (const k of SETTINGS_KEYS) if (k in b) patch[k] = b[k];
  for (const k of ['logo', 'heroImage']) if (k in patch && !isUpload(patch[k])) throw new HttpError(400, `Invalid ${k}`);
  for (const k of ['discordUrl', 'streamUrl', 'tiktokUrl', 'youtubeUrl', 'instagramUrl', 'facebookUrl']) if (patch[k] && !isUrl(patch[k])) throw new HttpError(400, 'Links must start with https://');
  for (const k of Object.keys(patch)) if (typeof DEFAULT_SETTINGS[k] === 'string' && typeof patch[k] === 'string') patch[k] = patch[k].slice(0, k.startsWith('rules') ? 20000 : 200);
  if ('maps' in patch) {
    if (!Array.isArray(patch.maps)) throw new HttpError(400, 'Bad map list');
    patch.maps = patch.maps.slice(0, 20).map((mp) => {
      if (!isUpload(mp.image)) throw new HttpError(400, 'Invalid map image');
      const name = str(mp.name, 32);
      return { id: str(mp.id, 40) || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, image: mp.image || null };
    }).filter((mp) => mp.name);
  }
  if ('prizes' in patch) {
    if (!Array.isArray(patch.prizes)) throw new HttpError(400, 'Bad prize list');
    patch.prizes = patch.prizes.slice(0, 12)
      .map((p) => ({ label_ar: str(p?.label_ar, 40), label_en: str(p?.label_en, 40), amount: str(p?.amount, 20) }))
      .filter((p) => (p.label_ar || p.label_en) && p.amount);
  }
  for (const k of ['maxTeams', 'minPlayers', 'maxPlayers', 'roundsToWin', 'minutesPerMap', 'parallelMatches']) {
    if (k in patch) patch[k] = Math.max(1, Math.min(k === 'maxTeams' ? 256 : 120, parseInt(patch[k], 10) || DEFAULT_SETTINGS[k]));
  }
  if ('registrationOpen' in patch) patch.registrationOpen = !!patch.registrationOpen;
  for (const k of ['startDate', 'endDate']) if (patch[k] && Number.isNaN(Date.parse(patch[k]))) throw new HttpError(400, 'Invalid date');
  saveSettings(patch);
  audit(actor(req), 'settings.update', Object.keys(patch).join(', '));
  changed();
  return { ok: true };
}));

// ---------- users ----------
app.get('/api/admin/users', requireAdmin, wrap(() => ({
  users: db.prepare('SELECT * FROM users ORDER BY role, username').all().map(publicUser),
})));

app.post('/api/admin/users', requireAdmin, wrap((req) => {
  const b = req.body || {};
  const username = str(b.username, 32);
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) throw new HttpError(400, 'Username: 3–32 letters, numbers, dots, dashes or underscores');
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'That username is taken');
  const role = b.role === 'admin' ? 'admin' : 'moderator';
  const pw = tempPassword();
  db.prepare('INSERT INTO users (username, display_name, role, pass, must_change, created_at) VALUES (?, ?, ?, ?, 1, ?)')
    .run(username, str(b.displayName, 40) || username, role, hashPassword(pw), now());
  audit(actor(req), 'user.create', `${username} (${role})`);
  return { tempPassword: pw };
}));

app.patch('/api/admin/users/:id', requireAdmin, wrap((req) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) throw new HttpError(404, 'User not found');
  const b = req.body || {};
  const role = b.role === 'admin' || b.role === 'moderator' ? b.role : u.role;
  const disabled = 'disabled' in b ? (b.disabled ? 1 : 0) : u.disabled;
  if (u.id === req.user.id && (role !== 'admin' || disabled)) throw new HttpError(409, "You can't demote or disable your own account");
  const losesAdmin = u.role === 'admin' && !u.disabled && (role !== 'admin' || disabled);
  if (losesAdmin && activeAdminCount() <= 1) throw new HttpError(409, 'There must always be at least one active admin');
  db.prepare('UPDATE users SET role = ?, disabled = ?, display_name = ? WHERE id = ?').run(role, disabled, str(b.displayName ?? u.display_name, 40) || u.username, u.id);
  if (disabled) destroyUserSessions(u.id);
  audit(actor(req), 'user.update', `${u.username}: ${role}${disabled ? ', disabled' : ''}`);
  return { ok: true };
}));

app.post('/api/admin/users/:id/reset-password', requireAdmin, wrap((req) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) throw new HttpError(404, 'User not found');
  const pw = tempPassword();
  db.prepare('UPDATE users SET pass = ?, must_change = 1 WHERE id = ?').run(hashPassword(pw), u.id);
  destroyUserSessions(u.id);
  audit(actor(req), 'user.reset-password', u.username);
  return { tempPassword: pw };
}));

app.delete('/api/admin/users/:id', requireAdmin, wrap((req) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) throw new HttpError(404, 'User not found');
  if (u.id === req.user.id) throw new HttpError(409, "You can't delete your own account");
  if (u.role === 'admin' && !u.disabled && activeAdminCount() <= 1) throw new HttpError(409, 'There must always be at least one active admin');
  db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  audit(actor(req), 'user.delete', u.username);
  return { ok: true };
}));

// ---------- audit & data ----------
app.get('/api/admin/audit', requireAdmin, wrap(() => ({ entries: getAudit(500) })));

app.get('/api/admin/export', requireAdmin, (req, res) => {
  const data = { app: 'arab-heroes-detonation', exportedAt: now(), settings: kvGet('settings', {}), teams: getTeams(), stages: getStages() };
  res.setHeader('Content-Disposition', `attachment; filename="tournament-backup-${now().slice(0, 10)}.json"`);
  res.json(data);
});

app.post('/api/admin/import', requireAdmin, wrap((req) => {
  const d = req.body || {};
  if (d.app !== 'arab-heroes-detonation' || !Array.isArray(d.teams) || !Array.isArray(d.stages)) throw new HttpError(400, 'This is not a backup file from this site');
  tx(() => {
    db.exec('DELETE FROM teams; DELETE FROM stages;');
    kvSet('settings', d.settings || {});
    for (const t of d.teams) {
      db.prepare(`INSERT INTO teams (id, name, tag, country, logo, status, roster, contact, notes, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(t.id, t.name, t.tag || '', t.country || '', t.logo || null, t.status || 'approved', JSON.stringify(t.roster || []), JSON.stringify(t.contact || {}), t.notes || '', t.ref || null, t.createdAt || now());
    }
    for (const s of d.stages) {
      const { id, idx, ...rest } = s;
      db.prepare('INSERT INTO stages (id, idx, data) VALUES (?, ?, ?)').run(id, idx, JSON.stringify(rest));
    }
    kvSet('formatSet', d.stages.length > 0);
  });
  syncStages();
  audit(actor(req), 'data.import', `${d.teams.length} teams, ${d.stages.length} stages`);
  changed();
  return { ok: true };
}));

app.post('/api/admin/reset', requireAdmin, wrap((req) => {
  const scope = req.body?.scope;
  if (scope === 'results') {
    for (const st of getStages()) {
      if (st.type === 'swiss') st.matches = st.matches.filter((m) => m.round === 1);
      for (const m of st.matches) { m.result = null; m.live = false; }
      st.status = 'setup';
      st.rankOverride = {};
      st.pulled = false;
      saveStage(st);
    }
    syncStages();
  } else if (scope === 'everything') {
    tx(() => {
      db.exec('DELETE FROM teams; DELETE FROM stages;');
      kvSet('settings', {});
      kvSet('formatSet', false);
    });
  } else throw new HttpError(400, 'Unknown reset');
  audit(actor(req), 'data.reset', scope);
  changed();
  return { ok: true };
}));

// =====================================================================
// Admin: Google Sheets sync (Tournament Teams tab → teams and rosters)
// =====================================================================
app.get('/api/admin/sheet-sync', requireAdmin, wrap(() => ({ config: sheetConfig(), last: kvGet('sheetSync', null) })));

let syncing = false;
app.post('/api/admin/sheet-sync', requireAdmin, async (req, res, next) => {
  if (syncing) return res.status(409).json({ error: 'A refresh is already running. Wait for it to finish.' });
  syncing = true;
  const at = now();
  const fail = (status, message, extra = {}) => {
    const last = { ok: false, at, by: req.user.username, error: message };
    kvSet('sheetSync', last);
    audit(actor(req), 'sheet.sync.failed', message);
    res.status(status).json({ error: message, last, ...extra });
  };
  try {
    assertNoRunningDraw();
    const values = await fetchSheetValues();
    const parsed = parseTeamsSheet(values);
    if (!parsed.teams.length) return fail(422, 'No teams were found in the Tournament Teams tab. Check that the tab still has the “User Type / Game ID / Player Name / Discord Username” blocks. Nothing was changed.');
    const current = getTeams();
    const locked = new Set(getStages().filter((st) => st.status !== 'setup').flatMap((st) => st.seeding));
    const plan = planSync({ current, sheet: parsed.teams, links: kvGet('sheetTeamLinks', {}), lockedTeamIds: locked });
    const active = current.filter((x) => ['approved', 'pending'].includes(x.status)).length;
    if (plan.summary.teamsRemoved > 0 && plan.summary.teamsRemoved * 2 > active && !req.body?.confirmRemovals) {
      syncing = false;
      return res.status(409).json({
        error: `This refresh would remove ${plan.summary.teamsRemoved} of ${active} teams because they are not in the spreadsheet. Nothing was changed.`,
        needsConfirm: true, summary: plan.summary,
      });
    }
    tx(() => {
      for (const u of plan.updates) updateTeam(u.id, { ...getTeam(u.id), roster: u.roster, status: u.status });
      for (const c of plan.creates) {
        const id = insertTeam({ name: c.name, tag: c.tag, roster: c.roster, status: 'approved', notes: 'Added from the tournament spreadsheet' });
        plan.links[c.key] = id;
      }
      kvSet('sheetTeamLinks', plan.links);
    });
    syncStages();
    const warnings = [...parsed.warnings, ...plan.warnings];
    const last = { ok: true, at, by: req.user.username, ...plan.summary, warnings };
    kvSet('sheetSync', last);
    const s = plan.summary;
    audit(actor(req), 'sheet.sync', `${s.teamsUpdated} teams updated, ${s.teamsAdded} added, ${s.teamsRemoved} removed; players ${s.playersAdded} added, ${s.playersUpdated} updated, ${s.playersRemoved} removed`);
    changed();
    res.json({ last });
  } catch (e) {
    if (e instanceof SheetError) return fail(502, e.message);
    if (e instanceof HttpError) return fail(e.status, e.message);
    console.error(e);
    return fail(500, 'The refresh failed because of an error on the server. Nothing was changed.');
  } finally {
    syncing = false;
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- errors ----------
app.use((err, req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.data || {}) });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Upload is too large' });
  if (err?.status === 404 && req.path.startsWith('/uploads')) return res.status(404).end();
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

// ---------- UI ----------
if (DEV) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa', root: ROOT });
  app.use(vite.middlewares);
} else {
  const dist = path.join(ROOT, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('No build found. Run "npm run build" first (or "npm run dev" while developing).');
    process.exit(1);
  }
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const seeded = seedFromStatic();
if (seeded) console.log(`  First start: copied ${seeded} from static-site/state.json into the database.`);
syncStages();
app.listen(PORT, () => {
  console.log(`\n  Tournament site running at http://localhost:${PORT}  ${DEV ? '(dev mode)' : ''}`);
  ensureSetupCode();
});
