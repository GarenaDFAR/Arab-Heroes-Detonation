// One spreadsheet refresh: read the Tournament Teams values, work out the changes, write them to the database and
// bring the brackets in line. Used by the server's admin route and by the GitHub Actions job (scripts/sheet-sync.js).
import { tx, now, kvGet, kvSet, getTeams, getTeam, insertTeam, updateTeam, getStages } from './db.js';
import { HttpError, syncStages, assertNoRunningDraw } from './tournament.js';
import { parseTeamsSheet, planSync, normFull } from './sheets.js';

/**
 * values: raw rows of the tab. hashId: how Game IDs are kept (the GitHub copy stores a keyed hash, never the ID).
 * keepDiscord: false for the public GitHub copy, which never stores Discord usernames.
 * withdrawn: team names that left the tournament; they are skipped even while they are still in the sheet.
 * Throws HttpError (422 no teams, 409 running draw, 409 { needsConfirm, summary } for a large removal).
 * Returns the result record ({ ok: true, at, by, counts…, warnings }).
 */
export function syncTeamsFromValues(values, { confirmRemovals = false, hashId = (x) => x, keepDiscord = true, by = null, withdrawn = [] } = {}) {
  assertNoRunningDraw();
  const parsed = parseTeamsSheet(values);
  if (!parsed.teams.length) {
    throw new HttpError(422, 'No teams were found in the Tournament Teams tab. Check that the tab still has the “User Type / Game ID / Player Name / Discord Username” blocks. Nothing was changed.');
  }
  // A withdrawn team is skipped by its name, also with a note after it ("LND ( Withrawed )"), and any team whose name
  // in the sheet says it withdrew is skipped too.
  const out = new Set(withdrawn.map(normFull));
  const base = (n) => normFull(String(n).replace(/\([^)]*\)/g, ' '));
  const saysWithdrawn = (n) => /with\s*d?\s*raw|withdrew|retir|انسحب|منسحب/i.test(n);
  const isOut = (n) => out.has(normFull(n)) || out.has(base(n)) || saysWithdrawn(n);
  const skipped = parsed.teams.filter((t) => isOut(t.name)).map((t) => t.name);
  for (const n of skipped) parsed.warnings.push(`${n} is marked as withdrawn, so it was skipped.`);
  const sheet = parsed.teams.filter((t) => !isOut(t.name)).map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, gameId: p.gameId ? hashId(p.gameId) : '', discord: keepDiscord ? p.discord : '' })) }));
  const current = getTeams();
  const locked = new Set(getStages().filter((st) => st.status !== 'setup').flatMap((st) => st.seeding));
  const plan = planSync({ current, sheet, links: kvGet('sheetTeamLinks', {}), lockedTeamIds: locked });
  const active = current.filter((x) => ['approved', 'pending'].includes(x.status)).length;
  // Many "new" teams at once usually means the team names were changed in the sheet, not that teams joined.
  if (plan.summary.teamsAdded > Math.max(2, Math.floor(active / 4)) && !confirmRemovals) {
    throw new HttpError(409, `This refresh would add ${plan.summary.teamsAdded} new teams. That usually means team names were changed in the spreadsheet (they must stay recognisable, for example "SAO"). Nothing was changed.`, { needsConfirm: true, summary: plan.summary });
  }
  if (plan.summary.teamsRemoved > 0 && plan.summary.teamsRemoved * 2 > active && !confirmRemovals) {
    throw new HttpError(409, `This refresh would remove ${plan.summary.teamsRemoved} of ${active} teams because they are not in the spreadsheet. Nothing was changed.`, { needsConfirm: true, summary: plan.summary });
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
  return { ok: true, at: now(), by, ...plan.summary, warnings: [...parsed.warnings, ...plan.warnings] };
}
