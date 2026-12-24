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
  const tabs = await fetchTabs([(title) => title.trim().toLowerCase() === SHEET_TAB.trim().toLowerCase()]);
  if (!tabs[0]) throw new SheetError(`The spreadsheet has no tab called “${SHEET_TAB}”.`);
  return tabs[0];
}

/** Read the "Matches Times" tab (match times), or null when the spreadsheet has no such tab. */
export async function fetchMatchTimesValues() {
  if (process.env.SHEET_VALUES_FILE) {
    const f = process.env.SHEET_TIMES_FILE;
    return f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  }
  const isTimes = (title) => /match/i.test(title) && /time|schedul/i.test(title);
  return (await fetchTabs([isTimes]))[0];
}

/** Values of the first tab matching each test (null where none matches). Tab titles may carry stray spaces. */
async function fetchTabs(tests, { render = 'FORMATTED_VALUE' } = {}) {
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
  const out = [];
  for (const test of tests) {
    const tab = sheets.find((p) => test(p.title, p.sheetId)) || (test === tests[0] && SHEET_GID ? sheets.find((p) => String(p.sheetId) === String(SHEET_GID)) : null);
    if (!tab) { out.push(null); continue; }
    const range = `'${tab.title.replace(/'/g, "''")}'!A1:Z2000`;
    // FORMATTED_VALUE: times come back exactly as written in the sheet ("21:00").
    const res = await call(`${base}/values/${encodeURIComponent(range)}?majorDimension=ROWS&valueRenderOption=${render}&dateTimeRenderOption=SERIAL_NUMBER`, auth);
    if (!res.ok) throw new SheetError(explain(res.status));
    out.push((await res.json()).values || []);
  }
  return out;
}

// ---------------------------------------------------------------- match times
/**
 * Rows of the "Matches Times" tab: a round title row ("التمهيدي preliminary", optionally with a date such as 12/20),
 * a "Time | Match" header, then "21:00 | SAO vs GFA (M1)". Returns [{ time: '21:00' | '', date: {m, d} | null,
 * num: 1 | null, a: 'SAO', b: 'GFA', round: 'title' }] and warnings.
 */
