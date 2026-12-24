// "Tonight!" on the home page: the final and the third-place match, from the moment both finals' teams are known until
// the final is played, then the champions banner. Times, countdown, live score and results come from the bracket, so
// it updates with every Refresh. Banners come from static-site/spotlight.json (by match id).
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo } from './brand.jsx';
import { Sparkles } from './sparkles.jsx';
import { matchHref } from './matches.jsx';
import { Countdown } from '../pages/Home.jsx';
import { fmtTime, fmtDayLong, dayKey } from '../lib/time.js';
import { Crown, Tv, ArrowRight, Trophy, Medal } from '../icons.js';

// a finished match keeps its winner as the slot index (0 or 1)
const winnerTeam = (m) => (m?.status === 'done' && (m.winner === 0 || m.winner === 1) ? m.slots[m.winner]?.team ?? null : null);

function useBanners() {
  const [b, setB] = useState({});
  useEffect(() => {
    fetch(`spotlight.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
      .then((j) => setB(Object.fromEntries((j?.banners || []).filter((x) => x.match).map((x) => [x.match, x.image])))).catch(() => {});
  }, []);
  return b;
}

function Card({ st, m, big, banner }) {
  const { t, lang } = useLang();
  const { teamById, settings: s } = useData();
  const arrow = { transform: lang === 'ar' ? 'scaleX(-1)' : undefined };
  const [a, z] = m.slots.map((x) => teamById.get(x.team));
  const live = m.status === 'live';
  const done = m.status === 'done';
  const win = done ? teamById.get(winnerTeam(m)) : null;
  const Icon = m.bracket === '3P' ? Medal : Trophy;
  return (
    <div className={`tn-card ${big ? 'big' : ''} ${live ? 'is-live' : ''} ${done ? 'is-done' : ''}`}>
      {banner && <img className="tn-bg" src={banner} alt="" />}
      <Sparkles density={big ? 1.3 : 0.9} />
      <div className="tn-body">
        <div className="tn-top">
          <span className="tn-label"><Icon size={15} />{m.bracket === '3P' ? t('Third place') : t('Grand final')}</span>
          {live ? <span className="chip chip-live">{t('Live')}</span>
            : done ? <span className="chip">{t('Final result')}</span>
              : m.scheduledAt ? <span className="tn-time num">{fmtTime(m.scheduledAt, lang)}</span> : null}
        </div>
        <div className="tn-vs">
          <span className={`tn-team ${win && win === a ? 'won' : ''} ${win && win !== a ? 'lost' : ''}`}><TeamLogo team={a} size={big ? 72 : 56} /><b>{a?.name}</b></span>
          <span className="tn-score num">{m.result?.score ? `${m.result.score[0]} - ${m.result.score[1]}` : 'VS'}</span>
          <span className={`tn-team ${win && win === z ? 'won' : ''} ${win && win !== z ? 'lost' : ''}`}><TeamLogo team={z} size={big ? 72 : 56} /><b>{z?.name}</b></span>
        </div>
        {win && <div className="tn-result"><Crown size={16} />{m.bracket === '3P' ? t('{team} take third place', { team: win.name }) : t('{team} are the champions!', { team: win.name })}</div>}
        <div className="tn-actions">
          <Link to={matchHref(st, m)} className="btn btn-gold btn-sm">{t('Match details')}<ArrowRight style={arrow} /></Link>
          {s.streamUrl && !done && <a href={s.streamUrl} target="_blank" rel="noreferrer" className="btn btn-dark btn-sm"><Tv />{t('Watch the stream')}</a>}
        </div>
      </div>
    </div>
  );
}

export function Tonight() {
  const { t, lang } = useLang();
  const { stages, teamById } = useData();
  const banners = useBanners();
  const st = stages[0];
  if (!st || st.type !== 'single_elim') return null;
  const W = st.matches.filter((m) => m.bracket === 'W');
  const fin = W.find((m) => m.round === Math.max(...W.map((x) => x.round)));
  const third = st.matches.find((m) => m.bracket === '3P');
  if (!fin || !fin.slots.every((x) => teamById.get(x.team))) return null;
  const list = [fin, third].filter((m) => m && m.slots.every((x) => teamById.get(x.team)));
  const champ = fin.status === 'done' ? teamById.get(winnerTeam(fin)) : null;
  // after the final: the champions banner for three days, then nothing
  if (champ && fin.scheduledAt && Date.now() - Date.parse(fin.scheduledAt) > 3 * 864e5) return null;
  const times = list.map((m) => m.scheduledAt).filter(Boolean).sort();
  const first = times.find((x) => Date.parse(x) > Date.now()) && list.every((m) => m.status !== 'live') ? times.find((x) => Date.parse(x) > Date.now()) : null;
  const today = times[0] && dayKey(times[0]) === dayKey(new Date().toISOString());
  const later = times[0] && !today && Date.parse(times[0]) > Date.now();
  const live = list.some((m) => m.status === 'live');
  return (
    <section className={`section tonight ${champ ? 'champ' : ''}`}>
      {champ ? (
        <div className="tn-champ"><Crown size={30} /><TeamLogo team={champ} size={64} /><div><div className="eyebrow">{t('Arab Heroes · Detonation')}</div><h2>{t('{team} are the champions!', { team: champ.name })}</h2></div></div>
      ) : (
        <div className="tn-head">
          <h2 className="tn-title"><span className="live-dot" />{later ? fmtDayLong(times[0], lang) : t('Tonight!')} <span className="tn-sub">{t('The grand final')}</span></h2>
          {first && !live && <Countdown to={first} />}
        </div>
      )}
      <div className="tn-grid">{list.map((m) => <Card key={m.id} st={st} m={m} big={m === fin} banner={banners[m.id]} />)}</div>
    </section>
  );
}
