import { useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData, roundName } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { layoutElim, CW, CH, META, rowY } from '../lib/layout.js';
import { bestOfFor } from '../../shared/engine.js';
import { MatchCard, MiniMatch } from './matches.jsx';
import { TeamLogo, Avatar, Flag } from './brand.jsx';
import { Seg, Empty } from './ui.jsx';
import { ZoomIn, ZoomOut, Maximize2, Network, LayoutList, ChevronRight, Trophy, Search } from '../icons.js';

const PAD_X = 26;
const PAD_Y = 14;

function RosterPop({ teamId, rect }) {
  const { teamById } = useData();
  const { t } = useLang();
  const team = teamById.get(teamId);
  if (!team || !rect) return null;
  const left = Math.min(window.innerWidth - 276, rect.right + 12);
  const top = Math.max(10, Math.min(window.innerHeight - 260, rect.top - 20));
  return (
    <div className="pop" style={{ left, top }}>
      <div className="pop-head"><TeamLogo team={team} size={30} /><b className="ellipsis">{team.name}</b><Flag code={team.country} /></div>
      <ul>
        {team.roster.map((p) => (
          <li key={p.id}><Avatar player={p} size={22} /><span className="ellipsis">{p.ign}</span>{p.captain && <span className="chip chip-gold" style={{ height: 18 }}>{t('C')}</span>}{p.sub && <span className="muted" style={{ fontSize: 11 }}>{t('sub')}</span>}</li>
        ))}
      </ul>
    </div>
  );
}

function useHover() {
  const [hover, setHover] = useState(null);
  const timer = useRef(null);
  const onHover = (id, rect) => {
    clearTimeout(timer.current);
    if (id == null) { timer.current = setTimeout(() => setHover(null), 60); return; }
    setHover({ id, rect });
  };
  return [hover, onHover];
}

