// Final placement of a finished single-elimination stage: the champion highlighted, the podium (1st-4th with
// prizes) and every other team grouped by the round it went out in (5-8, 9-16, ...).
import { useLang } from '../lib/i18n.jsx';
import { useData, roundName } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo, TICKET_IMG } from './brand.jsx';
import { Sparkles } from './sparkles.jsx';
import { placements, maxRound } from '../../shared/engine.js';
import { DEFAULT_PRIZES } from '../../shared/prizes.js';
import { Crown, Trophy, Medal } from '../icons.js';
import { MvpCard, useKills } from './killboard.jsx';

const CHAMP_IMG = 'spotlight/champions.webp';

const winnerOf = (m) => (m?.status === 'done' && (m.winner === 0 || m.winner === 1) ? m.slots[m.winner]?.team : null);

/** [{ place: '1' | '5–8', from, to, teams: [id], round }] for a finished single-elimination stage, else null. */
export function standingsOf(st) {
  if (!st || st.type !== 'single_elim') return null;
  const last = maxRound(st, 'W');
  const fin = st.matches.find((m) => m.bracket === 'W' && m.round === last);
  if (!winnerOf(fin)) return null;
  const order = placements(st).map((p) => p.team);
  const top = order.slice(0, st.matches.some((m) => m.bracket === '3P' && m.status === 'done') ? 4 : 2);
  const rows = top.map((team, i) => ({ place: String(i + 1), from: i + 1, to: i + 1, teams: [team] }));
  // everyone else: grouped by the winners'-bracket round they lost in, latest round first
  const outIn = new Map();
  for (const m of st.matches) {
    if (m.bracket !== 'W' || m.status !== 'done' || m.ghost) continue;
    const loser = m.slots[1 - m.winner]?.team;
    if (loser != null && !top.includes(loser)) outIn.set(loser, m.round);
  }
  let next = top.length + 1;
  for (let r = last; r >= 1; r--) {
    const teams = order.filter((t) => outIn.get(t) === r);
    if (!teams.length) continue;
    rows.push({ place: teams.length > 1 ? `${next}–${next + teams.length - 1}` : String(next), from: next, to: next + teams.length - 1, teams, round: r });
    next += teams.length;
  }
  return rows;
}

export function FinalStandings({ st, title = true, mvp = true }) {
  const { t, L, lang } = useLang();
  const { teamById, settings: s } = useData();
  const rows = standingsOf(st);
  if (!rows) return null;
  const prizes = s.prizes ?? DEFAULT_PRIZES;
  const prize = (n) => prizes[n - 1]?.amount;
  const champ = teamById.get(rows[0].teams[0]);
  const podium = rows.slice(1, 4).filter((r) => r.from <= 4);
  const rest = rows.filter((r) => r.from > 4);
  const unit = L(s, 'prizeUnit');
  const kills = useKills();
  return (
    <section className="section standings">
      {title && <div className="section-head"><h2 className="section-title">{t('Final standings')}</h2></div>}
      <Link to={`/teams/${champ?.id}`} className="st-champ">
        <Sparkles density={1.4} />
        <span className="st-champ-body">
          <span className="st-crown"><Crown size={34} /></span>
          <TeamLogo team={champ} size={108} />
          <span className="st-champ-text">
            <span className="eyebrow">{t('Champions')} · {L(s, 'name')}</span>
            <b>{champ?.name}</b>
            {prize(1) && <span className="st-prize num"><img src={TICKET_IMG} alt="" />{prize(1)} {unit}</span>}
          </span>
          <span className="st-champ-poster"><img src={CHAMP_IMG} alt="" onError={(e) => { e.currentTarget.parentElement.style.display = 'none'; }} /></span>
        </span>
      </Link>
      <div className={`st-podium ${mvp && kills?.mvp ? 'four' : ''}`}>
        {podium.map((r) => {
          const tm = teamById.get(r.teams[0]);
          const Icon = r.from === 2 ? Trophy : Medal;
          return (
            <Link key={r.place} to={`/teams/${tm?.id}`} className={`st-pod p${r.from}`}>
              <span className="st-pod-place num">{r.place}</span>
              <TeamLogo team={tm} size={58} />
              <span className="st-pod-text"><b>{tm?.name}</b><span>{r.from === 2 ? t('Runner-up') : r.from === 3 ? t('Third place') : t('Fourth place')}</span></span>
              {prize(r.from) && <span className="st-prize num"><img src={TICKET_IMG} alt="" />{prize(r.from)}</span>}
              <Icon size={18} className="st-pod-icon" />
            </Link>
          );
        })}
        {mvp && <MvpCard kills={kills} />}
      </div>
      {rest.length > 0 && (
        <div className="st-rest">
          {rest.map((r) => (
            <div key={r.place} className="st-tier">
              <div className="st-tier-head">
                <span>{t('Out in {round}', { round: (roundName(st, 'W', r.round, t).split(' · ')[lang === 'ar' ? 0 : 1]) || roundName(st, 'W', r.round, t) })}</span>
                <small>{t('Shared places {range}', { range: '' })}<bdi className="num" dir="ltr">{r.place}</bdi></small>
              </div>
              <div className="st-tier-teams">
                {r.teams.map((id) => { const tm = teamById.get(id); return <Link key={id} to={`/teams/${id}`} className="st-chip"><TeamLogo team={tm} size={26} />{tm?.name}</Link>; })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
