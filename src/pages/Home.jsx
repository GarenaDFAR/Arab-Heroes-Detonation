import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo, logoOf, TICKET_IMG, HERO_IMG, HERO_SRCSET, PRIZE_ART } from '../components/brand.jsx';
import { MatchRow } from '../components/matches.jsx';
import { Empty } from '../components/ui.jsx';
import { stageWinner, estimateStage } from '../../shared/engine.js';
import { DEFAULT_PRIZES } from '../../shared/prizes.js';
import { fmtDate } from '../lib/time.js';
import { ArrowRight, Network, CalendarDays, Trophy, Crown, Dices, MapIcon, Tv } from '../icons.js';

export function stageSummary(st, t) {
  const c = st.config || {};
  if (st.type === 'round_robin') return t('{g} groups · round robin · Bo{bo} · top {a} advance', { g: st.groups?.length || c.groups, bo: c.bestOf, a: c.advance });
  if (st.type === 'swiss') return t('Swiss · {r} rounds · Bo{bo} · top {a} advance', { r: c.rounds, bo: c.bestOf, a: c.advance });
  if (st.type === 'double_elim') return t('Double elimination · Bo{bo} · final Bo{f}', { bo: c.bestOf, f: c.finalBestOf });
  return t('Single elimination · Bo{bo} · final Bo{f}', { bo: c.bestOf, f: c.finalBestOf });
}

function Countdown({ to }) {
  const { t } = useLang();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const d = Math.max(0, Date.parse(to) - now);
  const parts = [[Math.floor(d / 864e5), t('days')], [Math.floor(d / 36e5) % 24, t('hrs')], [Math.floor(d / 6e4) % 60, t('min')], [Math.floor(d / 1e3) % 60, t('sec')]];
  return (
    <div className="countdown" dir="ltr">
      {parts.map(([v, l]) => <span key={l}><b className="num">{String(v).padStart(2, '0')}</b><small>{l}</small></span>)}
    </div>
  );
}

