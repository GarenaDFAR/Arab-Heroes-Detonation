import { useLang } from '../lib/i18n.jsx';
import { useData, slotInfo, matchContext } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { fmtTime, fmtDay } from '../lib/time.js';
import { bestOfFor } from '../../shared/engine.js';
import { TeamLogo } from './brand.jsx';
import { ChevronRight, Tv } from '../icons.js';

export const matchHref = (st, m) => `/match/${st.id}/${m.id}`;

export function scoreText(m, i) {
  if (!m.result) return '';
  if (m.result.forfeit != null) return m.result.forfeit === i ? 'FF' : 'W';
  return String(m.result.score[i]);
}

/** Bracket card (absolute when x/y are given). */
export function MatchCard({ st, m, x, y, hoverTeam, onHover, onSelect, selected, style }) {
  const { t, lang } = useLang();
  const { teamById } = useData();
  const bo = bestOfFor(st, m);
  const infos = [0, 1].map((i) => slotInfo(st, m, i, teamById, t));
  const has = hoverTeam != null && m.slots.some((s) => s.team === hoverTeam);
  const cls = ['mc', m.status === 'live' && 'live', m.conditional && m.status === 'pending' && 'cond', has && 'has-hl', selected && 'sel'].filter(Boolean).join(' ');
  const body = (
    <>
      {[0, 1].map((i) => {
        const info = infos[i];
        const tm = info.team;
        const done = m.status === 'done';
        const rc = ['mc-row', done && (m.winner === i ? 'win' : 'lose'), tm && hoverTeam === tm.id && 'hl'].filter(Boolean).join(' ');
        const seed = m.round === 1 && m.slots[i].src.t === 'seed' && (m.bracket === 'W') ? m.slots[i].src.s : '';
        return (
          <div
            key={i}
            className={rc}
            onMouseEnter={tm && onHover ? (e) => onHover(tm.id, e.currentTarget.getBoundingClientRect()) : undefined}
            onMouseLeave={tm && onHover ? () => onHover(null) : undefined}
          >
            <span className="mc-seed">{seed}</span>
            {tm ? <TeamLogo team={tm} size={20} /> : <span />}
            <span className={`mc-name ${tm ? '' : 'tbd'}`}>{tm ? tm.name : info.label}</span>
            <span className="mc-score">{scoreText(m, i)}</span>
          </div>
        );
      })}
    </>
  );
  const pos = x != null ? { left: x, top: y } : {};
  return (
    <div className={cls} style={{ ...pos, ...style }}>
      <div className="mc-meta">
        <span>
          {m.num ? `M${m.num}` : ''}
          {m.status === 'live' ? <span className="lv" style={{ marginInlineStart: 8 }}><i />{t('LIVE')}</span>
            : m.scheduledAt && m.status !== 'done' ? <span style={{ marginInlineStart: 8 }}>{fmtDay(m.scheduledAt, lang)} {fmtTime(m.scheduledAt, lang)}</span> : null}
        </span>
        <span>{m.conditional && m.status === 'pending' ? t('If needed') + ' · ' : ''}Bo{bo}</span>
      </div>
      {onSelect
        ? <button type="button" className="mc-body" onClick={() => onSelect(m)}>{body}</button>
        : <Link to={matchHref(st, m)} className="mc-body" keepScroll={false}>{body}</Link>}
    </div>
  );
}

/** Wide row used on Home, Schedule and team pages. */
export function MatchRow({ st, m, showContext = true, perspective }) {
  const { t, lang } = useLang();
  const { teamById } = useData();
  const a = slotInfo(st, m, 0, teamById, t);
  const b = slotInfo(st, m, 1, teamById, t);
  const done = m.status === 'done';
  const live = m.status === 'live';
  const side = (info, i) => (
    <div className={`side ${i === 1 ? 'right' : ''} ${done && m.winner !== i ? 'lost' : ''}`}>
      {info.team ? <TeamLogo team={info.team} size={34} /> : <span style={{ width: 34 }} />}
      <span className={`nm ellipsis ${info.team ? '' : 'muted'}`}>{info.team ? info.team.name : info.label}</span>
    </div>
  );
  let resultTag = null;
  if (perspective != null && done) {
    const won = m.slots[m.winner].team === perspective;
    resultTag = <span className={`chip ${won ? 'chip-gold' : 'chip-red'}`}>{won ? t('Win') : t('Loss')}</span>;
  }
  return (
    <Link to={matchHref(st, m)} className={`match-row ${live ? 'is-live' : ''}`}>
      <div className="when">
        {live ? <span className="chip chip-live">{t('LIVE')}</span>
          : m.scheduledAt ? <><b className="num">{fmtTime(m.scheduledAt, lang)}</b><span>{fmtDay(m.scheduledAt, lang)}</span></>
            : <span>{t('TBD')}</span>}
      </div>
      {side(a, 0)}
      <div className="mid">
        {done || live
          ? <span className="score num">{done ? `${scoreText(m, 0)} : ${scoreText(m, 1)}` : t('vs')}</span>
          : <span className="score muted" style={{ fontSize: 15 }}>{t('vs')}</span>}
        {/* On phones the time column is hidden, so the time shows here instead. */}
        {!done && !live && <span className="when-m num">{m.scheduledAt ? `${fmtDay(m.scheduledAt, lang)} · ${fmtTime(m.scheduledAt, lang)}` : t('TBD')}</span>}
        {resultTag}
        {showContext && <span className="ctx">{st.name} · {matchContext(st, m, t)}</span>}
        {live && m.stream && <span className="chip chip-red"><Tv />{t('Watch')}</span>}
      </div>
      {side(b, 1)}
      <span className="go muted"><ChevronRight style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} /></span>
    </Link>
  );
}

/** Compact line inside group cards. */
export function MiniMatch({ st, m, onSelect, selected, highlight }) {
  const { t } = useLang();
  const { teamById } = useData();
  const a = slotInfo(st, m, 0, teamById, t);
  const b = slotInfo(st, m, 1, teamById, t);
  const done = m.status === 'done';
  const content = (
    <>
      <span className={`a ${done && m.winner !== 0 ? 'lost' : ''}`}>
        <TeamLogo team={a.team} size={18} /><span className="ellipsis">{a.team?.name || a.label}</span>
      </span>
      <span className={`s num ${m.status === 'live' ? 'live' : ''}`}>
        {done ? `${scoreText(m, 0)} : ${scoreText(m, 1)}` : m.status === 'live' ? t('LIVE') : '–'}
      </span>
      <span className={`b ${done && m.winner !== 1 ? 'lost' : ''}`}>
        <TeamLogo team={b.team} size={18} /><span className="ellipsis">{b.team?.name || b.label}</span>
      </span>
    </>
  );
  const cls = `mini-match ${selected ? 'sel' : ''}`;
  const style = highlight && m.slots.some((s) => s.team === highlight) ? { borderColor: 'var(--gold-lo)' } : undefined;
  if (onSelect) return <button type="button" className={cls} style={{ width: '100%', ...style }} onClick={() => onSelect(m)}>{content}</button>;
  return <Link to={matchHref(st, m)} className={cls} style={style}>{content}</Link>;
}