export function parseMatchTimes(values) {
  const rows = Array.isArray(values) ? values : [];
  const warnings = [];
  const out = [];
  let round = '';
  let roundDate = null;
  const dateIn = (s) => {
    const m = /(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?/.exec(s);
    if (!m) return null;
    let [a, b] = [Number(m[1]), Number(m[2])];
    // "12/20" (month/day) as written in the sheet; "20/12" also works.
    const [mo, d] = a > 12 ? [b, a] : b > 12 ? [a, b] : [a, b];
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? { m: mo, d } : null;
  };
  for (const r of rows) {
    const c = (i) => String(r?.[i] ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
    const cells = (r || []).map((_, i) => c(i)).filter(Boolean);
    if (!cells.length) continue;
    const timeCell = cells.find((x) => /^\d{1,2}[:.]\d{2}(\s*(am|pm|ص|م|صباحا|مساءا?ً?))?$/i.test(x));
    const matchCell = cells.find((x) => /\s(vs\.?|ضد|v)\s/i.test(` ${x} `));
    if (/^time$/i.test(cells[0]) || (cells.length >= 2 && /^match$/i.test(cells[1]))) continue; // header
    if (!matchCell) {
      if (cells.length === 1 || !timeCell) { round = cells.join(' '); roundDate = dateIn(round); }
      continue;
    }
    const num = Number(/\(\s*M\s*(\d+)\s*\)/i.exec(matchCell)?.[1]) || null;
    const [a, b] = matchCell.replace(/\(\s*M\s*\d+\s*\)/i, '').split(/\s+(?:vs\.?|ضد|v)\s+/i).map((x) => x.trim());
    let time = '';
    if (timeCell) {
      const t = /^(\d{1,2})[:.](\d{2})\s*(am|pm|ص|م|صباحا|مساءا?ً?)?$/i.exec(timeCell);
      let h = Number(t[1]);
      const pm = /pm|م|مساء/i.test(t[3] || ''), am = /am|ص|صباح/i.test(t[3] || '');
      if (pm && h < 12) h += 12;
      if (am && h === 12) h = 0;
      if (h > 23 || Number(t[2]) > 59) { warnings.push(`“${timeCell}” for ${matchCell} is not a valid time.`); continue; }
      time = `${String(h).padStart(2, '0')}:${t[2]}`;
    }
    const rowDate = cells.map(dateIn).find(Boolean) || null;
    out.push({ time, date: rowDate || roundDate, num, a, b, round, text: matchCell });
  }
  return { rows: out, warnings };
}

// ---------------------------------------------------------------- parsing
const cell = (row, c) => String(row?.[c] ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const SLOT = /^(leader id|player id \d+|substitute player \d+)$/i;
const NOT_A_NAME = /^(true|false|whatsapp|user type)$/i;
// Cells above a block can hold a logo link ("https://drive…" or "RKG (https://drive…)"): keep only the name.
const withoutLinks = (s) => s.replace(/\(?\s*https?:\/\/[^\s)]*\s*\)?/gi, ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
const MAX_IGN = 24;
// Team names in the sheet can carry decoration: "Team SAO ✅", "Team No". Keep the name itself.
export const cleanTeamName = (s) => String(s || '')
  .replace(/[\p{Extended_Pictographic}\u2705\u2714\u2611\u274C\u274E\uFE0F\u200D]/gu, ' ')
  .replace(/^\s*team\s+/i, '')
  .replace(/\s+/g, ' ').trim();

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
      teams.push({ name: (cleanTeamName(name) || name).slice(0, 32), players });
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

/** The UTC instant of a wall-clock time in a time zone (e.g. 21:00 on 19 Dec in Asia/Riyadh → 18:00Z). */
export function zonedIso(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (shown - guess)).toISOString();
}

/**
 * Put the times of the "Matches Times" tab on the first stage's matches. A row finds its match by number (M1…), else
 * by its two teams. Without a date in the sheet, the day comes from the match's round (roundDates: { 1: {m, d}, … }).
 * Times are kept as written: they are stored in the tournament time zone and the site shows them in that zone.
 * Matches missing from the tab keep their time. Returns { stages, updated, cleared, warnings }.
 */
export function applyMatchTimes(stages, teams, rows, { tz, year, roundDates }) {
  const warnings = [];
  const out = JSON.parse(JSON.stringify(stages));
  const st = out[0];
  if (!st) return { stages: out, updated: 0, cleared: 0, warnings };
  const nameOf = new Map(teams.map((t) => [t.id, t.name]));
  const key = (n) => normFull(String(n).replace(/\([^)]*\)/g, ' ')) || normFull(n);
  let updated = 0, cleared = 0;
  for (const r of rows) {
    let m = r.num ? st.matches.find((x) => x.num === r.num) : null;
    if (!m) {
      const want = [key(r.a), key(r.b)].sort().join('|');
      m = st.matches.find((x) => x.slots.every((s) => nameOf.has(s.team)) && x.slots.map((s) => key(nameOf.get(s.team))).sort().join('|') === want);
    }
    if (!m) { warnings.push(`Match times: “${r.text}” is not a match in the bracket.`); continue; }
    if (r.num && r.a && r.b && m.slots.every((s) => nameOf.has(s.team))) {
      const inBracket = m.slots.map((s) => key(nameOf.get(s.team))).sort().join('|');
      const inSheet = [key(r.a), key(r.b)].sort().join('|');
      const loose = (x) => x.split('|').map((n) => n.replace(/[^a-z0-9]/g, '')).join('|');
      if (inBracket !== inSheet && loose(inBracket) !== loose(inSheet)) warnings.push(`Match times: M${r.num} is ${m.slots.map((s) => teams.find((t) => t.id === s.team)?.name).join(' vs ')} in the bracket, but “${r.text}” in the sheet. The time was set on M${r.num}.`);
    }
    let next = null;
    if (r.time) {
      const day = r.date || (m.bracket === '3P' ? roundDates.final : roundDates[m.round]);
      if (!day) { warnings.push(`Match times: no date for ${r.text}. Add the date to the round title, for example 12/20.`); continue; }
      const [h, mi] = r.time.split(':').map(Number);
      next = zonedIso(year, day.m, day.d, h, mi, tz);
    }
    if ((m.scheduledAt || null) !== next) { m.scheduledAt = next; if (next) updated++; else cleared++; }
  }
  return { stages: out, updated, cleared, warnings };
}

// ---------------------------------------------------------------- results
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7, أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12 };
/** "21:00", "9:00 PM", "9:00 مساءً" → "21:00"; '' when empty; null when not a time. */
export function parseClock(s) {
  const v = String(s || '').trim();
  if (!v) return '';
  const t = /^(\d{1,2})[:.](\d{2})\s*(am|pm|ص|م|صباحا|صباحاً|مساءا|مساءً|مساء)?$/i.exec(v);
  if (!t) return null;
  let h = Number(t[1]);
  const suf = t[3] || '';
  if (/pm|م|مساء/i.test(suf) && h < 12) h += 12;
  if (/am|ص|صباح/i.test(suf) && h === 12) h = 0;
  return h > 23 || Number(t[2]) > 59 ? null : `${String(h).padStart(2, '0')}:${t[2]}`;
}
/** "Dec 19", "19 Dec", "19 ديسمبر", "12/19", "19/12" → { m, d } (or null). */
export function parseDay(s) {
  const v = String(s || '').trim().toLowerCase();
  if (!v) return null;
  let m = /([a-z\u0600-\u06ff]+)\.?\s*(\d{1,2})/i.exec(v) || null;
  if (m && MONTHS[m[1].slice(0, 3)] && !/[\u0600-\u06ff]/.test(m[1])) return { m: MONTHS[m[1].slice(0, 3)], d: Number(m[2]) };
  m = /(\d{1,2})\s*([a-z\u0600-\u06ff]+)/i.exec(v);
  if (m) { const k = /[\u0600-\u06ff]/.test(m[2]) ? m[2] : m[2].slice(0, 3); if (MONTHS[k]) return { m: MONTHS[k], d: Number(m[1]) }; }
  m = /(\d{1,2})\s*[/.-]\s*(\d{1,2})/.exec(v);
  if (m) { const [a, b] = [Number(m[1]), Number(m[2])]; const [mo, d] = a > 12 ? [b, a] : [a, b]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return { m: mo, d }; }
  return null;
}
/** Read the matches tab ("Tournament Matchs", formerly "Results"), or null when there is none. */
export async function fetchResultsValues() {
  if (process.env.SHEET_VALUES_FILE) {
    const f = process.env.SHEET_RESULTS_FILE;
    return f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  }
  // The tab was renamed (Results → Tournament Matchs), so it is found by its id first, else by a likely name.
  const id = process.env.SHEET_MATCHES_GID || '545570424';
  const [byId] = await fetchTabs([(_title, sheetId) => String(sheetId) === String(id)]);
  if (byId) return byId;
  return (await fetchTabs([(title) => !/team/i.test(title) && (/match|result|نتائج|مباريات/i.test(title))]))[0];
}

