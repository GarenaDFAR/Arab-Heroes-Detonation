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
  const { fetchSheetValues, SheetError, parseTeamsSheet, normFull, applyMatchTimes, fetchResultsValues, parseResults, applyResults, fetchTabById, parseMapsTab, applyMapResults, parseContentTab, fetchVotesValues, countVotes } = await import('../server/sheets.js');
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

  // The matches tab ("Tournament Matchs"): results (scores, forfeits; winners move on) and each match's time and date,
  // kept exactly as written (shown in the tournament's time zone). Problems here never block the team refresh.
  try {
    const matchValues = await fetchResultsValues();
    if (matchValues) {
      const parsed = parseResults(matchValues);
      const r = applyResults(after.stages, after.teams, parsed.rows, engine);
      after = { ...after, stages: r.stages };
      last.resultsUpdated = r.updated;
      last.warnings.push(...parsed.warnings, ...r.warnings);
      // Times: rows with a time column; a row without a date takes the day of its round (play-in Dec 19 … final Dec 23).
      const tz = before.settings?.timezone || 'Asia/Riyadh';
      const y = Number(new Intl.DateTimeFormat('en', { timeZone: tz, year: 'numeric' }).format(new Date()));
      const roundDates = { 1: { m: 12, d: 19 }, 2: { m: 12, d: 20 }, 3: { m: 12, d: 21 }, 4: { m: 12, d: 22 }, 5: { m: 12, d: 23 }, final: { m: 12, d: 23 } };
      const timeRows = parsed.rows.filter((x) => x.hasTime).map((x) => ({ time: x.time, date: x.date, num: null, a: x.a, b: x.b, text: x.text }));
      const tr = applyMatchTimes(after.stages, after.teams, timeRows, { tz, year: y, roundDates });
      after = { ...after, stages: tr.stages };
      last.matchTimesUpdated = tr.updated + tr.cleared;
      last.warnings.push(...tr.warnings.map((w) => w.replace(/^Match times:/, 'Matches:')));
      console.log(`Matches tab: ${r.updated} results changed, ${tr.updated} times set, ${tr.cleared} cleared.`);
    } else console.log('No matches tab, so results and times were left as they are.');
  } catch (e) {
    last.warnings.push(`Results and match times were not updated: ${e.message}`);
  }
  // The "المباريات" tab (map by map): the main source for results from the Round of 16 on, so it runs last and wins.
  // Finished maps become the result once a team has won enough maps; a match being played is marked live.
  try {
    const mapValues = await fetchTabById(process.env.SHEET_MAPS_GID || '529115443');
    if (mapValues) {
      const parsedMaps = parseMapsTab(mapValues);
      const tz = before.settings?.timezone || 'Asia/Riyadh';
      const y = Number(new Intl.DateTimeFormat('en', { timeZone: tz, year: 'numeric' }).format(new Date()));
      // "اليوم الأول" (day 1) is the play-in day, 19 December.
      const r = applyMapResults(after.stages, after.teams, before.settings?.maps, parsedMaps.groups, engine, { tz, year: y, dayOne: { m: 12, d: 19 } });
      after = { ...after, stages: r.stages };
      last.resultsUpdated = (last.resultsUpdated || 0) + r.results;
      last.matchTimesUpdated = (last.matchTimesUpdated || 0) + r.times;
      last.liveUpdated = r.live;
      last.warnings.push(...parsedMaps.warnings, ...r.warnings);
      console.log(`المباريات tab: ${r.results} results changed, ${r.live} live changes, ${r.times} times set.`);
    } else console.log('No المباريات tab, so map results were left as they are.');
  } catch (e) {
    last.warnings.push(`The المباريات tab was not read: ${e.message}`);
  }
  fs.writeFileSync(STATE, JSON.stringify(after));

  // Predictions minigame: the Google Form's answers (Vote tab) → totals only in static-site/votes.json. The form link
  // and options live in sheet-sync/vote.json. Never blocks the rest of the refresh.
  try {
    const CONF = path.join(ROOT, 'sheet-sync', 'vote.json');
    const conf = fs.existsSync(CONF) ? JSON.parse(fs.readFileSync(CONF, 'utf8')) : {};
    const got = (await fetchVotesValues()) || {};
    const { polls, warnings } = countVotes(got.values || [], after.stages, after.teams, { sheetTz: conf.sheetTimeZone || 'Africa/Algiers' });
    const formUrl = got.formUrl || conf.formUrl || '';
    fs.writeFileSync(path.join(ROOT, 'static-site', 'votes.json'), JSON.stringify({ updatedAt: new Date().toISOString(), apiUrl: got.apiUrl || conf.apiUrl || '', formUrl, open: conf.open !== false, polls }));
    last.votes = polls.reduce((a, p) => a + p.total, 0);
    if (got.values) last.warnings.push(...warnings);
    else if (formUrl && !got.apiUrl) last.warnings.push('Votes: the form has no answers yet (or its answers tab was not found).');
    console.log(`Votes: ${polls.map((p) => `${p.key} ${p.teams.map((x) => `${x.name} ${x.votes}`).join(' / ')}`).join('; ')}.`);
  } catch (e) {
    last.warnings.push(`The votes were not counted: ${e.message}`);
  }

  // KOL videos from the "Tournament content" tab → static-site/kols.json, with TikTok covers saved beside it
  // (TikTok's own cover links expire, so they are downloaded once). Never blocks the rest of the refresh.
  try {
    const contentValues = await fetchTabById(process.env.SHEET_CONTENT_GID || '1252789846');
    if (contentValues) {
      const { videos, warnings } = parseContentTab(contentValues);
      const THUMBS = path.join(ROOT, 'static-site', 'kol-thumbs');
      fs.mkdirSync(THUMBS, { recursive: true });
      let newCovers = 0;
      const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: '*/*' };
      const coverErrors = [];
      for (const v of videos) {
        if (v.platform !== 'tiktok') continue;
        const file = path.join(THUMBS, `${v.id}.jpg`);
        if (fs.existsSync(file)) { v.thumb = `kol-thumbs/${v.id}.jpg`; continue; }
        try {
          const o = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(v.url)}`, { headers: UA, signal: AbortSignal.timeout(15000) });
          if (!o.ok) coverErrors.push(`oembed ${o.status}`);
          const j = o.ok ? await o.json() : null;
          if (j?.thumbnail_url) {
            const img = await fetch(j.thumbnail_url, { headers: { ...UA, Referer: 'https://www.tiktok.com/' }, signal: AbortSignal.timeout(15000) });
            const buf = Buffer.from(await img.arrayBuffer());
            if (!img.ok) coverErrors.push(`image ${img.status}`);
            if (img.ok && buf.length > 1000 && buf.length < 1_500_000) { fs.writeFileSync(file, buf); v.thumb = `kol-thumbs/${v.id}.jpg`; newCovers++; }
          }
          if (!v.caption && j?.title) v.caption = j.title;
        } catch (e) { coverErrors.push(e?.name || 'error'); /* no cover this time; the page loads it in the browser */ }
      }
      const KOLS = path.join(ROOT, 'static-site', 'kols.json');
      const prev = fs.existsSync(KOLS) ? JSON.parse(fs.readFileSync(KOLS, 'utf8')) : { videos: [] };
      const isNew = videos.filter((v) => !(prev.videos || []).some((p) => p.id === v.id)).length;
      fs.writeFileSync(KOLS, JSON.stringify({ updatedAt: new Date().toISOString(), hashtag: 'dfarabheroesdetonation', videos }));
      last.kolVideos = videos.length;
      last.kolNew = isNew;
      last.warnings.push(...warnings);
      console.log(`KOL videos: ${videos.length} (${isNew} new, ${newCovers} new covers).${coverErrors.length ? ` Cover problems: ${[...new Set(coverErrors)].join(', ')} (${coverErrors.length}).` : ''}`);
    } else console.log('No Tournament content tab, so the KOL videos were left as they are.');
  } catch (e) {
    last.warnings.push(`The KOL videos were not updated: ${e.message}`);
  }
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