// ---------------------------------------------------------------- elimination bracket
export function Bracket({ st, onSelect, selectedId, findTeam }) {
  const { t, rtl } = useLang();
  const { teamById } = useData();
  const L = useMemo(() => layoutElim(st), [st]);
  const [hover, onHover] = useHover();
  const [view, setView] = useState(() => (window.innerWidth < 760 ? 'list' : 'tree'));
  const [zoom, setZoom] = useState(1);
  const scroller = useRef(null);
  const drag = useRef(null);
  const hoverTeam = hover?.id ?? findTeam ?? null;

  const W = L.width + PAD_X * 2;
  const H = L.height + PAD_Y * 2;
  const X = (x, w = 0) => PAD_X + (rtl ? L.width - x - w : x);

  useEffect(() => {
    if (view !== 'tree' || !scroller.current) return;
    const el = scroller.current;
    // keep the most relevant round (first unfinished) in view
    const target = L.nodes.find((n) => n.m.status === 'live') || L.nodes.find((n) => n.m.status === 'ready');
    if (target) {
      const x = X(target.x, CW) * zoom - el.clientWidth / 3;
      el.scrollLeft = rtl ? -Math.max(0, (W * zoom - el.clientWidth) - x) : Math.max(0, x);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.id, view]);

  const fit = () => {
    const el = scroller.current;
    if (!el) return;
    setZoom(Math.max(0.35, Math.min(1, (el.clientWidth - 4) / W)));
  };

  const onDown = (e) => {
    if (e.button !== 0 || e.target.closest('a,button')) return;
    drag.current = { x: e.clientX, y: e.clientY, l: scroller.current.scrollLeft, t: scroller.current.scrollTop, moved: false };
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) { d.moved = true; scroller.current.classList.add('dragging'); }
    scroller.current.scrollLeft = d.l - dx;
    scroller.current.scrollTop = d.t - dy;
  };
  const onUp = () => { drag.current = null; scroller.current?.classList.remove('dragging'); };

  if (!L.nodes.length) return <Empty icon={<Network />} title={t('No matches yet')}>{t('The bracket appears once enough teams are registered.')}</Empty>;

  const boOf = (bracket, round) => {
    const m = st.matches.find((x) => x.bracket === bracket && x.round === round);
    return m ? bestOfFor(st, m) : 1;
  };

  const edgeClass = (e) => {
    const f = st.matches.find((m) => m.id === e.from);
    const to = st.matches.find((m) => m.id === e.to);
    if (hoverTeam != null && f?.slots.some((s) => s.team === hoverTeam) && to?.slots.some((s) => s.team === hoverTeam)) return 'hl';
    return f?.status === 'done' ? 'done' : '';
  };

  const rounds = [];
  for (const n of L.nodes) {
    const k = `${n.m.bracket}${n.m.round}`;
    if (!rounds.find((r) => r.k === k)) rounds.push({ k, bracket: n.m.bracket, round: n.m.round });
  }
  const order = { W: 0, '3P': 1, L: 2, GF: 3 };
  rounds.sort((a, b) => order[a.bracket] - order[b.bracket] || a.round - b.round);

  return (
    <div>
      <div className="bk-toolbar">
        <Seg value={view} onChange={setView} small options={[
          { value: 'tree', label: t('Bracket'), icon: <Network /> },
          { value: 'list', label: t('By round'), icon: <LayoutList /> },
        ]} />
        <div className="bk-legend">
          <span><i style={{ background: 'var(--red)' }} />{t('Live')}</span>
          <span><i style={{ background: 'var(--gold)' }} />{t('Winner')}</span>
          <span className="muted">{t('Hover a team to trace its path')}</span>
        </div>
        {view === 'tree' && (
          <div className="row" style={{ '--gap': '4px' }}>
            <button className="btn btn-ghost btn-xs btn-icon" onClick={() => setZoom((z) => Math.max(0.35, z - 0.1))} aria-label={t('Zoom out')}><ZoomOut /></button>
            <button className="btn btn-ghost btn-xs" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button className="btn btn-ghost btn-xs btn-icon" onClick={() => setZoom((z) => Math.min(1.4, z + 0.1))} aria-label={t('Zoom in')}><ZoomIn /></button>
            <button className="btn btn-ghost btn-xs" onClick={fit}><Maximize2 />{t('Fit')}</button>
          </div>
        )}
      </div>

      {view === 'tree' ? (
        <div className="bk-scroll" ref={scroller} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}>
          <div style={{ width: W * zoom, height: H * zoom, position: 'relative' }}>
            <div className={`bk-canvas ${hover ? 'bk-hovering' : ''}`} style={{ width: W, height: H, transform: `scale(${zoom})`, position: 'absolute', top: 0, [rtl ? 'right' : 'left']: 0 }}>
              <svg className="bk-svg" width={W} height={H}>
                {L.edges.map((e, i) => {
                  const f = L.pos[e.from], to = L.pos[e.to];
                  if (!f || !to) return null;
                  // X() mirrors in RTL, so "right edge of feeder → left edge of next" works both ways
                  const x1 = X(f.x + CW), y1 = PAD_Y + f.y + META + 31;
                  const x2 = X(to.x), y2 = PAD_Y + to.y + (e.straight ? META + 31 : rowY(e.slot));
                  const xm = (x1 + x2) / 2;
                  return <path key={i} className={edgeClass(e)} d={`M${x1},${y1} H${xm} V${y2} H${x2}`} />;
                })}
              </svg>
              {L.sections.map((s) => (
                <div key={s.label} className="bk-section" style={{ top: PAD_Y + s.y, [rtl ? 'right' : 'left']: PAD_X }}>{t(s.label)}</div>
              ))}
              {L.heads.map((h) => (
                <div key={`${h.bracket}${h.round}${h.y}`} className="bk-head" style={{ top: PAD_Y + h.y, left: X(h.x, CW), width: CW, textAlign: 'start' }}>
                  {roundName(st, h.bracket, h.round, t)}
                  <small>Bo{boOf(h.bracket, h.round)}</small>
                </div>
              ))}
              {L.nodes.map(({ m, x, y }) => (
                <MatchCard key={m.id} st={st} m={m} x={X(x, CW)} y={PAD_Y + y} hoverTeam={hoverTeam} onHover={onHover} onSelect={onSelect} selected={selectedId === m.id} />
              ))}
              {L.champion && (
                <div className="champion" style={{ top: PAD_Y + L.champion.y, left: X(L.champion.x, 240), width: 240 }}>
                  <Trophy className="trophy" />
                  <div className="grow">
                    <div className="k">{t('Champion')}</div>
                    <div className="row" style={{ '--gap': '8px', marginTop: 4 }}><TeamLogo team={teamById.get(L.winner)} size={24} /><span className="n ellipsis">{teamById.get(L.winner)?.name}</span></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <RoundList st={st} rounds={rounds} onSelect={onSelect} selectedId={selectedId} />
      )}
      {hover && !onSelect && <RosterPop teamId={hover.id} rect={hover.rect} />}
    </div>
  );
}

function RoundList({ st, rounds, onSelect, selectedId }) {
  const { t } = useLang();
  const firstOpen = rounds.find((r) => st.matches.some((m) => `${m.bracket}${m.round}` === r.k && !m.ghost && ['ready', 'live', 'pending'].includes(m.status)));
  const [sel, setSel] = useState(firstOpen?.k || rounds[0]?.k);
  const ms = st.matches.filter((m) => `${m.bracket}${m.round}` === sel && !m.ghost && m.status !== 'skipped');
  return (
    <div>
      <div className="round-chips">
        {rounds.map((r) => (
          <button key={r.k} aria-pressed={sel === r.k} onClick={() => setSel(r.k)}>{roundName(st, r.bracket, r.round, t)}</button>
        ))}
      </div>
      <div className="list-matches">
        {ms.map((m) => <MatchCard key={m.id} st={st} m={m} onSelect={onSelect} selected={selectedId === m.id} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- groups
export function Standings({ st, group, gi, highlight }) {
  const { t } = useLang();
  const { teamById } = useData();
  return (
    <div className="table-wrap">
      <table className="table standings">
        <thead>
          <tr>
            <th className="c">#</th>
            <th>{t('Team')}</th>
            <th className="c" title={t('Played')}>{t('P')}</th>
            <th className="c" title={t('Wins')}>{t('W')}</th>
            <th className="c" title={t('Losses')}>{t('L')}</th>
            {st.type === 'swiss' && <th className="c" title={t('Buchholz: sum of opponents’ wins')}>{t('BH')}</th>}
            <th className="c" title={t('Maps won – lost')}>{t('Maps')}</th>
            <th className="c" title={t('Round difference')}>{t('RD')}</th>
          </tr>
        </thead>
        <tbody>
          {group.rows.map((r) => {
            const tm = teamById.get(r.team);
            const rd = r.rw - r.rl;
            return (
              <tr key={r.seed} className={`${r.q ? 'q' : ''} ${highlight && highlight === r.team ? 'hl' : ''}`}>
                <td className="rk">{r.rank}</td>
                <td>
                  <div className="tm">
                    <TeamLogo team={tm} size={24} />
                    {tm ? <Link to={`/teams/${tm.id}`} className="ellipsis">{tm.name}</Link> : <span className="muted">{t('Seed {n}', { n: r.seed })}</span>}
                  </div>
                </td>
                <td className="c num">{r.p}</td>
                <td className="c num w">{r.w}</td>
                <td className="c num">{r.l}</td>
                {st.type === 'swiss' && <td className="c num">{r.buchholz}</td>}
                <td className="c num" dir="ltr">{r.mw}–{r.ml}</td>
                <td className={`c num ${rd > 0 ? 'pos' : rd < 0 ? 'neg' : ''}`}><bdi dir="ltr">{rd > 0 ? `+${rd}` : rd}</bdi></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {gi === 0 && null}
    </div>
  );
}

export function GroupStage({ st, onSelect, selectedId, groupAction, highlight }) {
  const { t } = useLang();
  if (!st.groups?.length) return <Empty icon={<Network />} title={t('No groups yet')}>{t('Groups appear once enough teams are registered.')}</Empty>;
  return (
    <div className="groups">
      {st.standings.map((g, gi) => {
        const ms = st.matches.filter((m) => m.group === gi);
        const days = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
        const openDay = days.find((d) => ms.some((m) => m.round === d && m.status !== 'done'));
        return (
          <section key={g.name} className="group-card">
            <div className="panel-head">
              <h3><span className="gl">{g.name}</span>{t('Group {g}', { g: g.name })}</h3>
              <div className="row" style={{ '--gap': '8px' }}>
                {g.complete && <span className="chip chip-ok">{t('Complete')}</span>}
                {groupAction?.(gi)}
              </div>
            </div>
            <Standings st={st} group={g} gi={gi} highlight={highlight} />
            <div className="group-matches">
              {days.map((d) => (
                <details key={d} open={d === openDay || !!onSelect}>
                  <summary><ChevronRight />{roundName(st, 'G', d, t)}<span className="muted" style={{ marginInlineStart: 'auto', fontWeight: 500 }}>{ms.filter((m) => m.round === d && m.status === 'done').length}/{ms.filter((m) => m.round === d).length}</span></summary>
                  {ms.filter((m) => m.round === d).map((m) => <MiniMatch key={m.id} st={st} m={m} onSelect={onSelect} selected={selectedId === m.id} highlight={highlight} />)}
                </details>
              ))}
            </div>
          </section>
        );
      })}
      {st.config?.advance > 0 && (
        <div className="hint" style={{ gridColumn: '1 / -1' }}>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--ok)', marginInlineEnd: 8 }} />
          {t('Top {n} of each group advance', { n: st.config.advance })} · {t('Tiebreakers: wins, map difference, round difference, head-to-head')}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- swiss
export function SwissStage({ st, onSelect, selectedId, highlight }) {
  const { t } = useLang();
  const rounds = [...new Set(st.matches.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <div className="swiss">
      <div className="swiss-rounds">
        {rounds.map((r) => (
          <div key={r} className="swiss-round">
            <h4>{roundName(st, 'S', r, t)}</h4>
            {st.matches.filter((m) => m.round === r).map((m) => (
              m.status === 'bye'
                ? <div key={m.id} className="mini-match"><span className="a muted">{t('Bye')}</span><span className="s">—</span><span /></div>
                : <MiniMatch key={m.id} st={st} m={m} onSelect={onSelect} selected={selectedId === m.id} highlight={highlight} />
            ))}
          </div>
        ))}
        {Array.from({ length: Math.max(0, (st.config?.rounds || 0) - rounds.length) }, (_, i) => (
          <div key={`f${i}`} className="swiss-round" style={{ opacity: 0.4 }}>
            <h4>{roundName(st, 'S', rounds.length + i + 1, t)}</h4>
            <div className="hint">{t('Paired after the previous round')}</div>
          </div>
        ))}
      </div>
      <section className="group-card">
        <div className="panel-head"><h3>{t('Standings')}</h3><span className="chip chip-ok">{t('Top {n} advance', { n: st.config?.advance })}</span></div>
        <Standings st={st} group={st.standings[0]} gi={0} highlight={highlight} />
      </section>
    </div>
  );
}

export function StageView(props) {
  const { st } = props;
  if (st.type === 'round_robin') return <GroupStage {...props} />;
  if (st.type === 'swiss') return <SwissStage {...props} />;
  return <Bracket {...props} />;
}

export function TeamFinder({ value, onChange }) {
  const { t } = useLang();
  const { state } = useData();
  return (
    <div className="search" style={{ width: 240 }}>
      <Search />
      <select className="select input-sm" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} style={{ paddingInlineStart: 36 }}>
        <option value="">{t('Find a team…')}</option>
        {state.teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
      </select>
    </div>
  );
}

export { CH };