/**
 * Rows of the "Results" tab: a header (… | فرق اول | النتائج | فريق التاني | … | ملاحظات), then one row per match:
 * team 1, "2  VS  1" (or empty / "VS" when not played), team 2, notes. A note saying a team withdrew
 * ("انسحب فريق GFA …") makes it a forfeit win for the other team. Returns [{ a, b, score: [x, y] | null,
 * forfeitTeam: name | null, note, text }] and warnings.
 */
export function parseResults(values) {
  const rows = Array.isArray(values) ? values : [];
  const warnings = [];
  const out = [];
  const clean = (v) => String(v ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  let col = null; // column positions from the header row
  for (const r of rows) {
    const cells = (r || []).map(clean);
    if (!cells.some(Boolean)) continue;
    const find = (re) => cells.findIndex((x) => re.test(x));
    const a = find(/فرق\s*(ا|أ)ول|فريق\s*(ا|أ)ول|^team\s*1$|^team\s*a$|^home$/i);
    const s = find(/^النتائج$|^النتيجة$|^results?$|^score$/i);
    const b = find(/فريق\s*(الثاني|التاني|ثاني)|^team\s*2$|^team\s*b$|^away$/i);
    if (a > -1 && b > -1) { col = { a, b, s: s > -1 ? s : a + 1, note: find(/ملاحظات|^notes?$/i), time: find(/التوقيت|الوقت|^time$/i), date: find(/التاريخ|^date$/i) }; continue; }
    if (!col) continue;
    const ta = cells[col.a], tb = cells[col.b];
    if (!ta || !tb) continue;
    const raw = cells[col.s] || '';
    const note = col.note > -1 ? cells[col.note] || '' : '';
    const text = `${ta} vs ${tb}`;
    const m = /(\d+)\s*(?:vs\.?|-|–|—|:|ضد)\s*(\d+)/i.exec(raw);
    let forfeitTeam = null;
    if (/انسحب|منسحب|withdr|forfeit|\bff\b|غياب|لم يحضر/i.test(`${note} ${raw}`)) {
      const k = (n) => normFull(cleanTeamName(String(n).replace(/\([^)]*\)/g, ' ')));
      const hay = normFull(`${note} ${raw}`);
      const inA = hay.includes(k(ta)), inB = hay.includes(k(tb));
      if (inA !== inB) forfeitTeam = inA ? ta : tb;
      else warnings.push(`Results: ${text} mentions a withdrawal, but not which team. Name the team in the notes (for example “انسحب فريق ${tb}”).`);
    }
    const timeRaw = col.time > -1 ? cells[col.time] || '' : '';
    const time = parseClock(timeRaw);
    if (time === null) warnings.push(`Matches: “${timeRaw}” for ${text} is not a valid time (write it like 21:00).`);
    const dateRaw = col.date > -1 ? cells[col.date] || '' : '';
    const date = parseDay(dateRaw);
    if (dateRaw && !date) warnings.push(`Matches: “${dateRaw}” for ${text} is not a date the site understands (write it like Dec 19).`);
    out.push({ a: ta, b: tb, score: m ? [Number(m[1]), Number(m[2])] : null, forfeitTeam, note, text, time: time || '', date, hasTime: col.time > -1 });
  }
  if (!col && rows.some((r) => (r || []).some((x) => clean(x)))) warnings.push('Results: the header row (فرق اول | النتائج | فريق التاني) was not found, so no results were read.');
  return { rows: out, warnings };
}

