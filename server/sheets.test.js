// Tests for the Tournament Teams sheet reader and the sync plan. Run: npm run test:sheets
// Made-up data in the same layout as the real tab (two team blocks side by side, names above the header).
import assert from 'node:assert/strict';
import { parseTeamsSheet, planSync, cleanTeamName } from './sheets.js';

const HEAD = ['User Type', 'Game ID', 'Player Name', 'Discord Username', '', 'User Type', 'Game ID', 'Player Name', 'Discord Username'];
const SLOTS = ['Leader ID', 'Player ID 1', 'Player ID 2', 'Player ID 3', 'Player ID 4', 'Substitute Player 1', 'Substitute Player 2'];
function band(left, right, { nameRow = 'same', whatsapp = false } = {}) {
  const rows = [];
  if (nameRow === 'same') rows.push(['', 'TRUE', '', '', '', 'TRUE'], ['', left.name, '', '', '', right.name]);
  else rows.push(['', '', '', '', '', 'TRUE'], ['', 'FALSE', '', '', '', right.name], ['', left.name]); // left name lower, like WF
  if (whatsapp) rows.push(['', 'WhatsApp ']);
  rows.push(HEAD);
  SLOTS.forEach((s, i) => {
    const l = left.players[i] || [];
    const r = right.players[i] || [];
    rows.push([s, l[0] || '', l[1] || '', l[2] || '', '', s, r[0] || '', r[1] || '', r[2] || '']);
  });
  rows.push([]);
  return rows;
}
const team = (name, n, prefix, extra = []) => ({ name, players: [...Array.from({ length: n }, (_, i) => [`${prefix}${i}000000000`, `${name} P${i}`, `${name.toLowerCase().replace(/\W/g, '')}_${i}`]), ...extra] });

const values = [
  [], [],
  ...band(team('GF(ALPHA)', 7, '11'), team('BRAVO', 5, '22')),
  ...band(team('Charlie', 6, '33'), team('DELTAヶ', 7, '44'), { nameRow: 'lower', whatsapp: false }),
  ...band(
    { name: 'ECHO', players: [['55000000001', 'ECHO Lead', '‪+90 545 373 08 33‬'], ['55000000002', 'ECHO Two', 'x_i_o/+964 774 949 3337'], ['110000000000', 'Moved Guy', '@moved']] },
    { name: 'FOX', players: [['66000000001', 'FOX One', 'fox1'], ['66000000001', 'FOX Dup', 'fox1']] },
    { whatsapp: true },
  ),
  ['', 'FALSE', '', '', '', 'FALSE'], [], [], HEAD, ...SLOTS.map((s) => [s, '', '', '', '', s]),
];

// A logo-link row between the name and the header (added to the real sheet later), and a name sharing its cell.
const withLinks = [[], ['', 'TRUE', '', '', '', 'TRUE'], ['', 'GOLF ', '', '', '', ''], ['', 'https://drive.google.com/open?id=abc', '', '', '', 'HOTEL (https://drive.google.com/open?id=def)'], HEAD,
  ...SLOTS.slice(0, 5).map((s, i) => [s, `7700000000${i}`, `G P${i}`, '', '', s, `8800000000${i}`, `H P${i}`, ''])];
assert.deepEqual(parseTeamsSheet(withLinks).teams.map((t) => t.name), ['GOLF', 'HOTEL'], 'logo links are not team names');

// Decorated team names ("Team SAO ✅") keep only the name.
assert.deepEqual(['Team SAO ✅', 'Team No', 'Team IC (GST)', 'Team KOD ✅', 'PHT 2', 'Teamwork'].map(cleanTeamName), ['SAO', 'No', 'IC (GST)', 'KOD', 'PHT 2', 'Teamwork']);

