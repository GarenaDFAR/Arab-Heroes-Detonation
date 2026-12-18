// Tournament operations: keeps stages in sync with teams/format, builds the public state.
import crypto from 'node:crypto';
import {
  rebuildStage, resolveStage, signature, advanceCount, defaultConfig, STAGE_TYPES, qualifiers,
  snakeGroups, minSize, drawOrder,
} from '../shared/engine.js';
import { getStages, saveStage, deleteStage, getTeams, getSettings, kvGet, tx } from './db.js';

export class HttpError extends Error {
  constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}

export const approvedTeamIds = () => getTeams().filter((t) => t.status === 'approved').map((t) => t.id);

/** Labels the next stage will use for its seeds before qualifiers are known. */
function projectedLabels(prev, size) {
  if (!prev) return [];
  if (prev.type === 'round_robin') {
    const G = Math.max(1, Math.min(prev.config.groups | 0 || 1, Math.floor(prev.size / 2) || 1));
    const groups = snakeGroups(prev.size, G);
    const out = [];
    const k = prev.config.advance | 0;
    for (let r = 0; r < k; r++) for (const g of groups) if (g.seeds.length > r) out.push(`${g.name}${r + 1}`);
    return out.slice(0, size);
  }
  return Array.from({ length: size }, (_, i) => `#${i + 1}`);
}

/** Bring every stage that hasn't started in line with the teams and the format. */
export function syncStages() {
  const stages = getStages();
  const approved = approvedTeamIds();
  stages.forEach((st, i) => {
    const prev = stages[i - 1];
    if (st.status !== 'setup') {
      resolveStage(st);
      saveStage(st);
      return;
    }
    const size = i === 0 ? approved.length : advanceCount(prev);
    let seeding = Array.isArray(st.seeding) ? [...st.seeding] : [];
    if (i === 0 && st.draw) {
      // A live draw controls the seeding: keep empty slots empty until they are drawn.
      const set = new Set(approved);
      seeding = Array.from({ length: size }, (_, k) => (set.has(seeding[k]) ? seeding[k] : null));
      if (st.draw.status === 'done') {
        for (const t of approved) if (!seeding.includes(t)) { const k = seeding.indexOf(null); if (k > -1) seeding[k] = t; }
      }
      st.seedLabels = [];
    } else if (i === 0) {
      const set = new Set(approved);
      seeding = seeding.filter((t) => set.has(t));
      for (const t of approved) if (!seeding.includes(t)) seeding.push(t);
      st.seedLabels = [];
    } else {
      const valid = new Set(getTeams().map((t) => t.id));
      seeding = Array.from({ length: size }, (_, k) => (valid.has(seeding[k]) ? seeding[k] : null));
      const labels = projectedLabels(prev, size);
      st.seedLabels = Array.from({ length: size }, (_, k) => (st.pulled && st.seedLabels?.[k]) || labels[k] || null);
    }
    st.size = size;
    st.seeding = seeding;
    if (st.sig !== signature(st)) {
      if (st.draw) { // the bracket shape changed, so the old draw no longer applies
        st.draw = null;
        if (i === 0) st.seeding = seeding.filter((t) => t != null).concat(approved.filter((t) => !seeding.includes(t)));
      }
      rebuildStage(st);
    } else resolveStage(st);
    saveStage(st);
  });
  return stages;
}

const cleanName = (s, fallback) => String(s || '').trim().slice(0, 40) || fallback;