/**
 * Put the results of the "Results" tab on the first stage. A row finds its match by its two teams (a pair meets once);
 * results are applied in order and winners advance, so later rounds work once earlier ones are in. Rows without a
 * score are skipped; a result missing from the sheet is never erased. engine = { resolveStage, normaliseResult,
 * bestOfFor, downstream }. Returns { stages, updated, warnings }.
 */
export function applyResults(stages, teams, rows, engine) {
  const warnings = [];
  const out = JSON.parse(JSON.stringify(stages));
  const st = out[0];
  if (!st || st.status === 'setup') return { stages: out, updated: 0, warnings: rows.some((r) => r.score || r.forfeitTeam) ? ['Results: the bracket has not started yet, so results were not applied.'] : [] };
  const k = (n) => normFull(cleanTeamName(String(n).replace(/\([^)]*\)/g, ' '))) || normFull(n);
  const byKey = new Map();
  for (const t of teams) { byKey.set(k(t.name), t.id); byKey.set(normFull(t.name), t.id); }
  let updated = 0;
  let todo = rows.filter((r) => r.score || r.forfeitTeam);
  for (let pass = 0; pass < 8 && todo.length; pass++) {
    const left = [];
    for (const r of todo) {
      const ia = byKey.get(k(r.a)) ?? byKey.get(normFull(r.a)), ib = byKey.get(k(r.b)) ?? byKey.get(normFull(r.b));
      if (ia == null || ib == null) { warnings.push(`Results: “${r.text}”: ${ia == null ? r.a : r.b} is not a team on the site.`); continue; }
      const m = st.matches.find((x) => x.slots.length === 2 && x.slots.map((s) => s.team).sort().join() === [ia, ib].sort().join());
      if (!m) { left.push(r); continue; }
      const flip = m.slots[0].team !== ia; // the sheet's first team is the bracket's second slot
      let input;
      if (r.forfeitTeam) {
        const who = byKey.get(k(r.forfeitTeam)) ?? byKey.get(normFull(r.forfeitTeam));
        input = { forfeit: m.slots[0].team === who ? 0 : 1 };
      } else input = { score: flip ? [r.score[1], r.score[0]] : r.score };
      const { result, error } = engine.normaliseResult(input, engine.bestOfFor(st, m));
      if (error) { warnings.push(`Results: “${r.text}” ${r.score ? r.score.join('–') : ''}: ${error}.`); continue; }
      const same = m.result && m.result.winner === result.winner && String(m.result.score) === String(result.score) && (m.result.forfeit ?? null) === (result.forfeit ?? null);
      if (same) continue;
      if (m.result && m.result.winner !== result.winner) {
        const later = engine.downstream(st, m.id).filter((d) => d.result);
        if (later.length) {
          for (const d of later) { d.result = null; d.live = false; }
          warnings.push(`Results: the winner of ${r.text} changed, so ${later.length} later result(s) were cleared. Check them in the sheet.`);
        }
      }
      m.result = result;
      m.live = false;
      engine.resolveStage(st);
      updated++;
    }
    if (left.length === todo.length) {
      for (const r of left) warnings.push(`Results: “${r.text}” is not a match in the bracket (yet).`);
      break;
    }
    todo = left;
  }
  return { stages: out, updated, warnings };
}

