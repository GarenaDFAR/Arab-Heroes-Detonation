import { useLang } from '../lib/i18n.jsx';
import { useData, slotInfo, roundName, mapName } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo, Avatar, ClassBadge } from '../components/brand.jsx';
import { scoreText } from '../components/matches.jsx';
import { Empty } from '../components/ui.jsx';
import { bestOfFor } from '../../shared/engine.js';
import { fmtDayLong, fmtTime, tzName, sameTz } from '../lib/time.js';
import { Shield, Bomb, Tv, MapIcon, Crown, Swords, ArrowLeft, Network } from '../icons.js';

function Side({ info, role, right, t }) {
  const team = info.team;
  const starters = team ? team.roster.filter((p) => !p.sub).slice(0, 5) : [];
  const subs = team ? team.roster.filter((p) => p.sub) : [];
  const slots = Array.from({ length: 5 }, (_, i) => starters[i] || null);
  const roleLabel = role === 'def' ? <><Shield size={18} />{t('Defender')}</> : role === 'atk' ? <><Bomb size={18} />{t('Attacker')}</> : null;
  return (
    <div className={`mx-side ${role || 'neutral'} ${right ? 'b' : ''}`}>
      <div className="mx-side-head">
        {team ? <Link to={`/teams/${team.id}`}><TeamLogo team={team} size={48} /></Link> : <TeamLogo team={null} size={48} />}
        <div style={{ minWidth: 0, textAlign: right ? 'end' : 'start' }} className="grow">
          {roleLabel && <div className="role" style={{ color: role === 'def' ? 'var(--teal-hi)' : 'var(--red-hi)', justifyContent: right ? 'flex-end' : 'flex-start' }}>{roleLabel}</div>}
          <div style={{ fontSize: 22, fontWeight: 700 }} className="ellipsis">{team ? <Link to={`/teams/${team.id}`}>{team.name}</Link> : <span className="muted">{info.label}</span>}</div>
        </div>
      </div>
      {slots.map((p, i) => (
        <div key={i} className="mx-slot">
          <div className="wm">{team && <TeamLogo team={team} size={56} />}</div>
          <div className="pic">
            <Avatar player={p} size={96} square />
            {p?.cls && <span style={{ position: 'absolute', top: 4, insetInlineStart: 4 }}><ClassBadge cls={p.cls} /></span>}
          </div>
          <div className="nm">
            {p?.captain && <Crown size={13} color="var(--gold)" />}
            <span className="ellipsis">{p ? p.ign : '—'}</span>
          </div>
        </div>
      ))}
      {subs.length > 0 && <div className="hint" style={{ textAlign: right ? 'end' : 'start' }}>{t('Subs')}: {subs.map((p) => p.ign).join(', ')}</div>}
    </div>
  );
}