// ---------------------------------------------------------------- parsing
const parsed = parseTeamsSheet(values);
assert.deepEqual(parsed.teams.map((t) => t.name), ['GF(ALPHA)', 'BRAVO', 'Charlie', 'DELTAヶ', 'ECHO', 'FOX']);
assert.equal(parsed.teams[0].players.length, 7);
assert.equal(parsed.teams[1].players.length, 5, 'empty slots are skipped');
assert.ok(parsed.teams[0].players[0].captain && !parsed.teams[0].players[0].sub);
assert.ok(parsed.teams[0].players[5].sub && parsed.teams[0].players[6].sub);
const echo = parsed.teams[4];
assert.equal(echo.players[0].discord, '', 'a phone number alone is dropped');
assert.equal(echo.players[1].discord, 'x_i_o', 'the username part is kept, the phone number dropped');
assert.equal(echo.players[2].discord, 'moved', 'a leading @ is removed');
assert.ok(parsed.warnings.some((w) => /phone number/.test(w)));
assert.ok(parsed.warnings.some((w) => /same Game ID is used twice: “FOX One” \(FOX\) and “FOX Dup”/.test(w)));
assert.ok(parsed.warnings.some((w) => /same Game ID is used twice: “GF\(ALPHA\) P0” \(GF\(ALPHA\)\) and “Moved Guy” \(ECHO\)/.test(w)), 'the same Game ID in two teams is reported');
assert.ok(parsed.warnings.some((w) => /same Discord username is used twice/.test(w)));
assert.ok(!JSON.stringify(parsed.teams).includes('+90'), 'no phone number survives');
assert.ok(!parsed.warnings.some((w) => /\d{8,}|fox1|x_i_o/.test(w)), 'warnings never contain Game IDs or Discord names');

// ---------------------------------------------------------------- first sync against the site's teams
let nextId = 0;
const newId = () => `p${String(++nextId).padStart(5, '0')}`;
const site = [
  { id: 1, name: 'ALPHA', status: 'approved', roster: parsed.teams[0].players.map((p, i) => ({ id: `a${i}xxxxx`, ign: p.ign, photo: i === 0 ? '/uploads/x.webp' : null, cls: null, captain: i === 0, sub: i >= 5 })) },
  { id: 2, name: 'BRAVO', status: 'approved', roster: [{ id: 'b0xxxxx', ign: 'BRAVO P0', captain: true, sub: false }, { id: 'b9xxxxx', ign: 'BRAVO Old', captain: false, sub: false }] },
  { id: 3, name: 'CHARLIE', status: 'approved', roster: [] },
  { id: 4, name: 'DELTA', status: 'approved', roster: [] },
  { id: 5, name: 'GONE', status: 'approved', roster: [{ id: 'g0xxxxx', ign: 'Gone P0', captain: true, sub: false }] },
  { id: 6, name: 'LOCKED', status: 'approved', roster: [] },
  { id: 7, name: 'FOX', status: 'rejected', roster: [] },
];
// Drop the "Moved Guy" duplicate for this pass so ALPHA P0 keeps its Game ID match in ALPHA.
const sheet1 = parsed.teams.map((t) => ({ ...t, players: t.players.filter((p) => p.ign !== 'Moved Guy') }));
const plan = planSync({ current: site, sheet: sheet1, lockedTeamIds: new Set([6]), newId });
const upd = (id) => plan.updates.find((u) => u.id === id);
assert.equal(plan.creates.length, 1);
assert.equal(plan.creates[0].name, 'ECHO');
assert.equal(plan.creates[0].tag, 'ECHO');
assert.equal(upd(1).roster[0].id, 'a0xxxxx', 'GF(ALPHA) matches ALPHA and keeps player ids');
assert.equal(upd(1).roster[0].photo, '/uploads/x.webp', 'photos are kept');
assert.equal(upd(1).roster[0].uid, '110000000000');
assert.equal(upd(2).roster.length, 5);
assert.ok(!upd(2).roster.some((p) => p.ign === 'BRAVO Old'), 'a player no longer in the sheet is removed');
assert.equal(upd(4).roster.length, 7, 'DELTAヶ matches DELTA');
assert.equal(upd(5).status, 'rejected', 'a team missing from the sheet is removed from the site');
assert.equal(upd(6), undefined, 'a team in a started stage is kept');
assert.ok(plan.warnings.some((w) => /LOCKED/.test(w)));
assert.equal(upd(7).status, 'approved', 'a rejected team that is back in the sheet returns');
assert.deepEqual(upd(7).roster.map((p) => p.ign), ['FOX One', 'FOX Dup']);
assert.equal(plan.summary.teamsAdded, 1);
assert.equal(plan.summary.teamsRemoved, 1);
assert.equal(plan.summary.playersRemoved, 2, 'BRAVO Old and the GONE player');