function cleanConfig(type, cfg = {}) {
  const base = defaultConfig(type);
  const out = { ...base };
  const int = (v, a, b, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
  const bo = (v, d) => ([1, 3, 5, 7].includes(Number(v)) ? Number(v) : d);
  out.bestOf = bo(cfg.bestOf, base.bestOf);
  if ('finalBestOf' in base) out.finalBestOf = bo(cfg.finalBestOf, base.finalBestOf);
  if (type === 'single_elim') { out.thirdPlace = !!cfg.thirdPlace; out.advance = int(cfg.advance, 1, 64, 1); }
  if (type === 'double_elim') { out.grandFinalReset = cfg.grandFinalReset !== false; out.advance = int(cfg.advance, 1, 64, 1); }
  if (type === 'round_robin') { out.groups = int(cfg.groups, 1, 16, base.groups); out.advance = int(cfg.advance, 0, 32, base.advance); out.double = !!cfg.double; }
  if (type === 'swiss') { out.rounds = int(cfg.rounds, 1, 12, base.rounds); out.advance = int(cfg.advance, 1, 64, base.advance); }
  out.roundBestOf = {};
  for (const [k, v] of Object.entries(cfg.roundBestOf || {})) if (/^(W|L|GF|3P|G|S)\d+$/.test(k) && bo(v, 0)) out.roundBestOf[k] = bo(v, 0);
  out.roundNames = {};
  for (const [k, v] of Object.entries(cfg.roundNames || {})) {
    const s = String(v || '').trim().slice(0, 40);
    if (/^(W|L|GF|3P|G|S)\d+$/.test(k) && s) out.roundNames[k] = s;
  }
  return out;
}

/** Replace the tournament format. Started stages can only change names / best-of. */
export function setFormat(input) {
  if (!Array.isArray(input) || input.length > 6) throw new HttpError(400, 'A format has 1 to 6 stages');
  const existing = getStages();
  const byId = new Map(existing.map((s) => [s.id, s]));
  const keep = new Set();
  tx(() => {
    input.forEach((inc, idx) => {
      const type = STAGE_TYPES.includes(inc.type) ? inc.type : null;
      if (!type) throw new HttpError(400, `Unknown stage type: ${inc.type}`);
      const config = cleanConfig(type, inc.config);
      const name = cleanName(inc.name, `Stage ${idx + 1}`);
      const old = inc.id ? byId.get(inc.id) : null;
      if (old && old.status !== 'setup') {
        if (old.idx !== idx || old.type !== type) throw new HttpError(409, `"${old.name}" has already started. Move it back to setup before changing its type or order.`);
        const structural = JSON.stringify(signature({ ...old, config }));
        if (structural !== JSON.stringify(signature(old))) throw new HttpError(409, `"${old.name}" has already started. Only its name, round names and best-of can change.`);
        old.name = name;
        old.config = config;
        resolveStage(old);
        saveStage(old);
        keep.add(old.id);
        return;
      }
      const st = old || { status: 'setup', seeding: [], seedLabels: [], matches: [], groups: [] };
      Object.assign(st, { idx, name, type, config });
      saveStage(st);
      keep.add(st.id);
    });
    for (const s of existing) {
      if (!keep.has(s.id)) {
        if (s.status !== 'setup') throw new HttpError(409, `"${s.name}" has already started and can't be removed.`);
        deleteStage(s.id);
      }
    }
    syncStages();
  });
}

// ---------- live draw ----------

export function runningDraw() {
  return getStages().find((s) => s.draw && s.draw.status === 'running') || null;
}

export function assertNoRunningDraw() {
  const d = runningDraw();
  if (d) throw new HttpError(409, `The "${d.name}" draw is in progress. Finish or reset it first.`);
}

export function drawStart(stage) {
  if (stage.status !== 'setup') throw new HttpError(409, 'This stage has already started');
  if (stage.idx !== 0) throw new HttpError(400, 'Only the first stage is drawn. Later stages are seeded from results.');
  if (stage.size < minSize(stage.type)) throw new HttpError(409, `Add at least ${minSize(stage.type)} approved teams first`);
  const other = runningDraw();
  if (other && other.id !== stage.id) throw new HttpError(409, `The "${other.name}" draw is in progress`);
  stage.draw = {
    status: 'running',
    order: drawOrder(stage.type, stage.config, stage.size),
    pool: approvedTeamIds(),
    picks: [],
    startedAt: new Date().toISOString(),
  };
  stage.seeding = Array(stage.size).fill(null);
  resolveStage(stage);
  saveStage(stage);
}

export function drawNext(stage) {
  const d = stage.draw;
  if (!d || d.status !== 'running') throw new HttpError(409, 'Start the draw first');
  if (!d.pool.length) throw new HttpError(409, 'Every team has been drawn');
  const team = d.pool.splice(crypto.randomInt(d.pool.length), 1)[0];
  const seed = d.order[d.picks.length];
  stage.seeding[seed - 1] = team;
  d.picks.push({ team, seed, at: new Date().toISOString() });
  if (!d.pool.length) d.status = 'done';
  resolveStage(stage);
  saveStage(stage);
  return { team, seed };
}

export function drawUndo(stage) {
  const d = stage.draw;
  if (!d || !d.picks.length) throw new HttpError(409, 'Nothing to undo');
  const last = d.picks.pop();
  stage.seeding[last.seed - 1] = null;
  d.pool.push(last.team);
  d.status = 'running';
  resolveStage(stage);
  saveStage(stage);
  return last;
}

export function drawReset(stage) {
  if (stage.status !== 'setup') throw new HttpError(409, 'This stage has already started');
  stage.draw = null;
  stage.seeding = [];
  saveStage(stage);
  syncStages();
}

export function findStage(id) {
  const st = getStages().find((s) => s.id === Number(id));
  if (!st) throw new HttpError(404, 'Stage not found');
  return st;
}

export function findMatch(stage, mid) {
  const m = stage.matches.find((x) => x.id === mid);
  if (!m) throw new HttpError(404, 'Match not found');
  return m;
}

export function stageHasResults(stage) {
  return stage.matches.some((m) => m.result);
}

export function pullQualifiers(stage, force) {
  const stages = getStages();
  const i = stages.findIndex((s) => s.id === stage.id);
  const prev = stages[i - 1];
  if (!prev) throw new HttpError(400, 'The first stage is seeded from registered teams');
  if (!prev.complete && !force) throw new HttpError(409, `"${prev.name}" isn't finished yet`, { needsForce: true });
  const q = qualifiers(prev);
  stage.seeding = Array.from({ length: stage.size }, (_, k) => q[k]?.team ?? null);
  stage.seedLabels = Array.from({ length: stage.size }, (_, k) => q[k]?.label ?? null);
  stage.pulled = true;
  resolveStage(stage);
  saveStage(stage);
}

export function startStage(stage) {
  if (stage.status !== 'setup') throw new HttpError(409, 'Stage already started');
  if (stage.size < minSize(stage.type)) throw new HttpError(409, `This stage needs at least ${minSize(stage.type)} teams`);
  if (stage.seeding.length !== stage.size || stage.seeding.some((t) => t == null)) throw new HttpError(409, 'Fill every seed before starting');
  if (new Set(stage.seeding).size !== stage.seeding.length) throw new HttpError(409, 'A team is seeded twice');
  stage.status = 'live';
  resolveStage(stage);
  saveStage(stage);
}

export function unstartStage(stage) {
  if (stage.status === 'setup') return;
  if (stageHasResults(stage)) throw new HttpError(409, 'Clear the results of this stage first');
  const stages = getStages();
  const next = stages.find((s) => s.idx === stage.idx + 1);
  if (next && next.status !== 'setup') throw new HttpError(409, `Move "${next.name}" back to setup first`);
  stage.status = 'setup';
  if (stage.type === 'swiss') stage.sig = null; // rebuild to round 1
  saveStage(stage);
  syncStages();
}

// ---------- public payload ----------

const publicSettingsKeys = [
  'name_en', 'name_ar', 'subtitle_en', 'subtitle_ar', 'tagline_en', 'tagline_ar', 'modeLabel_en', 'modeLabel_ar',
  'prizeAmount', 'prizeUnit_en', 'prizeUnit_ar', 'prizes', 'logo', 'heroImage', 'startDate', 'endDate', 'timezone',
  'registrationOpen', 'maxTeams', 'minPlayers', 'maxPlayers', 'roundsToWin', 'minutesPerMap', 'parallelMatches', 'maps', 'discordUrl', 'streamUrl',
  'tiktokUrl', 'youtubeUrl', 'instagramUrl', 'facebookUrl',
  'announcement', 'rules_en', 'rules_ar',
];

export function publicTeam(t) {
  return {
    id: t.id, name: t.name, tag: t.tag, country: t.country, logo: t.logo, status: t.status,
    roster: (t.roster || []).map((p) => ({ id: p.id, ign: p.ign, photo: p.photo || null, cls: p.cls || null, captain: !!p.captain, sub: !!p.sub })),
  };
}

export function publicState(version) {
  const s = getSettings();
  const settings = Object.fromEntries(publicSettingsKeys.map((k) => [k, s[k]]));
  const all = getTeams();
  const teams = all.filter((t) => t.status === 'approved' || t.status === 'disqualified').map(publicTeam);
  const approvedCount = all.filter((t) => t.status === 'approved').length;
  const stages = getStages().map((st) => {
    const { sig, pulled, ...rest } = st;
    return rest;
  });
  return { version, settings, teams, stages, counts: { approved: approvedCount }, setupDone: !!kvGet('formatSet', false) };
}
