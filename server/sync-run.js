// One spreadsheet refresh: read the Tournament Teams values, work out the changes, write them to the database and
// bring the brackets in line. Used by the server's admin route and by the GitHub Actions job (scripts/sheet-sync.js).
import { tx, now, kvGet, kvSet, getTeams, getTeam, insertTeam, updateTeam, getStages } from './db.js';
import { HttpError, syncStages, assertNoRunningDraw } from './tournament.js';
import { parseTeamsSheet, planSync } from './sheets.js';

/**
 * values: raw rows of the tab. hashId: how Game IDs are kept (the GitHub copy stores a keyed hash, never the ID).
 * keepDiscord: false for the public GitHub copy, which never stores Discord usernames.
 * Throws HttpError (422 no teams, 409 running draw, 409 { needsConfirm, summary } for a large removal).
 * Returns the result record ({ ok: true, at, by, counts…, warnings }).
 */
export function syncTeamsFromValues(values, { confirmRemovals = false, hashId = (x) => x, keepDiscord = true, by = null } = {}) {
  assertNoRunningDraw();
  const parsed = parseTeamsSheet(values);
  if (!parsed.teams.length) {
    throw new HttpError(422, 'No teams were found in the Tournament Teams tab. Check that the tab still has the “User Type / Game ID / Player Name / Discord Username” blocks. Nothing was changed.');
  }
  const sheet = parsed.teams.map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, gameId: p.gameId ? hashId(p.gameId) : '', discord: keepDiscord ? p.discord : '' })) }));
  const current = getTeams();
  const locked = new Set(getStages().filter((st) => st.status !== 'setup').flatMap((st) => st.seeding));
  const plan = planSync({ current, sheet, links: kvGet('sheetTeamLinks', {}), lockedTeamIds: locked });
  const active = current.filter((x) => ['approved', 'pending'].includes(x.status)).length;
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