// ---------------------------------------------------------------- the "المباريات" tab (map by map)
/** Read a tab by its id (e.g. the "المباريات" tab), or null when there is none. */
export async function fetchTabById(id) {
  if (process.env.SHEET_VALUES_FILE) return null;
  return (await fetchTabs([(_title, sheetId) => String(sheetId) === String(id)]))[0];
}

const DAY_WORDS = { الأول: 1, الاول: 1, الثاني: 2, التاني: 2, الثالث: 3, التالت: 3, الرابع: 4, الخامس: 5, السادس: 6 };
/**
 * The "المباريات" tab: day headings ("الدور 16 – اليوم التاني"), then one row per map: "MVZ VS SAO", time, map number,
 * defender, attacker, map name, "MVZ: 7", "SAO: 0", winner, status (مكتملة = finished, جارية = being played).
 * Returns { groups: [{ a, b, time, day, maps: [{ def, atk, map, s1, s2, done, running }] }], warnings }.
 * day is the tournament day from the heading (اليوم الأول = 1), or null.
 */
export function parseMapsTab(values) {
  const rows = Array.isArray(values) ? values : [];
  const clean = (v) => String(v ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const groups = new Map();
  const warnings = [];
  let day = null, date = null, heading = '';
  for (const r of rows) {
    const c = (r || []).map(clean);
    const line = c.filter(Boolean).join(' ');
    if (!line) continue;
    const dm = /اليوم\s+(\S+)/.exec(line);
    const vsIdx = c.findIndex((x) => /\sVS\s/i.test(` ${x} `));
    if (vsIdx < 0) {
      // A heading starts a new section: its day ("اليوم الرابع") or date ("12/22", "Dec 22"); none → no time from this tab.
      const isHeading = c.filter(Boolean).length === 1 && /الدور|ربع|نصف|النهائي|نهائي|التمهيدي|اليوم|round|quarter|semi|final|day/i.test(line) && !/^المباراة\s/.test(line);
      if (isHeading) { day = dm ? (DAY_WORDS[dm[1]] ?? (Number(dm[1]) || null)) : null; date = parseDay(line); heading = line; }
      continue;
    }
    if (/الفريق\s*\d|team\s*\d/i.test(c[vsIdx])) continue; // the header row ("الفريق 1 vs الفريق 2")
    const [a, b] = c[vsIdx].split(/\s+VS\s+/i).map((x) => x.trim());
    // "KOD: 6", and also "KOD 6" (colon forgotten)
    const score = (cell) => { const m = /^(.+?)(?:\s*[:：]\s*|\s+)(\d+)$/.exec(cell || ''); return m ? { team: m[1].trim(), n: Number(m[2]) } : null; };
    const g = groups.get(`${a}|${b}|${day}|${heading}`) || { a, b, day, date, heading, time: '', maps: [] };
    const time = parseClock(c[vsIdx + 1]);
    if (time && !g.time) g.time = time; // the match starts at its first map's time
    const status = c[vsIdx + 9] || '';
    const map = { def: c[vsIdx + 3], atk: c[vsIdx + 4], map: c[vsIdx + 5], s1: score(c[vsIdx + 6]), s2: score(c[vsIdx + 7]), done: /مكتمل|finished|done/i.test(status), running: /جاري|live|playing/i.test(status) };
    if (map.done && !(map.s1 && map.s2)) warnings.push(`المباريات: ${a} vs ${b} has a finished map without both scores (write them like “${a}: 7”).`);
    g.maps.push(map);
    groups.set(`${a}|${b}|${day}|${heading}`, g);
  }
  return { groups: [...groups.values()], warnings };
}

/**
 * Apply parseMapsTab groups to the first stage: finished maps become the match result (map, rounds, attacker) once a
 * team has won enough maps for the match's best-of; a match being played is marked live. Times are set from the row
 * time and the heading's day (day 1 = dayOne). Returns { stages, results, live, times, warnings }.
 */
export function applyMapResults(stages, teams, mapPool, groups, engine, { tz, year, dayOne }) {
  const warnings = [];
  const out = JSON.parse(JSON.stringify(stages));
  const st = out[0];
  if (!st || st.status === 'setup') return { stages: out, results: 0, live: 0, times: 0, warnings };
  const k = (n) => normFull(cleanTeamName(String(n).replace(/\([^)]*\)/g, ' '))) || normFull(n);
  const idOf = new Map();
  for (const t of teams) { idOf.set(k(t.name), t.id); idOf.set(normFull(t.name), t.id); }
  const mapId = (n) => (mapPool || []).find((m) => normFull(m.name) === normFull(n))?.id || null;
  let results = 0, live = 0, times = 0;
  const noDay = new Set();
  for (let pass = 0; pass < 6; pass++) {
    let progress = false;
    for (const g of groups) {
      if (g.applied) continue;
      const ia = idOf.get(k(g.a)), ib = idOf.get(k(g.b));
      if (ia == null || ib == null) { if (pass === 0) warnings.push(`المباريات: “${g.a} vs ${g.b}”: ${ia == null ? g.a : g.b} is not a team on the site.`); g.applied = true; continue; }
      const m = st.matches.find((x) => x.slots.length === 2 && x.slots.map((s) => s.team).sort().join() === [ia, ib].sort().join());
      if (!m) continue; // maybe after earlier results are in
      g.applied = true; progress = true;
      const slotOf = (name) => (m.slots[0].team === idOf.get(k(name)) ? 0 : 1);
      // time
      if (g.time && (g.date || g.day != null)) {
        const [h, mi] = g.time.split(':').map(Number);
        const iso = g.date ? zonedIso(year, g.date.m, g.date.d, h, mi, tz) : zonedIso(year, dayOne.m, dayOne.d + g.day - 1, h, mi, tz);
        if (m.scheduledAt !== iso) { m.scheduledAt = iso; times++; }
      } else if (g.time && !noDay.has(g.heading)) {
        noDay.add(g.heading);
        warnings.push(`المباريات: the heading “${g.heading}” has no day, so its match times were not changed. Add it, for example “${g.heading} – اليوم الرابع” or “${g.heading} – 12/22”.`);
      }
      // maps
      const games = g.maps.filter((x) => x.done && x.s1 && x.s2).map((x) => {
        const r = [0, 0];
        for (const s of [x.s1, x.s2]) r[slotOf(s.team)] = s.n;
        return { map: mapId(x.map), r, atk: x.atk ? slotOf(x.atk) : null };
      });
      const bo = engine.bestOfFor(st, m), toWin = Math.ceil(bo / 2);
      const wins = [games.filter((x) => x.r[0] > x.r[1]).length, games.filter((x) => x.r[1] > x.r[0]).length];
      if (games.length && Math.max(...wins) >= toWin) {
        const { result, error } = engine.normaliseResult({ games }, bo);
        if (error) { warnings.push(`المباريات: ${g.a} vs ${g.b}: ${error}.`); continue; }
        const same = m.result && JSON.stringify(m.result) === JSON.stringify(result);
        if (!same) {
          if (m.result && m.result.winner !== result.winner) {
            const later = engine.downstream(st, m.id).filter((d) => d.result);
            for (const d of later) { d.result = null; d.live = false; }
            if (later.length) warnings.push(`المباريات: the winner of ${g.a} vs ${g.b} changed, so ${later.length} later result(s) were cleared.`);
          }
          m.result = result; results++;
        }
        if (m.live) { m.live = false; live++; }
      } else {
        const playing = g.maps.some((x) => x.running) || (games.length > 0 && !m.result);
        if (playing !== !!m.live && !m.result) { m.live = playing; live++; }
      }
      engine.resolveStage(st);
    }
    if (!progress) break;
  }
  for (const g of groups) if (!g.applied) warnings.push(`المباريات: “${g.a} vs ${g.b}” is not a match in the bracket (yet).`);
  return { stages: out, results, live, times, warnings };
}

