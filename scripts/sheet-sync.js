// Refresh the GitHub Pages copy from the Tournament Teams tab. Run by .github/workflows/sheet-sync.yml.
//
//   GOOGLE_SERVICE_ACCOUNT_JSON, SHEET_ID   GitHub Actions secrets (see README)
//   CONFIRM_REMOVALS=true                   go ahead when more than half of the teams would be removed
//
// It loads static-site/state.json into a temporary database, runs the same refresh as the server
// (server/sync-run.js), and writes the result back to static-site/state.json. The repository is public, so
// Game IDs and Discord usernames are never written: players are matched by a keyed fingerprint of their Game ID
// (sheet-sync/players.json), which can't be turned back into the ID without the Google key.
// The outcome is written to sheet-sync/status.json for the site's Admin page.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = path.join(ROOT, 'static-site', 'state.json');
const KEYS = path.join(ROOT, 'sheet-sync', 'players.json');
const STATUS = path.join(ROOT, 'sheet-sync', 'status.json');
const PRIVATE = path.join(ROOT, 'static-site', 'admin-players.json'); // Game IDs + Discord, encrypted for signed-in admins only
const WITHDRAWN = path.join(ROOT, 'sheet-sync', 'withdrawn.json'); // teams that left: never added back by a refresh
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-sync-'));
process.env.SEED_FROM_STATIC = '1';

