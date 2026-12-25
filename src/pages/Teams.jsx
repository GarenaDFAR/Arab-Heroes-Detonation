import { useMemo, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData, teamStats, teamFate, roundName, mapName } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { TeamLogo, Avatar, Flag, ClassBadge, CLASS_LABEL } from '../components/brand.jsx';
import { MatchRow } from '../components/matches.jsx';
import { Seg, Empty } from '../components/ui.jsx';
import { countryName } from '../../shared/countries.js';
import { Search, Users, Crown, Trophy, ShieldCheck, Ban, LayoutGrid, Table, ArrowDown, ArrowUp, User, MapIcon, Medal } from '../icons.js';

// custom round names hold both languages ("دور الـ16 · Round of 16"): keep the visitor's
const oneLang = (n, lang) => { const p = String(n).split(' · '); return p.length === 2 ? p[lang === 'ar' ? 0 : 1] : n; };

function FateChip({ fate }) {
  const { t, lang } = useLang();
  if (fate.kind === 'champion') return <span className="fate fate-champ"><Trophy />{t('Champion')}</span>;
  if (fate.kind === 'placed') return <span className={`fate fate-placed p${fate.place}`}><Medal />{fate.place === 2 ? t('Runner-up') : fate.place === 3 ? t('Third place') : t('Fourth place')}</span>;
  if (fate.kind === 'dq') return <span className="fate fate-dq"><Ban />{t('Disqualified')}</span>;
  if (fate.kind === 'out') return <span className="fate fate-out">{fate.match ? t('Out in {r}', { r: oneLang(roundName(fate.stage, fate.match.bracket, fate.match.round, t), lang) }) : t('Eliminated in {s}', { s: fate.stage.name })}</span>;
  if (fate.kind === 'alive') return <span className="fate fate-alive"><ShieldCheck />{t('Still in the race')}</span>;
  return <span className="fate fate-out">{t('Registered')}</span>;
}

const pct = (w, l) => (w + l ? Math.round((w / (w + l)) * 100) : null);

