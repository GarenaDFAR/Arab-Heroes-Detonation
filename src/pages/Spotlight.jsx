// Tournament stats: the final standings, the headline numbers, records, every team's record, the map pool, round by
// round, the champion's road and the tournament banners. Everything is worked out from the bracket's results, so it
// follows the spreadsheet through Refresh. Map-level numbers come from matches with map scores (Round of 16 onwards);
// match and series numbers include the preliminaries.
import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData, roundName, mapName } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo } from '../components/brand.jsx';
import { matchHref } from '../components/matches.jsx';
import { standingsOf } from '../components/standings.jsx';
import { KillBoard, useKills } from '../components/killboard.jsx';
import { fmtDate } from '../lib/time.js';
import { Trophy, Crown, Crosshair, X, Swords, MapIcon, Target, Zap, Flag, CalendarDays, Ban, Users, Layers } from '../icons.js';

const winIdx = (m) => (m.winner === 0 || m.winner === 1 ? m.winner : null);
const played = (m) => m.status === 'done' && !m.ghost && winIdx(m) != null;

function useBanners() {
  const [b, setB] = useState([]);
  useEffect(() => { fetch(`spotlight.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => setB(j?.banners || [])).catch(() => {}); }, []);
  return b;
}

function compute(st, settings, tz) {
  const done = st.matches.filter(played);
  const real = done.filter((m) => !m.result?.forfeit);
  const team = new Map();
  const T = (id) => { if (!team.has(id)) team.set(id, { id, mw: 0, ml: 0, gw: 0, gl: 0, rw: 0, rl: 0, maps: 0, ff: 0 }); return team.get(id); };
  const maps = new Map(); const rounds = new Map();
  const quit = []; let games = 0, mapsWithScore = 0, roundsTotal = 0, flawless = 0, sweeps = 0, deciders = 0, overtime = 0, longest = null, withdrawals = 0;
  const days = new Set();
  for (const m of done) {
    const ids = m.slots.map((s) => s.team); const w = winIdx(m);
    if (m.scheduledAt) days.add(new Date(m.scheduledAt).toLocaleDateString('en-CA', { timeZone: tz }));
    const R = rounds.get(`${m.bracket}${m.round}`) || { bracket: m.bracket, round: m.round, matches: 0, maps: 0, rounds: 0 };
    rounds.set(`${m.bracket}${m.round}`, R);
    if (m.result?.forfeit) { withdrawals++; quit.push(ids[1 - w]); T(ids[w]).mw++; T(ids[1 - w]).ml++; T(ids[1 - w]).ff++; continue; }
    R.matches++;
    T(ids[w]).mw++; T(ids[1 - w]).ml++;
    const sc = m.result?.score || [0, 0];
    games += sc[0] + sc[1]; R.maps += sc[0] + sc[1];
    ids.forEach((id, i) => { T(id).gw += sc[i]; T(id).gl += sc[1 - i]; });
    if (Math.min(...sc) === 0) sweeps++;
    const bo = Math.max(...sc) * 2 - 1;
    if (sc[0] + sc[1] === bo && bo > 1) deciders++;
    for (const g of m.result?.games || []) {
      if (!g?.r) continue;
      if (!g.map) { withdrawals++; quit.push(ids[1 - w]); games--; R.maps--; continue; } // a map a team withdrew from: not played
      mapsWithScore++;
      const tot = g.r[0] + g.r[1]; roundsTotal += tot; R.rounds += tot;
      ids.forEach((id, i) => { T(id).rw += g.r[i]; T(id).rl += g.r[1 - i]; T(id).maps++; });
      if (Math.min(...g.r) === 0) flawless++;
      if (Math.max(...g.r) > 7) overtime++;
      const M = maps.get(g.map) || { id: g.map, played: 0, rounds: 0, flawless: 0, ot: 0, best: null };
      M.played++; M.rounds += tot; if (Math.min(...g.r) === 0) M.flawless++; if (Math.max(...g.r) > 7) M.ot++;
      maps.set(g.map, M);
      if (!longest || tot > longest.tot) longest = { tot, g, ids, m };
    }
  }
  const teams = [...team.values()].map((x) => ({ ...x, diff: x.rw - x.rl }));
  const top = (key, list = teams) => { const best = Math.max(...list.map((x) => x[key])); return { ids: list.filter((x) => x[key] === best).map((x) => x.id), n: best }; };
  return {
    matches: real.length, quit, games, mapsWithScore, roundsTotal, flawless, sweeps, deciders, overtime, withdrawals, days: days.size,
    longest, teams, maps: [...maps.values()].sort((a, b) => b.played - a.played),
    rounds: [...rounds.values()].sort((a, b) => (a.bracket === '3P') - (b.bracket === '3P') || a.round - b.round),
    mostMaps: top('gw'), mostRounds: top('rw'), bestDiff: top('diff'),
  };
}

export default function Stats() {
  const { t, lang, L } = useLang();
  const { stages, teamById, settings: s, state } = useData();
  const banners = useBanners();
  const kills = useKills();
  const [zoom, setZoom] = useState(null);
  const [sort, setSort] = useState('place');
  const [tab, setTab] = useState('overview');
  useEffect(() => {
    if (!zoom) return undefined;
    const k = (e) => e.key === 'Escape' && setZoom(null);
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [zoom]);
  const st = stages[0];
  const S = useMemo(() => (st ? compute(st, s, s.timezone || 'Asia/Riyadh') : null), [st, s]);
  if (!st || !S) return null;
  const name = (id) => teamById.get(id)?.name || '—';
  const rn = (bracket, round) => { const n = roundName(st, bracket, round, t); const p = n.split(' · '); return p.length === 2 ? p[lang === 'ar' ? 0 : 1] : n; };
  const rows = standingsOf(st);
  const placeOf = new Map(); (rows || []).forEach((r) => r.teams.forEach((id) => placeOf.set(id, r)));
  const teamRows = [...S.teams].sort((a, b) => {
    if (sort === 'place') return (placeOf.get(a.id)?.from ?? 99) - (placeOf.get(b.id)?.from ?? 99) || b.diff - a.diff;
    return b[sort] - a[sort] || (placeOf.get(a.id)?.from ?? 99) - (placeOf.get(b.id)?.from ?? 99);
  });
  const champId = rows?.[0]?.teams[0];
  const road = champId != null ? st.matches.filter((m) => played(m) && m.bracket === 'W' && m.slots.some((x) => x.team === champId)).sort((a, b) => a.round - b.round) : [];
  const tiles = [
    { icon: Users, k: t('Teams'), v: state.counts.approved },
    { icon: Swords, k: t('Matches played'), v: S.matches },
    { icon: Layers, k: t('Maps played'), v: S.games },
    { icon: Target, k: t('Rounds played'), v: S.roundsTotal, sub: t('from the Round of 16') },
    { icon: CalendarDays, k: t('Match days'), v: S.days },
    { icon: Ban, k: t('Withdrawals'), v: S.withdrawals, sub: S.quit.map(name).join(' · ') },
  ];
  const lg = S.longest && (() => { const g = S.longest.g; const w = g.r[0] > g.r[1] ? 0 : 1; return { v: `${g.r[w]} - ${g.r[1 - w]}`, sub: `${name(S.longest.ids[w])} ${t('vs')} ${name(S.longest.ids[1 - w])} · ${mapName(s, g.map)} · ${rn(S.longest.m.bracket, S.longest.m.round)}` }; })();
  const records = [
    { icon: Trophy, k: t('Most maps won'), v: S.mostMaps.ids.map(name).join(' · '), sub: t('{n} maps', { n: S.mostMaps.n }), teams: S.mostMaps.ids },
    { icon: Zap, k: t('Most rounds won'), v: S.mostRounds.ids.map(name).join(' · '), sub: t('{n} rounds', { n: S.mostRounds.n }), teams: S.mostRounds.ids },
    { icon: Target, k: t('Best round difference'), v: S.bestDiff.ids.map(name).join(' · '), sub: `+${S.bestDiff.n}`, teams: S.bestDiff.ids },
    S.maps[0] && { icon: MapIcon, k: t('Most played map'), v: mapName(s, S.maps[0].id), sub: t('{n} times', { n: S.maps[0].played }) },
    lg && { icon: Swords, k: t('Longest map'), v: <span dir="ltr">{lg.v}</span>, sub: lg.sub },
    { icon: Crown, k: t('Clean sweeps'), v: S.sweeps, sub: t('series won without dropping a map') },
    { icon: Flag, k: t('Went the distance'), v: S.deciders, sub: t('series decided in the last map') },
    { icon: Target, k: t('Flawless maps'), v: S.flawless, sub: t('maps won 7–0') },
    { icon: Zap, k: t('Overtime maps'), v: S.overtime, sub: t('maps past 7 rounds') },
  ].filter(Boolean);
  const Th = ({ k, children }) => <th><button type="button" className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{children}</button></th>;

  const champ = teamById.get(champId);
  const fin = st.matches.find((m) => m.bracket === 'W' && m.round === Math.max(...st.matches.filter((x) => x.bracket === 'W').map((x) => x.round)));
  const finSc = fin?.result?.score; const finI = fin ? fin.slots.findIndex((x) => x.team === champId) : -1;
  const finOpp = fin && finI > -1 ? teamById.get(fin.slots[1 - finI].team) : null;
  const mvpTeam = kills?.mvp ? state.teams.find((x) => x.name === kills.mvp.team) : null;
  const TABS = [['overview', t('Overview')], ['teams', t('Teams')], ['players', t('Players')], ['maps', t('Maps')], ['gallery', t('Gallery')]];
  const Tile = ({ x }) => (
    <div className="spot-stat"><span className="k"><x.icon size={14} />{x.k}</span><span className="v num">{x.teams?.map((id) => <TeamLogo key={id} team={teamById.get(id)} size={26} />)}{x.v}</span>{x.sub && <span className="sub">{x.sub}</span>}</div>
  );

  return (
    <div className="wrap spot" style={{ paddingTop: 34, paddingBottom: 80 }}>
      <div className="kol-head">
        <div>
          <div className="eyebrow">{L(s, 'name')}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('Tournament stats')}</h1>
          <p className="muted">{s.startDate ? `${fmtDate(s.startDate, lang)}${s.endDate ? ` – ${fmtDate(s.endDate, lang)}` : ''} · ` : ''}{t('Everything about the tournament, from the preliminaries to the final.')}</p>
        </div>
      </div>

      <div className="stat-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>)}
      </div>

      {tab === 'overview' && (
        <>
          <div className="ov-heroes">
            {champ && (
              <Link to={`/teams/${champ.id}`} className="ov-card champ">
                <span className="ov-label"><Crown size={15} />{t('Champions')}</span>
                <TeamLogo team={champ} size={84} />
                <b>{champ.name}</b>
                {finSc && finOpp && <span className="ov-sub num" dir="auto">{t('Final')}: {finSc[finI]} – {finSc[1 - finI]} {t('vs')} {finOpp.name}</span>}
              </Link>
            )}
            {kills?.mvp && (
              <button type="button" className="ov-card mvp" onClick={() => setTab('players')}>
                <span className="ov-label"><Crosshair size={15} />MVP</span>
                <TeamLogo team={mvpTeam} size={84} />
                <b>{kills.mvp.name}</b>
                <span className="ov-sub num">{kills.mvp.team} · {kills.mvp.kills} {t('kills')}</span>
              </button>
            )}
          </div>
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('In numbers')}</h2></div>
            <div className="spot-stats">{tiles.map((x, i) => <Tile key={i} x={x} />)}</div>
          </section>
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('Records')}</h2></div>
            <div className="spot-stats">{records.map((x, i) => <Tile key={i} x={x} />)}</div>
          </section>
        </>
      )}

      {tab === 'teams' && (
        <>
          <section className="section">
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 13.5 }}>{t('Final placement and each team\'s record. Tap a column to sort.')}</p>
            <div className="stat-table-wrap">
              <table className="stat-table">
                <thead><tr>
                  <Th k="place">#</Th><th className="tl">{t('Team')}</th>
                  <Th k="mw">{t('Matches')}</Th><Th k="gw">{t('Maps')}</Th><Th k="rw">{t('Rounds')}</Th><Th k="diff">+/-</Th>
                </tr></thead>
                <tbody>
                  {teamRows.map((x) => (
                    <tr key={x.id} className={x.id === champId ? 'champ' : ''}>
                      <td className="num" dir="ltr">{placeOf.get(x.id)?.place ?? '—'}</td>
                      <td className="tl"><Link to={`/teams/${x.id}`} className="stat-team"><TeamLogo team={teamById.get(x.id)} size={24} />{name(x.id)}{x.id === champId && <Crown size={14} color="var(--gold)" />}</Link></td>
                      <td className="num" dir="ltr">{x.mw}–{x.ml}{x.ff ? <small> ({t('forfeit')})</small> : null}</td>
                      <td className="num" dir="ltr">{x.gw}–{x.gl}</td>
                      <td className="num" dir="ltr">{x.maps ? `${x.rw}–${x.rl}` : '—'}</td>
                      <td dir="ltr" className={`num ${x.diff > 0 ? 'pos' : x.diff < 0 ? 'neg' : ''}`}>{x.maps ? (x.diff > 0 ? `+${x.diff}` : x.diff) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted" style={{ margin: '10px 0 0', fontSize: 12.5 }}>{t('Rounds count from the Round of 16, the first round with map scores.')}</p>
          </section>
          {road.length > 0 && (
            <section className="section">
              <div className="section-head"><h2 className="section-title">{t("Champion's road")}</h2></div>
              <div className="spot-road" style={{ maxWidth: 640 }}>
                <div className="spot-road-head"><TeamLogo team={champ} size={40} /><b>{name(champId)}</b><Crown size={18} color="var(--gold)" /></div>
                {road.map((m) => {
                  const i = m.slots.findIndex((x) => x.team === champId); const opp = teamById.get(m.slots[1 - i].team); const sc = m.result?.score || [0, 0];
                  return (
                    <Link key={m.id} to={matchHref(st, m)} className="spot-road-row">
                      <span className="r">{rn(m.bracket, m.round)}</span>
                      <span className="o"><TeamLogo team={opp} size={22} />{opp?.name}</span>
                      <span className="s num" dir="ltr">{sc[i]} - {sc[1 - i]}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'players' && <section className="section"><div className="section-head"><h2 className="section-title">{t('Top kills')}</h2></div><KillBoard kills={kills} /></section>}

      {tab === 'maps' && (
        <>
          {S.maps.length > 0 && (
            <section className="section">
              <div className="section-head"><h2 className="section-title">{t('Map pool')}</h2></div>
              <div className="stat-maps">
                {S.maps.map((M) => {
                  const mp = (s.maps || []).find((x) => x.id === M.id);
                  return (
                    <div key={M.id} className="stat-map">
                      {mp?.image ? <img src={mp.image} alt="" /> : <span className="ph"><MapIcon /></span>}
                      <div className="stat-map-body">
                        <b>{mapName(s, M.id)}</b>
                        <div className="stat-map-nums">
                          <span><em className="num">{M.played}</em>{t('times played')}</span>
                          <span><em className="num">{(M.rounds / M.played).toFixed(1)}</em>{t('rounds per map')}</span>
                          <span><em className="num">{M.flawless}</em>{t('7–0 maps')}</span>
                          <span><em className="num">{M.ot}</em>{t('overtime')}</span>
                        </div>
                        <span className="stat-bar"><i style={{ width: `${(M.played / S.mapsWithScore) * 100}%` }} /></span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('Round by round')}</h2></div>
            <div className="stat-table-wrap">
              <table className="stat-table">
                <thead><tr><th className="tl">{t('Round')}</th><th>{t('Matches')}</th><th>{t('Maps')}</th><th>{t('Rounds')}</th></tr></thead>
                <tbody>{S.rounds.map((R) => (
                  <tr key={`${R.bracket}${R.round}`}><td className="tl">{rn(R.bracket, R.round)}</td><td className="num">{R.matches}</td><td className="num">{R.maps}</td><td className="num">{R.rounds || '—'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'gallery' && banners.length > 0 && (
        <section className="section">
          <div className="spot-gallery">{banners.map((b) => <button key={b.id} type="button" className="spot-banner" onClick={() => setZoom(b)}><img src={b.image} alt="" loading="lazy" /></button>)}</div>
        </section>
      )}

      {zoom && (
        <div className="kol-modal" role="dialog" aria-modal="true" onClick={() => setZoom(null)}>
          <div className="spot-zoom" onClick={(e) => e.stopPropagation()}>
            <img src={zoom.image} alt="" />
            <div className="kol-player-bar">
              <a href={zoom.image} download className="btn btn-ghost btn-sm">{t('Download')}</a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setZoom(null)}><X />{t('Close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
