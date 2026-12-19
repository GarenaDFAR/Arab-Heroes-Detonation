import { useMemo, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { MatchRow } from '../components/matches.jsx';
import { Seg, Empty } from '../components/ui.jsx';
import { TeamFinder } from '../components/stage.jsx';
import { dayKey, fmtDayLong, localTzName, sameTz, tzName, fixedZone } from '../lib/time.js';
import { CalendarDays, Info } from '../icons.js';

export default function Schedule() {
  const { t, lang } = useLang();
  const { matches, settings } = useData();
  const [filter, setFilter] = useState(() => (matches.some((x) => x.m.status === 'live') ? 'live' : 'all'));
  const [team, setTeam] = useState(null);

  const list = useMemo(() => matches.filter(({ m }) => {
    if (team != null && !m.slots.some((s) => s.team === team)) return false;
    if (filter === 'live') return m.status === 'live';
    if (filter === 'upcoming') return m.status !== 'done';
    if (filter === 'results') return m.status === 'done';
    return true;
  }), [matches, filter, team]);

  const scheduled = list.filter((x) => x.m.scheduledAt).sort((a, b) => Date.parse(a.m.scheduledAt) - Date.parse(b.m.scheduledAt));
  if (filter === 'results') scheduled.reverse();
  const unscheduled = list.filter((x) => !x.m.scheduledAt && x.m.status !== 'pending');
  const days = [];
  for (const x of scheduled) {
    const k = dayKey(x.m.scheduledAt);
    let d = days.find((y) => y.k === k);
    if (!d) days.push((d = { k, iso: x.m.scheduledAt, items: [] }));
    d.items.push(x);
  }
  const todayKey = dayKey(new Date().toISOString());

  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('Matches')}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('Schedule')}</h1>
        </div>
      </div>
      <div className="filters">
        <Seg value={filter} onChange={setFilter} options={[
          { value: 'all', label: t('All') },
          { value: 'live', label: t('Live') },
          { value: 'upcoming', label: t('Upcoming') },
          { value: 'results', label: t('Results') },
        ]} />
        <TeamFinder value={team} onChange={setTeam} />
        {!fixedZone() && (
          <span className="hint row" style={{ '--gap': '6px', marginInlineStart: 'auto' }}>
            <Info size={15} />
            {t('Times are in your time zone ({tz})', { tz: localTzName(lang) })}
            {!sameTz(settings.timezone) && ` · ${t('Tournament time: {tz}', { tz: tzName(settings.timezone, lang) })}`}
          </span>
        )}
      </div>
      {!days.length && !unscheduled.length && (
        <div className="panel"><Empty icon={<CalendarDays />} title={t('Nothing here')}>{filter === 'live' ? t('No match is live right now.') : t('No matches match these filters.')}</Empty></div>
      )}
      {days.map((d) => (
        <section key={d.k} style={{ marginBottom: 18 }}>
          <div className="day-head">
            <h3>{fmtDayLong(d.iso, lang)}</h3>
            {d.k === todayKey && <span className="chip chip-gold">{t('Today')}</span>}
            <span className="muted" style={{ fontSize: 13 }}>{t('{n} matches', { n: d.items.length })}</span>
          </div>
          <div className="stack" style={{ '--gap': '6px' }}>{d.items.map((x) => <MatchRow key={x.key} st={x.st} m={x.m} />)}</div>
        </section>
      ))}
      {unscheduled.length > 0 && (
        <section style={{ marginTop: 18 }}>
          <div className="day-head"><h3>{t('Time to be announced')}</h3></div>
          <div className="stack" style={{ '--gap': '6px' }}>{unscheduled.map((x) => <MatchRow key={x.key} st={x.st} m={x.m} />)}</div>
        </section>
      )}
    </div>
  );
}