// ---------------------------------------------------------------- the "Tournament content" tab (KOL videos)
/**
 * One row per video: Published | Creator | Platform | Views | Likes | Comments | … | Video link | Caption (columns found
 * by their header). Returns { videos: [{ id, platform, url, handle, creator, date, views, likes, comments, caption }],
 * warnings }. The "Total" row and rows without a link are skipped.
 */
export function parseContentTab(values) {
  const rows = Array.isArray(values) ? values : [];
  const warnings = [];
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const num = (v) => { const n = Number(String(v ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null; };
  let col = null;
  const videos = [];
  const seen = new Set();
  for (const r of rows) {
    const c = (r || []).map(clean);
    if (!col) {
      const f = (re) => c.findIndex((x) => re.test(x));
      if (f(/^video\s*link$|^link$|^url$|رابط/i) > -1) {
        col = { date: f(/^published$|^date$|التاريخ/i), creator: f(/^creator$|^kol$|صانع|الاسم/i), platform: f(/^platform$|المنصة/i), views: f(/^views$|المشاهدات/i), likes: f(/^likes$|الإعجابات/i), comments: f(/^comments$|التعليقات/i), link: f(/^video\s*link$|^link$|^url$|رابط/i), caption: f(/^caption$|الوصف/i), cover: f(/^cover$|^thumbnail$|^image$|الغلاف|الصورة/i) };
      }
      continue;
    }
    const url = c[col.link] || '';
    if (!/^https?:\/\//i.test(url)) continue;
    const tt = /tiktok\.com\/@([^/?#]+)\/(?:video|photo)\/(\d+)/i.exec(url);
    const yt = /(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/i.exec(url);
    const platform = tt ? 'tiktok' : yt ? 'youtube' : 'other';
    const id = tt ? tt[2] : yt ? yt[1] : url;
    if (seen.has(id)) { warnings.push(`Content: the video ${url} is listed twice.`); continue; }
    seen.add(id);
    if (platform === 'other') warnings.push(`Content: ${url} is not a TikTok or YouTube video link; it is shown as a plain link.`);
    videos.push({
      id, platform, url,
      handle: tt ? tt[1] : null,
      creator: c[col.creator] || (tt ? `@${tt[1]}` : ''),
      date: c[col.date] || null,
      views: num(c[col.views]), likes: num(c[col.likes]), comments: num(c[col.comments]),
      caption: c[col.caption] || '',
      cover: col.cover > -1 && /^https?:\/\//i.test(c[col.cover] || '') ? c[col.cover] : null,
    });
  }
  if (!col && rows.length) warnings.push('Content: the header row (… | Video link | …) was not found, so no videos were read.');
  return { videos, warnings };
}

// ---------------------------------------------------------------- predictions (the "Vote" tab: Google Form answers)
/**
 * The votes tab: the Google Form's answers (Timestamp, then one column per question). Read unformatted, so timestamps
 * are serial numbers in the spreadsheet's time zone. Returns null when there is no such tab or it is empty.
 */
export async function fetchVotesValues(id = process.env.SHEET_VOTES_GID || '509294428') {
  if (process.env.SHEET_VALUES_FILE) return null;
  // Google Forms writes its answers to a tab of its own ("Form Responses 1" / "إجابات النموذج 1"); the Vote tab may hold
  // the answers itself, or just the form's link.
  const [vote, responses] = await fetchTabs([
    (_t, sheetId) => String(sheetId) === String(id),
    (title) => /form responses|إجابات النموذج|ردود النموذج|responses/i.test(title),
  ], { render: 'UNFORMATTED_VALUE' });
  const all = [...(vote || []), ...(responses || [])].flat().map((x) => String(x ?? ''));
  const formUrl = all.find((x) => /^https:\/\/(docs\.google\.com\/forms\/|forms\.gle\/)\S+$/i.test(x.trim()))?.trim() || '';
  // the voting script's web-app address (votes cast on the site itself)
  const apiUrl = all.find((x) => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(x.trim()))?.trim() || '';
  const hasHeader = (v) => Array.isArray(v?.[0]) && v[0].some((h) => /timestamp|الطابع الزمني/i.test(String(h ?? '')));
  return { formUrl, apiUrl, values: hasHeader(vote) ? vote : hasHeader(responses) ? responses : null };
}

/**
 * Count the predictions for each poll ({ key, matchId, label }) of the first stage's final and third-place matches.
 * A question column belongs to a poll by its header (final/النهائي, third/الثالث). An answer counts for the team whose
 * name it is; one vote per Game ID when the form asks for it (the last one counts); answers sent after the match
 * started are not counted. sheetTz is the spreadsheet's time zone (for the timestamps). Only totals are returned.
 */
export function countVotes(values, stages, teams, { sheetTz = 'Africa/Algiers' } = {}) {
  const rows = Array.isArray(values) ? values : [];
  const warnings = [];
  const st = stages?.[0];
  if (!st) return { polls: [], warnings };
  const final = st.matches.find((m) => m.bracket === 'W' && !st.matches.some((x) => x.bracket === 'W' && x.round > m.round));
  const third = st.matches.find((m) => m.bracket === '3P');
  const head = (rows[0] || []).map((x) => String(x ?? '').trim());
  const col = (re) => head.findIndex((h) => re.test(h));
  const cTime = col(/timestamp|الطابع الزمني|التاريخ|الوقت/i);
  const cId = col(/game\s*id|معرّف|معرف|الآيدي|الايدي|\bid\b/i);
  const defs = [
    { key: 'final', m: final, c: col(/final|النهائي|البطل/i) },
    { key: 'third', m: third, c: col(/third|الثالث|3rd/i) },
  ].filter((d) => d.m);
  // the "final" header test must not catch the third-place question ("… النهائي … الثالث")
  for (const d of defs) if (d.key === 'final' && d.c > -1 && /third|الثالث|3rd/i.test(head[d.c])) d.c = head.findIndex((h, i) => i !== d.c && /final|النهائي|البطل/i.test(h) && !/third|الثالث|3rd/i.test(h));
  const nameOf = new Map(teams.map((tm) => [tm.id, tm.name]));
  const key = (n) => normFull(cleanTeamName(String(n ?? '').replace(/\([^)]*\)/g, ' ')));
  const toUtc = (serial) => {
    if (typeof serial !== 'number') { const d = Date.parse(serial); return Number.isNaN(d) ? null : d; }
    const wall = new Date(Math.round((serial - 25569) * 86400000)); // wall-clock time in the sheet's zone
    return Date.parse(zonedIso(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate(), wall.getUTCHours(), wall.getUTCMinutes(), sheetTz));
  };
  const polls = [];
  for (const d of defs) {
    const ids = d.m.slots.map((s) => s.team).filter((x) => nameOf.has(x));
    const poll = { key: d.key, matchId: d.m.id, num: d.m.num, teams: d.m.slots.map((s) => ({ id: s.team, name: nameOf.get(s.team) || null, votes: 0 })), total: 0, closesAt: d.m.scheduledAt || null, late: 0, other: 0 };
    if (d.c < 0) { if (rows.length > 1) warnings.push(`Votes: no column for the ${d.key === 'final' ? 'final' : 'third-place'} question (its title should mention ${d.key === 'final' ? 'النهائي' : 'الثالث'}).`); polls.push(poll); continue; }
    const latest = new Map(); // voter → answer (last one counts)
    rows.slice(1).forEach((r, i) => {
      const answer = r?.[d.c];
      if (answer == null || String(answer).trim() === '') return;
      const at = cTime > -1 ? toUtc(r[cTime]) : null;
      if (poll.closesAt && at != null && at >= Date.parse(poll.closesAt)) { poll.late++; return; }
      const voter = cId > -1 && String(r[cId] ?? '').trim() ? `id:${String(r[cId]).replace(/\s/g, '')}` : `row:${i}`;
      latest.set(voter, answer);
    });
    for (const a of latest.values()) {
      const tm = poll.teams.find((x) => x.name && (key(x.name) === key(a) || normFull(x.name) === normFull(a)));
      if (tm) { tm.votes++; poll.total++; } else poll.other++;
    }
    if (poll.other) warnings.push(`Votes: ${poll.other} answer(s) for the ${d.key === 'final' ? 'final' : 'third place'} are not one of the two teams (the form's choices should be the team names).`);
    if (ids.length < 2) warnings.push(`Votes: the ${d.key === 'final' ? 'final' : 'third-place'} match does not have both teams yet.`);
    polls.push(poll);
  }
  return { polls, warnings };
}
