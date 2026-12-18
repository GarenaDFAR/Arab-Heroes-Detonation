// Google Sheets → teams and rosters.
//
// The "Tournament Teams" tab is the source of truth for team registrations. Its layout is a grid of team blocks,
// two side by side, each like this:
//
//              [TRUE/FALSE]                       ← ignored
//              GF(SAO)                            ← team name (in the column of "User Type" or the one after it)
//   User Type          Game ID   Player Name  Discord Username
//   Leader ID          3619…     SAO丨Erwin    f.f.m
//   Player ID 1 … 4
//   Substitute Player 1 … 2
//
// Credentials stay on the server: a Google service account, read from GOOGLE_SERVICE_ACCOUNT_JSON (the key file's
// contents) or GOOGLE_SERVICE_ACCOUNT_FILE (a path to it). The spreadsheet must be shared with the service account's
// email address (Viewer is enough). SHEET_VALUES_FILE, if set, reads the values from a local JSON file instead (for
// development and tests only).
import crypto from 'node:crypto';
import fs from 'node:fs';

// The spreadsheet ID is set on the server (not in this public repository).
export const SHEET_ID = (process.env.SHEET_ID || '').trim();
export const SHEET_TAB = process.env.SHEET_TAB || 'Tournament Teams';
const SHEET_GID = process.env.SHEET_GID || '';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const TIMEOUT_MS = 20_000;

export class SheetError extends Error {}

// ---------------------------------------------------------------- credentials
function readServiceAccount() {
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw && process.env.GOOGLE_SERVICE_ACCOUNT_FILE) {
    try { raw = fs.readFileSync(process.env.GOOGLE_SERVICE_ACCOUNT_FILE, 'utf8'); } catch {
      throw new SheetError('The Google key file set in GOOGLE_SERVICE_ACCOUNT_FILE could not be read on the server.');
    }
  }
  if (!raw) return null;
  let key;
  try { key = JSON.parse(raw); } catch { throw new SheetError('The Google service account key on the server is not valid JSON.'); }
  if (!key.client_email || !key.private_key) throw new SheetError('The Google service account key is missing client_email or private_key.');
  return key;
}

/** What the admin page may know about the setup. Never includes the key itself. */
export function sheetConfig() {
  if (process.env.SHEET_VALUES_FILE) return { configured: true, mode: 'file', sheetId: SHEET_ID, tab: SHEET_TAB };
  try {
    const key = readServiceAccount();
    if (key && !SHEET_ID) return { configured: false, serviceAccount: key.client_email, error: 'The spreadsheet ID is not set on the server yet. Add SHEET_ID and restart it.', tab: SHEET_TAB };
    return { configured: !!key, serviceAccount: key?.client_email || null, sheetId: SHEET_ID, tab: SHEET_TAB };
  } catch (e) {
    return { configured: false, error: e.message, sheetId: SHEET_ID, tab: SHEET_TAB };
  }
}