export default function Home() {
  const { t, L, lang } = useLang();
  const { settings: s, state, matches, stages, teamById } = useData();
  const live = matches.filter((x) => x.m.status === 'live');
  const upcoming = matches
    .filter((x) => x.m.status === 'ready' || (x.m.status === 'pending' && x.m.scheduledAt))
    .sort((a, b) => (Date.parse(a.m.scheduledAt || '9999') - Date.parse(b.m.scheduledAt || '9999')) || a.st.idx - b.st.idx)
    .slice(0, 5);
  const results = matches.filter((x) => x.m.status === 'done')
    .sort((a, b) => Date.parse(b.m.scheduledAt || 0) - Date.parse(a.m.scheduledAt || 0) || b.st.idx - a.st.idx)
    .slice(0, 5);
  const last = stages[stages.length - 1];
  const champ = last && last.status !== 'setup' ? teamById.get(stageWinner(last)) : null;
  const liveStage = stages.find((x) => x.status === 'live' && !x.complete);
  const drawing = stages.find((x) => x.draw?.status === 'running');
  const startsLater = s.startDate && Date.parse(s.startDate) > Date.now();
  const arrow = { transform: lang === 'ar' ? 'scaleX(-1)' : undefined };
  const prizes = (s.prizes ?? DEFAULT_PRIZES).filter((p) => p.amount);
  const prizeArt = String(s.prizeAmount || '').replace(/\D/g, '') === PRIZE_ART.digits;

  return (
    <>
      <section className="hero">
        <div className="hero-bg">
          {s.heroImage
            ? <img src={s.heroImage} alt="" fetchPriority="high" />
            : <img src={HERO_IMG} srcSet={HERO_SRCSET} sizes="100vw" alt="" fetchPriority="high" />}
        </div>
        <div className="wrap">
          {champ && (
            <div className="row" style={{ justifyContent: 'center', marginBottom: 26 }}>
              <div className="live-banner" style={{ borderColor: 'var(--gold)', background: 'linear-gradient(90deg, rgba(226,196,143,.2), rgba(226,196,143,.03))' }}>
                <Crown color="var(--gold)" /><TeamLogo team={champ} size={30} />
                <b>{t('{team} are the champions!', { team: champ.name })}</b>
              </div>
            </div>
          )}
          <div className="hero-grid">
          <div className="hero-logo"><div className="hero-emblem"><img src={logoOf(s)} alt={L(s, 'name')} fetchPriority="high" /></div></div>
          {s.prizeAmount && (
            <div className="hero-prize">
              <span className="prize-label">{t('Prize pool')}</span>
              {prizeArt
                ? <img className="prize-art" src={PRIZE_ART.src} width={PRIZE_ART.width} height={PRIZE_ART.height} alt={s.prizeAmount} />
                : <span className="prize-amount metal num" dir="ltr">{s.prizeAmount}</span>}
              <span className="prize-unit"><img src={TICKET_IMG} alt="" />{L(s, 'prizeUnit')}</span>
            </div>
          )}
          <div className="hero-copy">
          <h1 className="hero-tagline metal">{L(s, 'tagline')}</h1>
          <div><span className="modebar"><span>{t('Game mode:')}</span><span className="red">{L(s, 'modeLabel')}</span></span></div>
          <div className="hero-cta">
            {drawing ? <Link to="/draw" className="btn btn-red btn-lg"><Dices />{t('Watch the live draw')}</Link>
              : s.registrationOpen ? <Link to="/register" className="btn btn-gold btn-lg">{t('Register your team')}<ArrowRight style={arrow} /></Link>
                : <Link to="/bracket" className="btn btn-gold btn-lg"><Network />{t('View bracket')}</Link>}
            <Link to="/schedule" className="btn btn-dark btn-lg"><CalendarDays />{t('Schedule')}</Link>
            {s.streamUrl && <a href={s.streamUrl} target="_blank" rel="noreferrer" className="btn btn-dark btn-lg"><Tv />{t('Live stream')}</a>}
          </div>
          <div className="hero-status">
            {live.length > 0 ? <><span className="live-dot" />{t('{n} matches live now', { n: live.length })}{liveStage ? ` · ${liveStage.name}` : ''}</>
              : drawing ? <><span className="live-dot" />{t('The team draw is live')}</>
                : s.registrationOpen ? <>{t('Registration open')} · <b className="gold num">{state.counts.approved}/{s.maxTeams}</b> {t('teams')}</>
                  : liveStage ? <>{liveStage.name} · {t('{d} of {n} matches played', { d: liveStage.progress.done, n: liveStage.progress.total })}</>
                    : null}
          </div>
          {startsLater && <div style={{ marginTop: 18 }}><div className="eyebrow" style={{ marginBottom: 10 }}>{t('Starts in')}</div><Countdown to={s.startDate} /></div>}
          </div>
          </div>
        </div>
      </section>

      <div className="wrap" style={{ paddingBottom: 80 }}>
        {live.length > 0 && (
          <section className="section" style={{ marginTop: 10 }}>
            <div className="section-head"><h2 className="section-title"><span className="live-dot" style={{ display: 'inline-block', marginInlineEnd: 12, verticalAlign: 'middle' }} />{t('Live now')}</h2></div>
            <div className="stack" style={{ '--gap': '8px' }}>{live.map((x) => <MatchRow key={x.key} st={x.st} m={x.m} />)}</div>
          </section>
        )}

        {prizes.length > 0 && (
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('Prizes')}</h2></div>
            <ol className="prize-cards" aria-label={t('Prize split by place')}>
              {prizes.map((p, i) => (
                <li key={i} className={`prize-card${i < 3 ? ` tier-${i + 1}` : ''}`}>
                  <span className="pc-place">{L(p, 'label')}</span>
                  <b className="pc-amount num" dir="ltr">{p.amount}</b>
                  <span className="pc-unit"><img src={TICKET_IMG} alt="" />{L(s, 'prizeUnit')}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="section" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 520px), 1fr))', gap: 28 }}>
          <div>
            <div className="section-head"><h2 className="section-title">{t('Up next')}</h2><Link to="/schedule" className="btn btn-quiet btn-sm">{t('Full schedule')}<ArrowRight style={arrow} /></Link></div>
            {upcoming.length ? <div className="stack" style={{ '--gap': '8px' }}>{upcoming.map((x) => <MatchRow key={x.key} st={x.st} m={x.m} />)}</div>
              : <div className="panel"><Empty icon={<CalendarDays />}>{t('No matches scheduled yet.')}</Empty></div>}
          </div>
          <div>
            <div className="section-head"><h2 className="section-title">{t('Latest results')}</h2><Link to="/bracket" className="btn btn-quiet btn-sm">{t('Bracket')}<ArrowRight style={arrow} /></Link></div>
            {results.length ? <div className="stack" style={{ '--gap': '8px' }}>{results.map((x) => <MatchRow key={x.key} st={x.st} m={x.m} />)}</div>
              : <div className="panel"><Empty icon={<Trophy />}>{t('Results appear here as matches finish.')}</Empty></div>}
          </div>
        </section>

        {stages.length > 0 && (
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('Tournament path')}</h2></div>
            <div className="stage-path">
              {stages.map((st, i) => {
                const est = estimateStage(st.type, st.config, st.size);
                const pct = st.progress.total ? Math.round((st.progress.done / st.progress.total) * 100) : 0;
                return (
                  <Link key={st.id} to={`/bracket/${st.id}`} className="stage-card topline">
                    <span className="idx num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="eyebrow">{t('Stage {n}', { n: i + 1 })}</span>
                    <h3>{st.name}</h3>
                    <span className="dim" style={{ fontSize: 14 }}>{stageSummary(st, t)}</span>
                    <span className="muted" style={{ fontSize: 13 }}>{t('{n} teams', { n: st.size })} · {t('{n} matches', { n: est.matches + (est.extra ? '+' : '') })}</span>
                    <div className="row" style={{ marginTop: 'auto' }}>
                      <div className="progress grow"><i style={{ width: `${pct}%` }} /></div>
                      <span className={`chip ${st.complete ? 'chip-ok' : st.status === 'live' ? 'chip-live' : ''}`}>
                        {st.complete ? t('Complete') : st.status === 'live' ? t('Live') : t('Upcoming')}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {state.teams.length > 0 && (
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('The teams')}</h2><Link to="/teams" className="btn btn-quiet btn-sm">{t('All teams')}<ArrowRight style={arrow} /></Link></div>
            <div className="logo-wall">
              {state.teams.map((tm) => (
                <Link key={tm.id} to={`/teams/${tm.id}`}><TeamLogo team={tm} size={52} /><span className="ellipsis" style={{ maxWidth: '100%' }}>{tm.name}</span></Link>
              ))}
            </div>
          </section>
        )}

        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Detonation format')}</h2><Link to="/rules" className="btn btn-quiet btn-sm">{t('Rules')}<ArrowRight style={arrow} /></Link></div>
          <div className="info-grid">
            <div className="info-tile"><div className="k">{t('Mode')}</div><div className="v">{L(s, 'modeLabel')}</div></div>
            <div className="info-tile"><div className="k">{t('To win a map')}</div><div className="v">{t('First to {n} rounds', { n: s.roundsToWin })}</div></div>
            <div className="info-tile"><div className="k">{t('Teams')}</div><div className="v num">{state.counts.approved} / {s.maxTeams}</div></div>
            {s.startDate && <div className="info-tile"><div className="k">{t('Dates')}</div><div className="v" style={{ fontSize: 18 }}>{fmtDate(s.startDate, lang)}{s.endDate ? ` – ${fmtDate(s.endDate, lang)}` : ''}</div></div>}
          </div>
          {s.maps?.length > 0 && (
            <>
              <div className="eyebrow" style={{ margin: '28px 0 12px' }}>{t('Map pool')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                {s.maps.map((mp) => (
                  <div key={mp.id} className="map-card">
                    {mp.image ? <img src={mp.image} alt="" /> : <div className="ph"><MapIcon /></div>}
                    <span className="nm">{mp.name}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