// ---------------------------------------------------------------- the same sheet again changes nothing
const after = site.map((t) => { const u = upd(t.id); return u ? { ...t, roster: u.roster, status: u.status } : t; });
after.push({ id: 8, ...plan.creates[0], status: 'approved' });
const links = { ...plan.links, echo: 8 };
const again = planSync({ current: after, sheet: sheet1, links, lockedTeamIds: new Set([6]), newId });
assert.equal(again.updates.length, 0, JSON.stringify(again.updates.map((u) => u.id)));
assert.equal(again.creates.length, 0);
assert.deepEqual({ ...again.summary, teamsInSheet: 0 }, { teamsInSheet: 0, teamsUpdated: 0, teamsAdded: 0, teamsRemoved: 0, playersAdded: 0, playersUpdated: 0, playersRemoved: 0, playersMoved: 0 });

// ---------------------------------------------------------------- a player changes teams (found by Game ID)
const sheet2 = sheet1.map((t) => {
  if (t.name === 'GF(ALPHA)') return { ...t, players: t.players.filter((p) => p.gameId !== '110000000000') };
  if (t.name === 'ECHO') return { ...t, players: [...t.players, { ...sheet1[0].players[0], ign: 'Renamed Lead', captain: false, sub: true }] };
  return t;
});
const moved = planSync({ current: after, sheet: sheet2, links, lockedTeamIds: new Set([6]), newId });
const echoRoster = moved.updates.find((u) => u.id === 8).roster;
const mover = echoRoster.find((p) => p.uid === '110000000000');
assert.equal(mover.id, 'a0xxxxx', 'same player record, now in ECHO');
assert.equal(mover.ign, 'Renamed Lead');
assert.equal(mover.photo, '/uploads/x.webp');
assert.ok(!moved.updates.find((u) => u.id === 1).roster.some((p) => p.id === 'a0xxxxx'));
assert.ok(moved.updates.find((u) => u.id === 1).roster.some((p) => p.captain), 'ALPHA still has a captain');
assert.equal(moved.summary.playersMoved, 1);
assert.equal(moved.summary.playersAdded, 0, 'no duplicate player is created');
assert.equal(moved.summary.playersRemoved, 0);

console.log('sheets.test.js: all checks passed');

// ---------------------------------------------------------------- results tab
{
  const { parseResults } = await import('./sheets.js');
  const r = parseResults([[], ['Day 1'], ['صور النتائج', 'نظام المرحلة', 'فرق اول', 'النتائج', 'فريق التاني', 'التوقيت', 'ملاحظات'],
    ['', 'BO3', 'ALPHA', 'VS', 'BRAVO', '21:00', 'انسحب فريق BRAVO قبل انطلاق المباريات'],
    ['x', 'BO3', 'Team CHARLIE ✅', '2  VS  1', 'DELTA'], ['x', 'BO3', 'ECHO', '0-2', 'FOX'], ['x', 'BO3', 'GOLF', 'VS', 'HOTEL']]);
  assert.deepEqual(r.rows.map((x) => [x.score, x.forfeitTeam]), [[null, 'BRAVO'], [[2, 1], null], [[0, 2], null], [null, null]]);
  assert.equal(r.warnings.length, 0);
}
console.log('sheets.test.js: results checks passed');