export default function MatchPage({ stageId, matchId }) {
  const { t, lang } = useLang();
  const { stages, teamById, settings } = useData();
  const st = stages.find((s) => String(s.id) === String(stageId));
  const m = st?.matches.find((x) => x.id === matchId);
  if (!st || !m) return <div className="wrap page"><Empty icon={<Swords />} title={t('Match not found')} /></div>;
  const a = slotInfo(st, m, 0, teamById, t);
  const b = slotInfo(st, m, 1, teamById, t);
  const bo = bestOfFor(st, m);
  const games = m.result?.games || [];
  const firstAtk = games[0]?.atk;
  const roleA = firstAtk === 0 ? 'atk' : firstAtk === 1 ? 'def' : null;
  const roleB = firstAtk === 0 ? 'def' : firstAtk === 1 ? 'atk' : null;
  const done = m.status === 'done';
  const live = m.status === 'live';
  const teamName = (i) => (i === 0 ? a : b).team?.name || (i === 0 ? a : b).label;
  const ctx = [st.name, m.group != null && st.groups?.[m.group] ? t('Group {g}', { g: st.groups[m.group].name }) : null, `Bo${bo}`].filter(Boolean).join(' · ');

  return (
    <div className="wrap-wide" style={{ paddingBottom: 80 }}>
      <div style={{ paddingTop: 22 }}>
        <Link to={`/bracket/${st.id}`} className="btn btn-quiet btn-sm"><ArrowLeft style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} />{st.name}</Link>
      </div>
      <div className="mx-head">
        <div className="eyebrow" style={{ justifyContent: 'center' }}>{m.num ? `M${m.num}` : ''}</div>
        <h1 className="metal" style={{ marginTop: 6 }}>{roundName(st, m.bracket, m.round, t)}</h1>
        <div className="sub">{ctx} · {t('Detonation')}</div>
      </div>

      <div className="mx">
        <Side info={a} role={roleA} t={t} />
        <div className="mx-mid">
          {done ? (
            <div className="mx-score metal num" dir="ltr">
              <span style={{ opacity: m.winner === 0 ? 1 : 0.45 }}>{scoreText(m, 0)}</span>
              <span className="sep">:</span>
              <span style={{ opacity: m.winner === 1 ? 1 : 0.45 }}>{scoreText(m, 1)}</span>
            </div>
          ) : <div className="mx-vs metal">VS</div>}
          {live && <span className="chip chip-live">{t('LIVE')}</span>}
          {done && <span className="chip chip-gold">{m.result.forfeit != null ? t('Forfeit') : t('Finished')}</span>}
          {m.status === 'pending' && <span className="chip">{t('Waiting for teams')}</span>}
          {done && <div style={{ fontWeight: 700 }}>{t('{team} win', { team: teamName(m.winner) })}</div>}
          {m.scheduledAt && (
            <div className="dim" style={{ fontSize: 14 }}>
              <div>{fmtDayLong(m.scheduledAt, lang)}</div>
              <div className="num" style={{ fontSize: 22, color: 'var(--text)', fontWeight: 700 }}>{fmtTime(m.scheduledAt, lang)}</div>
              {!sameTz(settings.timezone) && <div className="muted" style={{ fontSize: 12 }}>{fmtTime(m.scheduledAt, lang, settings.timezone)} {tzName(settings.timezone, lang)}</div>}
            </div>
          )}
          {m.stream && <a href={m.stream} target="_blank" rel="noreferrer" className={`btn ${live ? 'btn-red' : 'btn-ghost'} btn-sm`}><Tv />{t('Watch')}</a>}
          <Link to={`/bracket/${st.id}`} className="btn btn-quiet btn-sm"><Network />{t('Bracket')}</Link>
        </div>
        <Side info={b} role={roleB} right t={t} />
      </div>

      {games.length > 0 && (
        <section className="section" style={{ marginTop: 44 }}>
          <div className="section-head"><h2 className="section-title">{t('Maps')}</h2></div>
          <div className="mx-games">
            {games.map((g, i) => {
              const mp = settings.maps?.find((x) => x.id === g.map);
              const w = g.r[0] > g.r[1] ? 0 : 1;
              return (
                <div key={i} className="panel game">
                  <div className="map-card">
                    {mp?.image ? <img src={mp.image} alt="" /> : <div className="ph"><MapIcon /></div>}
                    <span className="nm">{t('Map {n}', { n: i + 1 })} · {mapName(settings, g.map) || t('Unknown map')}</span>
                  </div>
                  <div className="res">
                    <span className={`ellipsis ${w === 0 ? 'w' : 'muted'}`} style={{ fontWeight: 600 }}>{teamName(0)}</span>
                    <span className="s num" dir="ltr"><span className={w === 0 ? 'w' : ''}>{g.r[0]}</span> : <span className={w === 1 ? 'w' : ''}>{g.r[1]}</span></span>
                    <span className={`ellipsis ${w === 1 ? 'w' : 'muted'}`} style={{ fontWeight: 600, textAlign: 'end' }}>{teamName(1)}</span>
                  </div>
                  {g.atk != null && <div className="hint" style={{ padding: '0 14px 12px' }}>{t('{team} started on attack', { team: teamName(g.atk) })}</div>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {m.veto?.length > 0 && (
        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Map veto')}</h2></div>
          <div className="veto">
            {m.veto.map((v, i) => (
              <div key={i} className={`veto-step ${v.action}`}>
                <span className="muted num">{i + 1}.</span>
                {v.action === 'decider'
                  ? <span>{t('Decider')}: <b>{mapName(settings, v.map)}</b></span>
                  : <span><b>{v.team != null ? teamName(v.team) : '—'}</b> {v.action === 'ban' ? t('banned') : t('picked')} <b>{mapName(settings, v.map)}</b></span>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