let cachedToken = null;
async function accessToken(key) {
  if (cachedToken && cachedToken.email === key.client_email && cachedToken.exp > Date.now() + 60_000) return cachedToken.token;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const aud = key.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope: SCOPE, aud, iat, exp: iat + 3600 })}`;
  let sig;
  try { sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), key.private_key).toString('base64url'); } catch {
    throw new SheetError('The private key in the Google service account key could not be used.');
  }
  const res = await call(aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  if (!res.ok) throw new SheetError(`Google refused the service account sign-in (${res.status}). Check that the key is current and not deleted.`);
  const j = await res.json();
  cachedToken = { email: key.client_email, token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedToken.token;
}

async function call(url, opts = {}) {
  try {
    return await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e?.name === 'TimeoutError') throw new SheetError('Google Sheets did not answer in time. Try again in a minute.');
    throw new SheetError('The server could not connect to Google Sheets. Check the server’s internet connection and try again.');
  }
}

/** Read the raw cell values of the Tournament Teams tab (rows of strings). */
export async function fetchSheetValues() {
  if (process.env.SHEET_VALUES_FILE) {
    const j = JSON.parse(fs.readFileSync(process.env.SHEET_VALUES_FILE, 'utf8'));
    return Array.isArray(j) ? j : j.values || [];
  }
  const key = readServiceAccount();
  if (!key) throw new SheetError('Google Sheets is not connected yet. Add the service account key to the server (GOOGLE_SERVICE_ACCOUNT_JSON) and restart it.');
  if (!SHEET_ID) throw new SheetError('The spreadsheet ID is not set on the server yet. Add SHEET_ID and restart it.');
  const token = await accessToken(key);
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(SHEET_ID)}`;
  const explain = (status) => {
    if (status === 403) return `The service account has no access to the spreadsheet. Share the spreadsheet with ${key.client_email} (Viewer is enough).`;
    if (status === 404) return 'The spreadsheet was not found. Check the spreadsheet ID on the server (SHEET_ID).';
    if (status === 429) return 'Google Sheets is limiting requests right now. Wait a minute and try again.';
    return `Google Sheets answered with an error (${status}). Try again later.`;
  };

  const meta = await call(`${base}?fields=sheets.properties(title,sheetId)`, auth);
  if (!meta.ok) throw new SheetError(explain(meta.status));
  const sheets = ((await meta.json()).sheets || []).map((s) => s.properties);
  // Tab titles can carry stray spaces or line breaks ("Tournament Teams\n"), so compare them trimmed.
  const tab = sheets.find((p) => p.title.trim().toLowerCase() === SHEET_TAB.trim().toLowerCase())
    || (SHEET_GID ? sheets.find((p) => String(p.sheetId) === String(SHEET_GID)) : null);
  if (!tab) throw new SheetError(`The spreadsheet has no tab called “${SHEET_TAB}”.`);
  const range = `'${tab.title.replace(/'/g, "''")}'!A1:Z2000`;
  const res = await call(`${base}/values/${encodeURIComponent(range)}?majorDimension=ROWS`, auth);
  if (!res.ok) throw new SheetError(explain(res.status));
  return (await res.json()).values || [];
}

// ---------------------------------------------------------------- parsing
const cell = (row, c) => String(row?.[c] ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const SLOT = /^(leader id|player id \d+|substitute player \d+)$/i;
const NOT_A_NAME = /^(true|false|whatsapp|user type)$/i;
// Cells above a block can hold a logo link ("https://drive…" or "RKG (https://drive…)"): keep only the name.
const withoutLinks = (s) => s.replace(/\(?\s*https?:\/\/[^\s)]*\s*\)?/gi, ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
const MAX_IGN = 24;

/** Split the Discord column into a username, dropping phone numbers that were typed there by mistake. */
function cleanDiscord(raw, where, warn) {
  let v = cell([raw], 0);
  if (!v) return '';
  if (/\+\s?\d/.test(v)) {
    const kept = v.split(/[/|,]/).map((x) => x.trim()).filter((x) => x && !/\+\s?\d/.test(x));
    warn(`${where}: the Discord column holds a phone number. It was not imported; put only the Discord username there.`);
    v = kept[0] || '';
  }
  v = v.replace(/^@+/, '');
  if (v && !/^[a-z0-9_.]{2,32}$/i.test(v)) warn(`${where}: the Discord username does not look valid (only letters, numbers, _ and . are allowed, no spaces).`);
  return v.slice(0, 40);
}

/** Find every team block in the tab. Returns { teams: [{ name, players: [{ gameId, ign, discord, captain, sub }] }], warnings }. */
export function parseTeamsSheet(values) {
  const rows = Array.isArray(values) ? values : [];
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const teams = [];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < (rows[r]?.length || 0); c++) {
      if (cell(rows[r], c).toLowerCase() !== 'user type' || cell(rows[r], c + 1).toLowerCase() !== 'game id') continue;
      // Team name: the nearest cell above the header, in this column or the next one.
      let name = '';
      for (let up = r - 1; up >= Math.max(0, r - 4) && !name; up--) {
        if (SLOT.test(cell(rows[up], c))) break; // reached the block above
        for (const cc of [c + 1, c]) {
          const v = withoutLinks(cell(rows[up], cc));
          if (v && !NOT_A_NAME.test(v)) { name = v; break; }
        }
      }
      const players = [];
      for (let k = r + 1; k < rows.length && SLOT.test(cell(rows[k], c)); k++) {
        const slot = cell(rows[k], c);
        const gameId = cell(rows[k], c + 1).replace(/\s/g, '');
        let ign = cell(rows[k], c + 2);
        if (!gameId && !ign) continue; // empty slot
        const where = `${name || 'Unnamed team'} · ${slot}${ign ? ` (${ign})` : ''}`;
        if (!ign) { warn(`${where}: has a Game ID but no player name, so it was skipped.`); continue; }
        if (!gameId) warn(`${where}: has no Game ID.`);
        else if (!/^\d{6,24}$/.test(gameId)) warn(`${where}: the Game ID is not a number of 6–24 digits.`);
        if (ign.length > MAX_IGN) { warn(`${where}: the player name is longer than ${MAX_IGN} characters and was shortened.`); ign = ign.slice(0, MAX_IGN); }
        players.push({
          gameId: gameId.slice(0, 24), ign, discord: cleanDiscord(rows[k][c + 3], where, warn),
          captain: /^leader/i.test(slot), sub: /^substitute/i.test(slot),
        });
      }
      if (!players.length) continue; // an empty template block
      if (!name) { warn(`A team block at row ${r + 1} has players but no team name, so it was skipped.`); continue; }
      teams.push({ name: name.slice(0, 32), players });
    }
  }
  // Duplicates inside the sheet itself.
  const seenTeams = new Map();
  for (const t of teams) {
    const k = normFull(t.name);
    if (seenTeams.has(k)) warn(`The team “${t.name}” appears twice in the spreadsheet. Only the first one was used.`);
    else seenTeams.set(k, t);
  }
  const byId = new Map();
  for (const t of seenTeams.values()) {
    for (const p of t.players) {
      if (!p.gameId) continue;
      const prev = byId.get(p.gameId);
      if (prev) warn(`The same Game ID is used twice: “${prev.p.ign}” (${prev.t.name}) and “${p.ign}” (${t.name}).`);
      else byId.set(p.gameId, { t, p });
    }
  }
  const byDiscord = new Map();
  for (const t of seenTeams.values()) {
    for (const p of t.players) {
      if (!p.discord) continue;
      const k = p.discord.toLowerCase();
      const prev = byDiscord.get(k);
      if (prev) warn(`The same Discord username is used twice: “${prev.p.ign}” (${prev.t.name}) and “${p.ign}” (${t.name}).`);
      else byDiscord.set(k, { t, p });
    }
  }
  return { teams: [...seenTeams.values()], warnings };
}

