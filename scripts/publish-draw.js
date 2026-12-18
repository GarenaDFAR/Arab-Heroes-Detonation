// Publish the locked draw as the official bracket. Run by .github/workflows/publish-draw.yml, started by the draw
// page when a signed-in admin presses Lock.
//
//   ORDER     JSON array of team names in seed order (seed 1 first), as drawn
//   DRY_RUN   true: check everything and print the result, but save nothing (the draw page's test mode)
//
// Once published, the first stage has started and this script refuses to run again: the official draw can then only
// be changed by editing the site's data in code (static-site/state.json).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = path.join(ROOT, 'static-site', 'state.json');
const fail = (msg) => { console.log(`::error::${msg}`); process.exit(1); };

const before = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const first = before.stages?.[0];
if (!first) fail('The site has no bracket to fill.');
if (first.status !== 'setup' || (Array.isArray(first.seeding) && first.seeding.length && first.seeding.every((x) => x != null))) {
  fail('The official draw has already been published. It can only be changed in the site’s code.');
}

let order;
try { order = JSON.parse(process.env.ORDER || ''); } catch { fail('The draw result could not be read.'); }
if (!Array.isArray(order) || order.length < 17 || order.length > 32) fail('The draw result must have between 17 and 32 teams.');
const byName = new Map(before.teams.map((t) => [String(t.name).trim().toLowerCase(), t]));
const ids = order.map((n) => {
  const t = byName.get(String(n).trim().toLowerCase());
  if (!t) fail(`The team “${n}” is not on the site.`);
  return t.id;
});
if (new Set(ids).size !== ids.length) fail('A team appears twice in the draw result.');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-draw-'));
process.env.SEED_FROM_STATIC = '1';
const { getTeams, updateTeam, getStages, saveStage } = await import('../server/db.js');
const { seedFromStatic } = await import('../server/seed.js');
const { publicState, syncStages, startStage } = await import('../server/tournament.js');
seedFromStatic();

// Teams left out of the draw (unticked as not confirmed) are no longer in the tournament.
const drawn = new Set(ids);
const dropped = [];
for (const t of getTeams()) {
  if (!drawn.has(t.id) && t.status === 'approved') { updateTeam(t.id, { ...t, status: 'rejected' }); dropped.push(t.name); }
}
const stage = getStages()[0];
stage.draw = null;
stage.seeding = ids;
saveStage(stage);
syncStages();
startStage(getStages()[0]);

const fresh = publicState(before.version);
const keep = new Set(fresh.teams.map((t) => t.id));
const after = { ...before, teams: before.teams.filter((t) => keep.has(t.id)), stages: fresh.stages, counts: fresh.counts };
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
if (process.env.DRY_RUN === 'true') {
  console.log(`Test only, nothing saved. This draw would be published as: ${order.join(', ')}`);
  process.exit(0);
}
fs.writeFileSync(STATE, JSON.stringify(after));
console.log(`Official draw published${process.env.BY ? ` by ${process.env.BY}` : ''}: ${order.join(', ')}`);
if (dropped.length) console.log(`Not in the draw, removed from the tournament: ${dropped.join(', ')}`);
