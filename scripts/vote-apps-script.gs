// Predict the winner: votes cast on the website, saved in the spreadsheet's "Vote" tab.
// Paste this into the spreadsheet: Extensions → Apps Script, then Deploy → New deployment → Web app
// (Execute as: Me, Who has access: Anyone). The site sends ?action=vote&poll=final|third&team=<name>&voter=<id>,
// and ?action=counts for the totals. The teams and the closing times come from the site's own state.json.
const SITE = 'https://garenadfar.github.io/Arab-Heroes-Detonation/state.json';
const TAB_ID = 509294428; // the "Vote" tab

function tab_() {
  const sh = SpreadsheetApp.getActive().getSheets().find((s) => s.getSheetId() === TAB_ID);
  if (sh.getLastRow() === 0) sh.appendRow(['Time', 'Poll', 'Team', 'Voter']);
  return sh;
}

function polls_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('polls');
  if (hit) return JSON.parse(hit);
  const s = JSON.parse(UrlFetchApp.fetch(SITE + '?t=' + Date.now()).getContentText());
  const names = {};
  s.teams.forEach((t) => { names[t.id] = t.name; });
  const st = s.stages[0];
  const W = st.matches.filter((m) => m.bracket === 'W');
  const last = Math.max.apply(null, W.map((m) => m.round));
  const out = {};
  [['final', W.find((m) => m.round === last)], ['third', st.matches.find((m) => m.bracket === '3P')]].forEach((p) => {
    const m = p[1];
    if (!m) return;
    const started = m.status === 'done' || !!m.live || (m.scheduledAt && Date.parse(m.scheduledAt) <= Date.now());
    out[p[0]] = { teams: m.slots.map((x) => names[x.team]).filter(Boolean), open: !started && m.slots.every((x) => names[x.team]) };
  });
  cache.put('polls', JSON.stringify(out), 120);
  return out;
}

function counts_(polls) {
  const rows = tab_().getDataRange().getValues().slice(1);
  const latest = {};
  rows.forEach((r) => { if (r[1] && r[3]) latest[r[1] + '|' + r[3]] = { poll: r[1], team: r[2] }; });
  const out = {};
  Object.keys(polls).forEach((k) => {
    const votes = {};
    polls[k].teams.forEach((t) => { votes[t] = 0; });
    let total = 0;
    Object.keys(latest).forEach((key) => {
      const v = latest[key];
      if (v.poll === k && votes[v.team] !== undefined) { votes[v.team]++; total++; }
    });
    out[k] = { open: polls[k].open, total: total, teams: polls[k].teams.map((t) => ({ name: t, votes: votes[t] })) };
  });
  return out;
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const res = { ok: true };
  try {
    const polls = polls_();
    if (p.action === 'vote') {
      const poll = polls[p.poll];
      if (!poll) throw new Error('unknown poll');
      if (!poll.open) throw new Error('closed');
      if (poll.teams.indexOf(p.team) < 0) throw new Error('unknown team');
      if (!/^[a-z0-9]{8,40}$/i.test(p.voter || '')) throw new Error('bad voter');
      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try { tab_().appendRow([new Date(), p.poll, p.team, p.voter]); } finally { lock.releaseLock(); }
    }
    res.polls = counts_(polls);
  } catch (err) {
    res.ok = false;
    res.error = String(err.message || err);
    try { res.polls = counts_(polls_()); } catch (e2) { /* nothing */ }
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}
