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

/** The MVP card, the same size as the podium cards in the final standings. */
export function MvpCard({ kills }) {
  const { t } = useLang();
  const { settings: s } = useData();
  const team = useTeamByName();
  if (!kills?.mvp) return null;
  const prizes = s.prizes ?? DEFAULT_PRIZES;
  const prize = prizes.find((p) => /mvp|أفضل لاعب/i.test(`${p.label_en} ${p.label_ar}`))?.amount;
  return (
    <div className="st-pod mvp">
      <span className="st-pod-place kb-mvp-tag">MVP</span>
      <TeamLogo team={team(kills.mvp.team)} size={58} />
      <span className="st-pod-text"><b>{kills.mvp.name}</b><span>{kills.mvp.team} · {kills.mvp.kills} {t('kills')}</span></span>
      {prize && <span className="st-prize num"><img src={TICKET_IMG} alt="" />{prize}</span>}
      <Crosshair size={18} className="st-pod-icon" />
    </div>
  );
}

/** The top-kills list: the MVP as the highlighted first row, then 2nd to 10th. */
export function KillBoard({ kills }) {
  const { t } = useLang();
  const team = useTeamByName();
  if (!kills?.players?.length) return null;
  const max = kills.players[0].kills;
  return (
    <div className="kb">
      <div className="kb-list">
        {kills.players.map((p, i) => (
          <div key={p.name} className={`kb-row r${i + 1}`}>
            <span className="kb-rk num">{i === 0 ? <Crown size={18} /> : i + 1}</span>
            <TeamLogo team={team(p.team)} size={i === 0 ? 44 : 34} />
            <span className="kb-name"><b>{p.name}{i === 0 && <em className="kb-tag">MVP</em>}</b><small>{p.team} · {t('{n} maps', { n: p.maps })}</small></span>
            <span className="kb-bar"><i style={{ width: `${(p.kills / max) * 100}%` }} /></span>
            <span className="kb-k num">{p.kills}</span>
          </div>
        ))}
      </div>
      <p className="muted kb-note"><Crosshair size={13} /> {t('Kills from every map, preliminaries to the final.')}</p>
    </div>
  );
}