// ---------------------------------------------------------------- teams list
export function TeamsPage() {
  const { t, lang } = useLang();
  const { state, stages } = useData();
  const [q, setQ] = useState('');
  const [view, setView] = useState('grid');
  const [sort, setSort] = useState({ k: 'mw', dir: -1 });
  const rows = useMemo(() => state.teams.map((tm) => ({ tm, s: teamStats(stages, tm.id), fate: teamFate(stages, tm) })), [state.teams, stages]);
  const filtered = rows.filter(({ tm }) => !q || tm.name.toLowerCase().includes(q.toLowerCase()) || tm.tag.toLowerCase().includes(q.toLowerCase()) || tm.roster.some((p) => p.ign.toLowerCase().includes(q.toLowerCase())));
  const val = (r, k) => (k === 'name' ? r.tm.name.toLowerCase() : k === 'wr' ? r.s.winRate ?? -1 : k === 'maps' ? r.s.gw - r.s.gl : r.s[k]);
  const sorted = [...filtered].sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k);
    return (x > y ? 1 : x < y ? -1 : 0) * sort.dir || a.tm.name.localeCompare(b.tm.name);
  });
  const Th = ({ k, children, c = true }) => (
    <th className={c ? 'c' : ''} style={{ cursor: 'pointer' }} onClick={() => setSort((s) => ({ k, dir: s.k === k ? -s.dir : -1 }))} aria-sort={sort.k === k ? (sort.dir < 0 ? 'descending' : 'ascending') : undefined}>
      {children}{sort.k === k && (sort.dir < 0 ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
    </th>
  );

  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('{n} teams', { n: state.teams.length })}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('Teams')}</h1>
        </div>
        <div className="row-wrap">
          <div className="search" style={{ width: 260 }}><Search /><input className="input input-sm" placeholder={t('Search teams or players')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Seg small value={view} onChange={setView} options={[{ value: 'grid', label: t('Cards'), icon: <LayoutGrid /> }, { value: 'stats', label: t('Stats'), icon: <Table /> }]} />
        </div>
      </div>
      {!filtered.length ? <div className="panel"><Empty icon={<Users />} title={t('No teams found')} /></div>
        : view === 'grid' ? (
          <div className="team-grid">
            {sorted.map(({ tm, s, fate }) => (
              <Link key={tm.id} to={`/teams/${tm.id}`} className="team-tile">
                <div className="top">
                  <TeamLogo team={tm} size={56} />
                  <div className="grow">
                    <h3 className="ellipsis">{tm.name}</h3>
                    <div className="meta"><span className="caps">{tm.tag}</span>{tm.country && <><Flag code={tm.country} /><span>{countryName(tm.country, lang)}</span></>}</div>
                  </div>
                </div>
                <div className="spread">
                  <div className="avatars">{tm.roster.filter((p) => !p.sub).slice(0, 5).map((p) => <Avatar key={p.id} player={p} size={28} />)}</div>
                  <FateChip fate={fate} />
                </div>
                <div className="record">
                  <span><b className="num" dir="ltr">{s.mw}–{s.ml}</b>{t('matches')}</span>
                  <span><b className="num" dir="ltr">{s.gw}–{s.gl}</b>{t('maps')}</span>
                  <span><b className={`num ${s.rd > 0 ? 'pos' : s.rd < 0 ? 'neg' : ''}`} dir="ltr">{s.rd > 0 ? '+' : ''}{s.rd}</b>{t('rounds')}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="panel table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th className="c">#</th>
                  <Th k="name" c={false}>{t('Team')}</Th>
                  <Th k="mp">{t('Played')}</Th>
                  <Th k="mw">{t('W–L')}</Th>
                  <Th k="wr">{t('Win %')}</Th>
                  <Th k="maps">{t('Maps')}</Th>
                  <Th k="rw">{t('Rounds')}</Th>
                  <Th k="rd">{t('RD')}</Th>
                  <th>{t('Form')}</th>
                  <th>{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map(({ tm, s, fate }, i) => (
                  <tr key={tm.id}>
                    <td className="c muted num">{i + 1}</td>
                    <td><Link to={`/teams/${tm.id}`} className="row" style={{ '--gap': '10px' }}><TeamLogo team={tm} size={26} /><b className="ellipsis">{tm.name}</b></Link></td>
                    <td className="c num">{s.mp}</td>
                    <td className="c num"><b>{s.mw}</b>–{s.ml}</td>
                    <td className="c num">{s.winRate == null ? '—' : `${s.winRate}%`}</td>
                    <td className="c num" dir="ltr">{s.gw}–{s.gl}</td>
                    <td className="c num" dir="ltr">{s.rw}–{s.rl}</td>
                    <td className={`c num ${s.rd > 0 ? 'pos' : s.rd < 0 ? 'neg' : ''}`}><bdi dir="ltr">{s.rd > 0 ? '+' : ''}{s.rd}</bdi></td>
                    <td><div className="form-pips">{s.form.map((f, k) => <i key={k} className={f}>{t(f)}</i>)}</div></td>
                    <td><FateChip fate={fate} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}

// ---------------------------------------------------------------- one team
function StatTile({ k, v, s, w, l }) {
  const total = (w || 0) + (l || 0);
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className="v num" dir="ltr">{v}</div>
      {s && <div className="s">{s}</div>}
      {total > 0 && <div className="bar-split"><i className="w" style={{ width: `${(w / total) * 100}%` }} /><i className="l" style={{ width: `${(l / total) * 100}%` }} /></div>}
    </div>
  );
}

export function TeamPage({ id }) {
  const { t, lang } = useLang();
  const { teamById, stages, settings } = useData();
  const tm = teamById.get(Number(id));
  if (!tm) return <div className="wrap page"><Empty icon={<Users />} title={t('Team not found')} /></div>;
  const s = teamStats(stages, tm.id);
  const fate = teamFate(stages, tm);
  const starters = tm.roster.filter((p) => !p.sub);
  const subs = tm.roster.filter((p) => p.sub);
  const mapsPlayed = Object.entries(s.maps);
  return (
    <>
      <section className="team-hero">
        <div className="wrap team-hero-in">
          <TeamLogo team={tm} size={128} />
          <div className="grow">
            <div className="eyebrow">{tm.tag}</div>
            <h1 style={{ marginTop: 8 }}>{tm.name}</h1>
            <div className="tags">
              <FateChip fate={fate} />
              {tm.country && <span className="row" style={{ '--gap': '8px' }}><Flag code={tm.country} /><span className="dim">{countryName(tm.country, lang)}</span></span>}
              <span className="dim">{t('{n} players', { n: tm.roster.length })}</span>
              {s.form.length > 0 && <div className="form-pips" title={t('Last results')}>{s.form.map((f, k) => <i key={k} className={f}>{t(f)}</i>)}</div>}
            </div>
          </div>
        </div>
      </section>
      <div className="wrap page" style={{ paddingTop: 30 }}>
        <section>
          <div className="section-head"><h2 className="section-title">{t('Stats')}</h2></div>
          <div className="stat-grid">
            <StatTile k={t('Matches')} v={`${s.mw}–${s.ml}`} s={s.winRate == null ? t('No matches yet') : t('{p}% win rate', { p: s.winRate })} w={s.mw} l={s.ml} />
            <StatTile k={t('Maps')} v={`${s.gw}–${s.gl}`} s={pct(s.gw, s.gl) == null ? '—' : t('{p}% of maps won', { p: pct(s.gw, s.gl) })} w={s.gw} l={s.gl} />
            <StatTile k={t('Rounds')} v={`${s.rw}–${s.rl}`} s={t('Round difference {d}', { d: `\u2066${s.rd > 0 ? '+' : ''}${s.rd}\u2069` })} w={s.rw} l={s.rl} />
            <StatTile k={t('Starting on attack')} v={`${s.atkW}–${s.atkL}`} s={t('maps won–lost')} w={s.atkW} l={s.atkL} />
            <StatTile k={t('Starting on defense')} v={`${s.defW}–${s.defL}`} s={t('maps won–lost')} w={s.defW} l={s.defL} />
          </div>
          {mapsPlayed.length > 0 && (
            <div className="panel table-wrap" style={{ marginTop: 14 }}>
              <table className="table">
                <thead><tr><th>{t('Map')}</th><th className="c">{t('W–L')}</th><th className="c">{t('Rounds')}</th><th className="c">{t('RD')}</th></tr></thead>
                <tbody>
                  {mapsPlayed.map(([mid, e]) => (
                    <tr key={mid}>
                      <td><span className="row" style={{ '--gap': '8px' }}><MapIcon size={16} color="var(--gold-lo)" />{mapName(settings, mid)}</span></td>
                      <td className="c num"><b>{e.w}</b>–{e.l}</td>
                      <td className="c num" dir="ltr">{e.rw}–{e.rl}</td>
                      <td className={`c num ${e.rw - e.rl > 0 ? 'pos' : e.rw - e.rl < 0 ? 'neg' : ''}`}><bdi dir="ltr">{e.rw - e.rl > 0 ? '+' : ''}{e.rw - e.rl}</bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Roster')}</h2></div>
          {tm.roster.length === 0 ? <div className="panel"><Empty icon={<User />}>{t('Roster not published yet.')}</Empty></div> : (
            <div className="roster">
              {[...starters, ...subs].map((p) => (
                <div key={p.id} className={`pcard ${p.sub ? 'sub' : ''}`}>
                  <div className="ph"><Avatar player={p} size={200} square /></div>
                  {p.cls && <span className="cls"><ClassBadge cls={p.cls} withLabel /></span>}
                  {p.captain && <span className="cap" title={t('Captain')}><Crown /></span>}
                  <div className="bar">
                    <span className="ign ellipsis grow">{p.ign}</span>
                    {p.sub && <span className="chip">{t('Sub')}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {s.upcoming.length > 0 && (
          <section className="section">
            <div className="section-head"><h2 className="section-title">{t('Next matches')}</h2></div>
            <div className="stack" style={{ '--gap': '6px' }}>{s.upcoming.map(({ m, st }) => <MatchRow key={`${st.id}${m.id}`} st={st} m={m} />)}</div>
          </section>
        )}
        <section className="section">
          <div className="section-head"><h2 className="section-title">{t('Match history')}</h2></div>
          {s.history.length ? (
            <div className="stack" style={{ '--gap': '6px' }}>{[...s.history].reverse().map(({ m, st }) => <MatchRow key={`${st.id}${m.id}`} st={st} m={m} perspective={tm.id} />)}</div>
          ) : <div className="panel"><Empty icon={<Trophy />}>{t('No matches played yet.')}</Empty></div>}
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- players
export function PlayersPage() {
  const { t } = useLang();
  const { state } = useData();
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('all');
  const players = state.teams.flatMap((tm) => tm.roster.map((p) => ({ p, tm })));
  const list = players.filter(({ p, tm }) => (cls === 'all' || p.cls === cls) && (!q || p.ign.toLowerCase().includes(q.toLowerCase()) || tm.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('{n} players', { n: players.length })}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('Players')}</h1>
        </div>
        <div className="row-wrap">
          <div className="search" style={{ width: 240 }}><Search /><input className="input input-sm" placeholder={t('Search players')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Seg small value={cls} onChange={setCls} options={[{ value: 'all', label: t('All') }, ...Object.keys(CLASS_LABEL).map((k) => ({ value: k, label: t(CLASS_LABEL[k]) }))]} />
        </div>
      </div>
      {!list.length ? <div className="panel"><Empty icon={<User />} title={t('No players found')} /></div> : (
        <div className="roster">
          {list.map(({ p, tm }) => (
            <Link key={p.id} to={`/teams/${tm.id}`} className={`pcard ${p.sub ? 'sub' : ''}`}>
              <div className="ph"><Avatar player={p} size={200} square /></div>
              {p.cls && <span className="cls"><ClassBadge cls={p.cls} /></span>}
              {p.captain && <span className="cap" title={t('Captain')}><Crown /></span>}
              <div className="bar">
                <TeamLogo team={tm} size={22} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="ign ellipsis" style={{ display: 'block' }}>{p.ign}</span>
                  <span className="muted ellipsis" style={{ display: 'block', fontSize: 12 }}>{tm.name}</span>
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
