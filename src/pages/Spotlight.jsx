// Spotlight: the tournament's showcase page. Banners from static-site/spotlight.json (a banner tied to a match shows its
// time, countdown, live score and result), the podium once the final is played (or the finalists' road to the final),
// and tournament stats worked out from the results.
import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData, roundName, mapName } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo } from '../components/brand.jsx';
import { matchHref } from '../components/matches.jsx';
import { Countdown } from './Home.jsx';
import { fmtDayLong, fmtTime } from '../lib/time.js';
import { Star, Trophy, Medal, Crown, Tv, ArrowRight, X, Swords, MapIcon, Target, Zap, Flag } from '../icons.js';

// a finished match keeps its winner as the slot index (0 or 1)
const winnerTeam = (m) => (m?.status === 'done' && (m.winner === 0 || m.winner === 1) ? m.slots[m.winner]?.team ?? null : null);

// custom round names hold both languages ("دور الـ16 · Round of 16"): keep the visitor's
const rname = (st, m, t, lang) => { const n = roundName(st, m.bracket, m.round, t); const p = n.split(' · '); return p.length === 2 ? p[lang === 'ar' ? 0 : 1] : n; };

function useSpotlight() {
  const [data, setData] = useState(null);
  useEffect(() => {
    fetch(`spotlight.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData({ banners: [] }));
  }, []);
  return data;
}

function Feature({ b, st, m, onZoom }) {
  const { t, lang } = useLang();
  const { teamById, settings: s } = useData();
  const arrow = { transform: lang === 'ar' ? 'scaleX(-1)' : undefined };
  const [a, z] = m ? m.slots.map((x) => teamById.get(x.team)) : [];
  const done = m?.status === 'done';
  const live = m?.status === 'live';
  const future = m?.scheduledAt && Date.parse(m.scheduledAt) > Date.now();
  const win = done ? teamById.get(winnerTeam(m)) : null;
  const title = lang === 'ar' ? b.title : b.titleEn || b.title;
  return (
    <article className={`spot-feature ${live ? 'is-live' : ''}`}>
      <button type="button" className="spot-banner" onClick={() => onZoom(b)} aria-label={title}>
        <img src={b.image} alt={title || ''} loading="lazy" />
      </button>
      {m && (
        <div className="spot-info">
          <div className="spot-row">
            <span className="eyebrow">{rname(st, m, t, lang)}</span>
            {live ? <span className="chip chip-live">{t('Live')}</span> : done ? <span className="chip">{t('Final result')}</span> : null}
          </div>
          <div className="spot-vs">
            <span className={`spot-team ${win && win === a ? 'won' : ''}`}><TeamLogo team={a} size={44} /><b>{a?.name || t('TBD')}</b></span>
            <span className="spot-score num">{m.result ? `${m.result.score[0]} - ${m.result.score[1]}` : 'VS'}</span>
            <span className={`spot-team ${win && win === z ? 'won' : ''}`}><TeamLogo team={z} size={44} /><b>{z?.name || t('TBD')}</b></span>
          </div>
          {win ? <div className="spot-winner"><Crown size={16} />{m.bracket === '3P' ? t('{team} take third place', { team: win.name }) : t('{team} are the champions!', { team: win.name })}</div>
            : m.scheduledAt ? <div className="spot-when">{fmtDayLong(m.scheduledAt, lang)} · <span className="num">{fmtTime(m.scheduledAt, lang)}</span></div>
              : <div className="spot-when">{t('Time to be announced')}</div>}
          {future && !live && !done && <Countdown to={m.scheduledAt} />}
          <div className="spot-actions">
            <Link to={matchHref(st, m)} className="btn btn-gold btn-sm">{t('Match details')}<ArrowRight style={arrow} /></Link>
            {s.streamUrl && !done && <a href={s.streamUrl} target="_blank" rel="noreferrer" className="btn btn-dark btn-sm"><Tv />{t('Live stream')}</a>}
          </div>
        </div>
      )}
    </article>
  );
}

function stats(st, settings) {
  const played = st.matches.filter((m) => m.status === 'done' && !m.ghost && m.result && !m.result.forfeit);
  const maps = new Map(); const mapWins = new Map(); const rounds = new Map();
  let games = 0, roundsTotal = 0, flawless = 0, sweeps = 0, closest = null;
  for (const m of played) {
    const ids = m.slots.map((x) => x.team);
    if (m.result.score && Math.min(...m.result.score) === 0 && Math.max(...m.result.score) >= 2) sweeps++;
    for (const g of m.result.games || []) {
      if (!g?.r || !g.map) continue; // a map not played (a team withdrew) has no map name
      games++; roundsTotal += g.r[0] + g.r[1];
      if (g.map) maps.set(g.map, (maps.get(g.map) || 0) + 1);
      const w = g.r[0] > g.r[1] ? 0 : 1;
      mapWins.set(ids[w], (mapWins.get(ids[w]) || 0) + 1);
      ids.forEach((id, i) => rounds.set(id, (rounds.get(id) || 0) + g.r[i]));
      if (Math.min(...g.r) === 0) flawless++;
      const tot = g.r[0] + g.r[1];
      if (!closest || tot > closest.tot || (tot === closest.tot && Math.abs(g.r[0] - g.r[1]) < closest.diff)) closest = { tot, diff: Math.abs(g.r[0] - g.r[1]), g, ids, m };
    }
  }
  const top = (mp) => [...mp.entries()].sort((x, y) => y[1] - x[1])[0];
  // every team sharing the top value (ties)
  const tops = (mp) => { const best = Math.max(0, ...mp.values()); return best ? { ids: [...mp.keys()].filter((k) => mp.get(k) === best), n: best } : null; };
  const topMap = top(maps);
  return { matches: played.length, games, rounds: roundsTotal, flawless, sweeps, closest, topMap: topMap && { name: mapName(settings, topMap[0]), n: topMap[1] }, topWins: tops(mapWins), topRounds: tops(rounds) };
}

export default function Spotlight() {
  const { t, lang } = useLang();
  const { stages, teamById, settings: s, state } = useData();
  const data = useSpotlight();
  const [zoom, setZoom] = useState(null);
  useEffect(() => {
    if (!zoom) return undefined;
    const k = (e) => e.key === 'Escape' && setZoom(null);
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [zoom]);
  const st = stages[0];
  const S = useMemo(() => (st ? stats(st, s) : null), [st, s]);
  if (!st) return null;
  const byId = (id) => st.matches.find((m) => m.id === id);
  const banners = data?.banners || [];
  const featured = banners.filter((b) => b.match && byId(b.match));
  const gallery = banners.filter((b) => !b.match || !byId(b.match));
  const W = st.matches.filter((m) => m.bracket === 'W');
  const finalM = W.find((m) => m.round === Math.max(...W.map((x) => x.round)));
  const thirdM = st.matches.find((m) => m.bracket === '3P');
  const res = (m, i) => { const w = winnerTeam(m); return w == null ? null : i === 0 ? w : m.slots.map((x) => x.team).find((x) => x !== w); };
  const podium = [[res(finalM, 0), t('Champion'), Trophy], [res(finalM, 1), t('Runner-up'), Medal], [res(thirdM, 0), t('Third place'), Medal]];
  const finalists = finalM ? finalM.slots.map((x) => teamById.get(x.team)).filter(Boolean) : [];
  const road = (tm) => st.matches.filter((m) => m.status === 'done' && m.bracket === 'W' && m.slots.some((x) => x.team === tm.id) && m.result)
    .sort((x, y) => x.round - y.round)
    .map((m) => { const i = m.slots.findIndex((x) => x.team === tm.id); return { m, opp: teamById.get(m.slots[1 - i].team), sc: [m.result.score[i], m.result.score[1 - i]] }; });
  const name = (id) => teamById.get(id)?.name || '—';
  const tiles = S && [
    { icon: Swords, k: t('Matches played'), v: S.matches },
    { icon: MapIcon, k: t('Maps played'), v: S.games },
    { icon: Target, k: t('Rounds played'), v: S.rounds },
    { icon: Flag, k: t('Teams'), v: state.counts.approved },
    S.topMap && { icon: MapIcon, k: t('Most played map'), v: S.topMap.name, sub: t('{n} times', { n: S.topMap.n }) },
    S.topWins && { icon: Trophy, k: t('Most maps won'), v: S.topWins.ids.map(name).join(' · '), sub: t('{n} maps', { n: S.topWins.n }), teams: S.topWins.ids },
    S.topRounds && { icon: Zap, k: t('Most rounds won'), v: S.topRounds.ids.map(name).join(' · '), sub: t('{n} rounds', { n: S.topRounds.n }), teams: S.topRounds.ids },
    { icon: Crown, k: t('Clean sweeps'), v: S.sweeps, sub: t('series won without dropping a map') },
    { icon: Target, k: t('Flawless maps'), v: S.flawless, sub: t('maps won 7–0') },
    S.closest && (() => { const g = S.closest.g; const w = g.r[0] > g.r[1] ? 0 : 1; return { icon: Swords, k: t('Longest map'), v: <span dir="ltr">{g.r[w]} - {g.r[1 - w]}</span>, sub: `${name(S.closest.ids[w])} ${t('vs')} ${name(S.closest.ids[1 - w])} · ${mapName(s, g.map)}` }; })(),
  ].filter(Boolean);
  const arrow = { transform: lang === 'ar' ? 'scaleX(-1)' : undefined };

  return (
    <div className="wrap spot" style={{ paddingTop: 34, paddingBottom: 80 }}>
      <div className="kol-head">
        <div>
          <div className="eyebrow">{t('Spotlight')}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('Spotlight')}</h1>
          <p className="muted">{t('The big matches, the champions and the numbers of Arab Heroes · Detonation.')}</p>
        </div>
      </div>

      {featured.length > 0 && (
        <section className="spot-features">{featured.map((b) => <Feature key={b.id} b={b} st={st} m={byId(b.match)} onZoom={setZoom} />)}</section>
      )}

      {podium[0][0] ? (
        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Champions')}</h2></div>
          <div className="spot-podium">
            {podium.map(([id, label, Icon], i) => (
              <div key={i} className={`spot-place p${i + 1}`}>
                <Icon size={22} />
                <TeamLogo team={teamById.get(id)} size={i === 0 ? 84 : 64} />
                <b>{id ? name(id) : t('TBD')}</b>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </section>
      ) : finalists.length === 2 && (
        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Road to the final')}</h2><Link to="/bracket" className="btn btn-quiet btn-sm">{t('Bracket')}<ArrowRight style={arrow} /></Link></div>
          <div className="spot-roads">
            {finalists.map((tm) => (
              <div key={tm.id} className="spot-road">
                <div className="spot-road-head"><TeamLogo team={tm} size={40} /><b>{tm.name}</b></div>
                {road(tm).map(({ m, opp, sc }) => (
                  <Link key={m.id} to={matchHref(st, m)} className="spot-road-row">
                    <span className="r">{rname(st, m, t, lang)}</span>
                    <span className="o"><TeamLogo team={opp} size={22} />{opp?.name}</span>
                    <span className="s num" dir="ltr">{sc[0]} - {sc[1]}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}

      {tiles?.length > 0 && (
        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Tournament stats')}</h2></div>
          <p className="muted" style={{ margin: '-6px 0 14px', fontSize: 13.5 }}>{t('Maps and rounds are counted from the Round of 16, the first round with map scores in the sheet.')}</p>
          <div className="spot-stats">
            {tiles.map((x, i) => (
              <div key={i} className="spot-stat">
                <span className="k"><x.icon size={14} />{x.k}</span>
                <span className="v num">{x.teams?.map((id) => <TeamLogo key={id} team={teamById.get(id)} size={26} />)}{x.v}</span>
                {x.sub && <span className="sub">{x.sub}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      {gallery.length > 0 && (
        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Gallery')}</h2></div>
          <div className="spot-gallery">{gallery.map((b) => <button key={b.id} type="button" className="spot-banner" onClick={() => setZoom(b)}><img src={b.image} alt="" loading="lazy" /></button>)}</div>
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