// ---------------------------------------------------------------- matching
export const normFull = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const normAscii = (s) => normFull(s).replace(/[^a-z0-9]/g, '');
const inner = (s) => /\(([^)]+)\)/.exec(String(s || ''))?.[1] || '';

function tagFrom(name) {
  const words = name.normalize('NFKC').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const tag = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] || '');
  return (tag || 'TEAM').toUpperCase().slice(0, 5);
}

/**
 * Work out what a sync changes, without writing anything.
 *   current: every team in the database, with rosters (players: { id, ign, uid, discord, photo, cls, captain, sub })
 *   sheet: parseTeamsSheet(...).teams
 *   links: { [normFull(sheet team name)]: teamId } from earlier syncs
 *   lockedTeamIds: teams in a stage that has started (they can't be removed)
 * Returns { updates: [{ id, roster, status }], creates: [{ name, tag, roster }], links, summary, warnings }.
 */
export function planSync({ current, sheet, links = {}, lockedTeamIds = new Set(), newId = () => crypto.randomBytes(5).toString('hex') }) {
  const warnings = [];
  const teams = current.map((t) => ({ ...t, roster: (t.roster || []).map((p) => ({ ...p })) }));
  const byId = new Map(teams.map((t) => [t.id, t]));
  const taken = new Set();
  const match = new Map(); // sheet team → existing team

  const passes = [
    (st) => { const id = links[normFull(st.name)]; return byId.has(id) ? [byId.get(id)] : []; },
    (st) => teams.filter((t) => normFull(t.name) === normFull(st.name)),
    (st) => (normAscii(st.name).length >= 2 ? teams.filter((t) => normAscii(t.name) === normAscii(st.name)) : []),
    (st) => {
      const k = inner(st.name);
      return k ? teams.filter((t) => normFull(t.name) === normFull(k) || (normAscii(k).length >= 2 && normAscii(t.name) === normAscii(k))) : [];
    },
  ];
  for (const pass of passes) {
    for (const st of sheet) {
      if (match.has(st)) continue;
      const found = pass(st).filter((t) => !taken.has(t.id));
      // Prefer a team that is still in the tournament over a rejected one with the same name.
      const pick = found.find((t) => t.status !== 'rejected') || found[0];
      if (pick) { match.set(st, pick); taken.add(pick.id); }
    }
  }

  // Every existing player, to find them again by Game ID first, then by name.
  const pool = [];
  for (const t of teams) for (const p of t.roster) pool.push({ team: t, p, used: false });
  const byUid = new Map();
  for (const e of pool) if (e.p.uid) (byUid.get(e.p.uid) || byUid.set(e.p.uid, []).get(e.p.uid)).push(e);
  const ignKey = (s) => normFull(s);

  const summary = { teamsInSheet: sheet.length, teamsUpdated: 0, teamsAdded: 0, teamsRemoved: 0, playersAdded: 0, playersUpdated: 0, playersRemoved: 0, playersMoved: 0 };
  const newRosters = new Map(); // sheet team → roster
  // First pass by Game ID for every team, so a player who changed teams is found before name matching guesses.
  const found = new Map(); // sheet player → pool entry
  for (const st of sheet) {
    for (const sp of st.players) {
      if (!sp.gameId) continue;
      const e = (byUid.get(sp.gameId) || []).find((x) => !x.used);
      if (e) { e.used = true; found.set(sp, e); }
    }
  }
  for (const st of sheet) {
    const team = match.get(st);
    for (const sp of st.players) {
      if (found.has(sp)) continue;
      const k = ignKey(sp.ign);
      // Same team, same name, and no different Game ID on record.
      let e = team && pool.find((x) => !x.used && x.team === team && ignKey(x.p.ign) === k && (!x.p.uid || !sp.gameId || x.p.uid === sp.gameId));
      if (!e) {
        const others = pool.filter((x) => !x.used && ignKey(x.p.ign) === k && !x.p.uid);
        if (others.length === 1) e = others[0];
      }
      if (e) { e.used = true; found.set(sp, e); }
    }
  }
  for (const st of sheet) {
    const team = match.get(st);
    const roster = [];
    const seenIgn = new Set();
    for (const sp of st.players) {
      let ign = sp.ign;
      if (seenIgn.has(ign.toLowerCase())) {
        warnings.push(`${st.name}: two players are called “${ign}”. The second one is shown as “${ign} (2)”.`);
        ign = `${ign.slice(0, MAX_IGN - 4)} (2)`;
      }
      seenIgn.add(ign.toLowerCase());
      const e = found.get(sp);
      const next = { ...(e ? e.p : { id: newId(), photo: null, cls: null }), ign, uid: sp.gameId, discord: sp.discord, captain: sp.captain, sub: sp.sub };
      if (!e) summary.playersAdded++;
      else {
        const moved = e.team !== team;
        if (moved) summary.playersMoved++;
        const p = e.p;
        if (moved || p.ign !== next.ign || (p.uid || '') !== next.uid || (p.discord || '') !== next.discord || !!p.captain !== next.captain || !!p.sub !== next.sub) summary.playersUpdated++;
      }
      roster.push(next);
    }
    if (roster.length && !roster.some((p) => p.captain)) roster[0].captain = true;
    newRosters.set(st, roster);
  }
  summary.playersRemoved = pool.filter((e) => !e.used && e.team.status !== 'rejected').length;

  const updates = [];
  const creates = [];
  const nextLinks = {};
  const canon = (r) => r.map((p) => [p.id, p.ign, p.uid || '', p.discord || '', p.photo || null, p.cls || null, !!p.captain, !!p.sub]);
  const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
  for (const st of sheet) {
    const team = match.get(st);
    const roster = newRosters.get(st);
    if (team) {
      nextLinks[normFull(st.name)] = team.id;
      const status = team.status === 'rejected' ? 'approved' : team.status;
      if (!same(team.roster, roster) || status !== team.status) {
        updates.push({ id: team.id, roster, status });
        summary.teamsUpdated++;
      }
    } else {
      creates.push({ key: normFull(st.name), name: st.name, tag: tagFrom(st.name), roster });
      summary.teamsAdded++;
    }
  }
  // Teams no longer in the spreadsheet.
  const matched = new Set([...match.values()].map((t) => t.id));
  for (const t of teams) {
    if (matched.has(t.id) || !['approved', 'pending'].includes(t.status)) continue;
    if (lockedTeamIds.has(t.id)) {
      warnings.push(`“${t.name}” is no longer in the spreadsheet but is in a stage that has started, so it was kept. Disqualify it on the Teams page if it has left.`);
      continue;
    }
    const roster = t.roster;
    const u = updates.find((x) => x.id === t.id);
    if (u) u.status = 'rejected';
    else updates.push({ id: t.id, roster, status: 'rejected' });
    summary.teamsRemoved++;
  }
  return { updates, creates, links: nextLinks, summary, warnings };
}