// ---------------------------------------------------------------- the المباريات tab (map by map)
{
  const { parseMapsTab, applyMapResults } = await import('./sheets.js');
  const E = await import('../shared/engine.js');
  const H = ['', 'صور نتائج', 'المواجهة (الفريق 1 vs الفريق 2)', 'وقت المباراة', 'رقم المباراة', 'الفريق المدافع', 'الفريق المهاجم', 'اسم الخريطة (Map)', 'نتيجة الفريق 1', 'نتيجة الفريق 2', 'الفائز', 'حالة المباراة'];
  const p = parseMapsTab([['', 'الدور 16 – اليوم التاني'], H,
    ['', 'x', 'ALPHA  VS  BRAVO', '21:00', 'المباراة الأولى', 'BRAVO', 'ALPHA', 'SHARIQ MANOR', 'ALPHA:  7', 'BRAVO:  0', 'ALPHA', 'مكتملة'],
    ['', 'x', 'ALPHA  VS  BRAVO', '21:00', 'المباراة الثانية', 'ALPHA', 'BRAVO', 'POWER STATION', 'ALPHA:  5', 'BRAVO:  7', 'BRAVO', 'مكتملة'],
    ['', 'x', 'ALPHA  VS  BRAVO', '21:00', 'المباراة الثالثة', 'BRAVO', 'ALPHA', 'TRANSIT', 'ALPHA:  7', 'BRAVO:  3', 'ALPHA', 'مكتملة'],
    ['', '', 'CHARLIE  VS  DELTA', '22:00', 'المباراة الأولى', 'CHARLIE', 'DELTA', 'SHARIQ MANOR', 'CHARLIE:  0', 'DELTA:  0', '', 'جارية']]);
  assert.equal(p.groups.length, 2, 'the header row is not a match');
  assert.deepEqual([p.groups[0].day, p.groups[0].time, p.groups[0].maps.length], [2, '21:00', 3]);
  // a tiny 4-team bracket: ALPHA–BRAVO and CHARLIE–DELTA in round 1
  const teams = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'].map((name, i) => ({ id: i + 1, name }));
  const stage = { type: 'single_elim', status: 'live', size: 4, seeding: [1, 3, 4, 2], config: { bestOf: 3, finalBestOf: 3 }, matches: [] };
  E.rebuildStage(stage);
  stage.status = 'live'; E.resolveStage(stage);
  const maps = [{ id: 'shariq-manor', name: 'Shariq Manor' }, { id: 'power-station', name: 'Power Station' }, { id: 'transit', name: 'Transit' }];
  const r = applyMapResults([stage], teams, maps, p.groups, E, { tz: 'Asia/Riyadh', year: 2026, dayOne: { m: 12, d: 19 } });
  const m1 = r.stages[0].matches.find((m) => m.slots.some((s) => s.team === 1) && m.round === 1);
  const m2 = r.stages[0].matches.find((m) => m.slots.some((s) => s.team === 3) && m.round === 1);
  assert.equal(m1.result.winner, m1.slots.findIndex((s) => s.team === 1), 'ALPHA wins 2-1');
  assert.deepEqual(m1.result.games.map((g) => g.map), ['shariq-manor', 'power-station', 'transit']);
  assert.equal(m1.scheduledAt, '2026-12-20T18:00:00.000Z', 'day 2 = 20 Dec, 21:00 Riyadh');
  assert.ok(m2.live && !m2.result, 'a match being played is live');
  assert.equal(r.warnings.length, 0, r.warnings.join('; '));
  const again = applyMapResults(r.stages, teams, maps, parseMapsTab([['', 'الدور 16 – اليوم التاني'], H]).groups, E, { tz: 'Asia/Riyadh', year: 2026, dayOne: { m: 12, d: 19 } });
  assert.equal(again.results + again.live + again.times, 0);
}
console.log('sheets.test.js: المباريات checks passed');

// ---------------------------------------------------------------- المباريات: headings without a day, first-map time
{
  const { parseMapsTab } = await import('./sheets.js');
  const row = (vs, time, n) => ['', '', vs, time, n, 'A', 'B', 'TRANSIT', 'X: 7', 'Y: 0', 'X', 'مكتملة'];
  const p = parseMapsTab([['', 'الدور 16 – اليوم الثالث'], row('A VS B', '21:00', 'المباراة الأولى'), row('A VS B', '23:00', 'المباراة الثانية'),
    ['', '', '', '', 'المباراة الثالثة'], row('C VS D', '22:00', 'المباراة الأولى'),
    ['', 'الربع النهائي'], row('E VS F', '21:00', 'المباراة الأولى'), ['', 'نصف النهائي – 12/23'], row('G VS H', '20:00', 'المباراة الأولى')]);
  const g = Object.fromEntries(p.groups.map((x) => [x.a, x]));
  assert.equal(g.A.time, '21:00', 'a match starts at its first map');
  assert.equal(g.C.day, 3, 'an empty "المباراة الثالثة" row is not a heading');
  assert.equal(g.E.day, null, 'a heading without a day does not keep the previous day');
  assert.deepEqual(g.G.date, { m: 12, d: 23 }, 'a heading can carry a date');
}
console.log('sheets.test.js: heading checks passed');