const by = process.env.BY || process.env.GITHUB_ACTOR || null;
const requestId = process.env.REQUEST_ID || null;
const writeJson = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`); };
const status = (data) => writeJson(STATUS, { requestId, by, at: new Date().toISOString(), ...data });

let exitCode = 0;
try {
  const { db, kvSet, getTeams, updateTeam, UPLOAD_DIR } = await import('../server/db.js');
  const { seedFromStatic } = await import('../server/seed.js');
  const { publicState, HttpError } = await import('../server/tournament.js');
  const { fetchSheetValues, SheetError, parseTeamsSheet, normFull, fetchMatchTimesValues, parseMatchTimes, applyMatchTimes, fetchResultsValues, parseResults, applyResults } = await import('../server/sheets.js');
  const engine = await import('../shared/engine.js');
  const { syncTeamsFromValues } = await import('../server/sync-run.js');

  // Fingerprint key: a separate secret if set, otherwise derived from the Google key (already a secret).
  let secret = process.env.SHEET_SYNC_KEY || '';
  if (!process.env.SHEET_VALUES_FILE) {
    const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
    if (!raw) throw new SheetError('The GOOGLE_SERVICE_ACCOUNT_JSON secret is missing on GitHub. Add it in the repository: Settings → Secrets and variables → Actions → New repository secret.');
    let key;
    try { key = JSON.parse(raw); } catch {
      throw new SheetError('The GOOGLE_SERVICE_ACCOUNT_JSON secret is there, but its text is not the complete key file. Open the .json file in Notepad, copy everything (Ctrl+A, Ctrl+C) and paste it again over the secret.');
    }
    if (!key.private_key || !key.client_email) throw new SheetError('The GOOGLE_SERVICE_ACCOUNT_JSON secret does not contain a service account key (private_key and client_email are missing). Paste the whole downloaded .json key file.');
    if (!(process.env.SHEET_ID || '').trim()) throw new SheetError('The SHEET_ID secret is missing on GitHub. Add it in the repository: Settings → Secrets and variables → Actions → New repository secret.');
    secret ||= key.private_key;
  }
  const hashId = (id) => crypto.createHmac('sha256', `arab-heroes-sheet-sync:${secret || 'dev'}`).update(String(id)).digest('hex').slice(0, 24);

  const before = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  seedFromStatic();
  const saved = fs.existsSync(KEYS) ? JSON.parse(fs.readFileSync(KEYS, 'utf8')) : { links: {}, players: {} };
  kvSet('sheetTeamLinks', saved.links || {});
  for (const t of getTeams()) {
    updateTeam(t.id, { ...t, roster: t.roster.map((p) => ({ ...p, uid: saved.players?.[p.id] || '' })) });
  }

  let last = null;
  let values = [];
  try {
    values = await fetchSheetValues();
    const withdrawn = fs.existsSync(WITHDRAWN) ? JSON.parse(fs.readFileSync(WITHDRAWN, 'utf8')).teams || [] : [];
    last = syncTeamsFromValues(values, { confirmRemovals: process.env.CONFIRM_REMOVALS === 'true', hashId, keepDiscord: false, by, withdrawn });
  } catch (e) {
    if (!(e instanceof HttpError && e.data?.needsConfirm)) throw e;
    status({ ok: false, needsConfirm: true, error: e.message, summary: e.data.summary });
    console.log(`Not applied: ${e.message}`);
  }
  if (last) {

  // Back to the static copy. Only the teams change: settings, brackets and the rest stay exactly as they were
  // (the bracket is filled by the live draw, not by the refresh). Images go back inline, as before.
  const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
  const inline = (v) => {
    const m = /^\/uploads\/([a-f0-9-]{36})\.(png|jpg|webp)$/.exec(v || '');
    return m ? `data:${mime[m[2]]};base64,${fs.readFileSync(path.join(UPLOAD_DIR, `${m[1]}.${m[2]}`)).toString('base64')}` : v;
  };
  const fresh = publicState(before.version);
  const old = new Map(before.teams.map((t) => [t.id, t]));
  const teams = fresh.teams.map((t) => {
    const o = old.get(t.id);
    return {
      ...t,
      country: t.country || (o ? o.country : null) || null,
      logo: inline(t.logo),
      roster: t.roster.map((p) => ({ ...p, photo: inline(p.photo) })),
    };
  });
  let after = { ...before, teams, counts: fresh.counts };

  // Results from the "Results" tab: scores and forfeits; winners move on in the bracket. Never blocks the team refresh.
  try {
    const resultValues = await fetchResultsValues();
    if (resultValues) {
      const parsedResults = parseResults(resultValues);
      const r = applyResults(after.stages, after.teams, parsedResults.rows, engine);
      after = { ...after, stages: r.stages };
      last.resultsUpdated = r.updated;
      last.warnings.push(...parsedResults.warnings, ...r.warnings);
      console.log(`Results: ${r.updated} changed.`);
    } else console.log('No "Results" tab, so results were left as they are.');
  } catch (e) {
    last.warnings.push(`Results were not updated: ${e.message}`);
  }

  // Match times from the "Matches Times" tab, kept exactly as written there (shown in the tournament's time zone).
  // A problem with that tab never blocks the team refresh.
  try {
    const timesValues = await fetchMatchTimesValues();
    if (timesValues) {
      const parsedTimes = parseMatchTimes(timesValues);
      const y = Number(new Intl.DateTimeFormat('en', { timeZone: before.settings?.timezone || 'Asia/Riyadh', year: 'numeric' }).format(new Date()));
      // Days of each round when the sheet gives no date (the bracket's schedule: play-in Dec 19 … final Dec 23).
      const roundDates = { 1: { m: 12, d: 19 }, 2: { m: 12, d: 20 }, 3: { m: 12, d: 21 }, 4: { m: 12, d: 22 }, 5: { m: 12, d: 23 }, final: { m: 12, d: 23 } };
      const r = applyMatchTimes(after.stages, after.teams, parsedTimes.rows, { tz: before.settings?.timezone || 'Asia/Riyadh', year: y, roundDates });
      after = { ...after, stages: r.stages };
      last.matchTimesUpdated = r.updated + r.cleared;
      last.warnings.push(...parsedTimes.warnings, ...r.warnings);
      console.log(`Match times: ${r.updated} set, ${r.cleared} cleared.`);
    } else console.log('No "Matches Times" tab, so match times were left as they are.');
  } catch (e) {
    last.warnings.push(`Match times were not updated: ${e.message}`);
  }
  fs.writeFileSync(STATE, JSON.stringify(after));
  const changedTeams = new Set(teams.map((t) => t.id)).size !== new Set(before.teams.map((t) => t.id)).size
    || teams.some((t) => !old.has(t.id)) || before.teams.some((t) => !teams.some((x) => x.id === t.id));
  if (changedTeams) last.warnings.push('The list of teams changed. The bracket was not changed by this refresh: redo the team draw so the bracket matches the new teams.');

  const players = {};
  for (const t of getTeams()) for (const p of t.roster) if (p.uid) players[p.id] = p.uid;
  const links = JSON.parse(db.prepare("SELECT value FROM kv WHERE key = 'sheetTeamLinks'").get()?.value || '{}');
  writeJson(KEYS, { note: 'Written by scripts/sheet-sync.js. Player id → keyed fingerprint of the Game ID (not the ID itself), and spreadsheet team name → team id.', links, players });
  // Player details for the Admin page. The repository is public, so they are encrypted with a key made from the
  // site's admin token (ADMIN_TOKEN): only someone signed in on the Admin page (who unlocks that token) can read them.
  const adminToken = (process.env.ADMIN_TOKEN || '').trim();
  if (adminToken) {
    const sheetTeams = new Map(parseTeamsSheet(values).teams.map((x) => [normFull(x.name), x]));
    const byTeam = {};
    for (const [key, id] of Object.entries(links)) {
      const st = sheetTeams.get(key);
      const team = getTeams().find((x) => x.id === id);
      if (!st || !team || team.status === 'rejected') continue;
      byTeam[id] = {
        name: team.name,
        sheetName: st.name,
        players: st.players.map((p, i) => ({ id: team.roster[i]?.id || null, ign: p.ign, gameId: p.gameId, discord: p.discord, captain: p.captain, sub: p.sub })),
      };
    }
    const iv = crypto.randomBytes(12);
    const k = crypto.createHash('sha256').update(`ah-admin-players:${adminToken}`).digest();
    const c = crypto.createCipheriv('aes-256-gcm', k, iv);
    const data = Buffer.concat([c.update(JSON.stringify({ at: new Date().toISOString(), teams: byTeam }), 'utf8'), c.final(), c.getAuthTag()]);
    fs.writeFileSync(PRIVATE, JSON.stringify({ v: 1, cipher: 'AES-256-GCM', iv: iv.toString('base64'), data: data.toString('base64') }));
    console.log(`Player details for admins saved (encrypted) for ${Object.keys(byTeam).length} teams.`);
  } else console.log('ADMIN_TOKEN is not set, so player details for admins were not saved.');
  status(last);
  console.log(`Refreshed: ${last.teamsUpdated} teams updated, ${last.teamsAdded} added, ${last.teamsRemoved} removed; players ${last.playersAdded} added, ${last.playersUpdated} updated, ${last.playersRemoved} removed, ${last.playersMoved} moved.`);
  if (last.warnings.length) console.log(`To check in the spreadsheet:\n- ${last.warnings.join('\n- ')}`);
  }
} catch (e) {
  const known = e?.constructor?.name === 'SheetError' || e?.constructor?.name === 'HttpError';
  const message = known ? e.message : 'The refresh failed because of an unexpected error. Nothing was changed.';
  if (!known) console.error(e);
  status({ ok: false, error: message });
  console.log(`Failed: ${message}`);
  exitCode = 1;
} finally {
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
process.exit(exitCode);
