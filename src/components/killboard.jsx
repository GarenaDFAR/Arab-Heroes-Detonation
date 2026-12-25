// Top kills: the MVP (most kills over the whole tournament) and the top 10 kill leaders, from static-site/kills.json
// (read from the end-of-map scoreboards). Team logos come from the team list by team name.
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { TeamLogo, TICKET_IMG } from './brand.jsx';
import { DEFAULT_PRIZES } from '../../shared/prizes.js';
import { Crown, Crosshair } from '../icons.js';

export function useKills() {
  const [k, setK] = useState(null);
  useEffect(() => { fetch(`kills.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setK).catch(() => {}); }, []);
  return k;
}

function useTeamByName() {
  const { teams } = useData().state;
  return (name) => teams.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
}

/** The MVP card, shown under the podium in the final standings. */
export function MvpCard({ kills }) {
  const { t, L } = useLang();
  const { settings: s } = useData();
  const team = useTeamByName();
  if (!kills?.mvp) return null;
  const prizes = s.prizes ?? DEFAULT_PRIZES;
  const prize = prizes.find((p) => /mvp|أفضل لاعب/i.test(`${p.label_en} ${p.label_ar}`))?.amount;
  return (
    <div className="kb-mvp-mini">
      <span className="kb-badge">MVP</span>
      <TeamLogo team={team(kills.mvp.team)} size={46} />
      <span className="kb-mvp-mini-text"><b>{kills.mvp.name}</b><span>{kills.mvp.team} · {t('Most kills in the tournament')}</span></span>
      <span className="kb-mvp-mini-k num"><b>{kills.mvp.kills}</b>{t('kills')}</span>
      {prize && <span className="st-prize num"><img src={TICKET_IMG} alt="" />{prize} {L(s, 'prizeUnit')}</span>}
    </div>
  );
}

/** The full top-kills section for the stats page. */
export function KillBoard({ kills }) {
  const { t } = useLang();
  const team = useTeamByName();
  if (!kills?.players?.length) return null;
  const [top, ...rest] = kills.players;
  const max = top.kills;
  return (
    <section className="section killboard">
      <div className="section-head"><h2 className="section-title">{t('Top kills')}</h2></div>
      <div className="kb-mvp">
        <span className="kb-badge">MVP</span>
        <TeamLogo team={team(top.team)} size={96} />
        <span className="kb-mvp-text"><b>{top.name}</b><span>{top.team}</span></span>
        <span className="kb-mvp-k"><b className="num">{top.kills}</b><span>{t('kills')}</span></span>
        <Crown className="kb-crown" size={120} />
      </div>
      <div className="kb-list">
        {rest.map((p, i) => (
          <div key={p.name} className={`kb-row r${i + 2}`}>
            <span className="kb-rk num">{i + 2}</span>
            <TeamLogo team={team(p.team)} size={36} />
            <span className="kb-name"><b>{p.name}</b><small>{p.team}</small></span>
            <span className="kb-bar"><i style={{ width: `${(p.kills / max) * 100}%` }} /></span>
            <span className="kb-k num">{p.kills}</span>
          </div>
        ))}
      </div>
      <p className="muted kb-note"><Crosshair size={13} /> {t('Kills from every map, preliminaries to the final.')}</p>
    </section>
  );
}
