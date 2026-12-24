// "Predict the winner" minigame: votes come from a Google Form whose answers land in the spreadsheet. The Refresh job
// counts them into static-site/votes.json (totals only); this card shows the share of each team and links to the form.
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { SNAPSHOT } from '../lib/env.js';
import { TeamLogo } from './brand.jsx';
import { Vote, Trophy, Medal, ExternalLink, Check } from '../icons.js';

export function usePredictions() {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!SNAPSHOT) return;
    fetch(`votes.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => {});
  }, []);
  return data;
}

function Poll({ poll, t }) {
  const { teamById, stages } = useData();
  const m = stages[0]?.matches.find((x) => x.id === poll.matchId);
  const started = m && (m.status === 'done' || m.live || (m.scheduledAt && Date.parse(m.scheduledAt) <= Date.now()));
  const winner = m?.status === 'done' ? m.result?.winner : null;
  const total = poll.total || 0;
  const Icon = poll.key === 'final' ? Trophy : Medal;
  return (
    <div className="pred-poll">
      <div className="pred-poll-head">
        <Icon size={16} color="var(--gold)" />
        <b>{poll.key === 'final' ? t('Who wins the final?') : t('Who takes third place?')}</b>
        <span className={`pred-state ${started ? 'closed' : 'open'}`}>{winner ? t('Result') : started ? t('Voting closed') : t('Voting open')}</span>
      </div>
      {poll.teams.map((x) => {
        const tm = teamById.get(x.id);
        const pct = total ? Math.round((x.votes / total) * 100) : 0;
        return (
          <div key={x.id || Math.random()} className={`pred-team ${winner && winner === x.id ? 'won' : ''}`}>
            <TeamLogo team={tm} size={28} />
            <span className="pred-name">{tm?.name || t('TBD')}{winner && winner === x.id && <Check size={14} />}</span>
            <span className="pred-bar"><span style={{ width: `${pct}%` }} /></span>
            <span className="pred-pct num">{pct}%</span>
          </div>
        );
      })}
      <div className="pred-foot num">{t('{n} votes', { n: total })}</div>
    </div>
  );
}

export function Predictions({ data }) {
  const { t } = useLang();
  const { stages } = useData();
  if (!data?.formUrl || !data.polls?.length) return null;
  const polls = data.polls.filter((p) => p.teams.some((x) => x.id));
  if (!polls.length) return null;
  const ms = polls.map((p) => stages[0]?.matches.find((x) => x.id === p.matchId)).filter(Boolean);
  const allClosed = ms.length && ms.every((m) => m.status === 'done' || m.live || (m.scheduledAt && Date.parse(m.scheduledAt) <= Date.now()));
  return (
    <section className="section pred">
      <div className="section-head">
        <h2 className="section-title"><Vote style={{ verticalAlign: '-3px', marginInlineEnd: 10 }} color="var(--gold)" />{t('Predict the winner')}</h2>
        {!allClosed && data.open !== false && (
          <a className="btn btn-gold" href={data.formUrl} target="_blank" rel="noreferrer"><ExternalLink />{t('Vote now')}</a>
        )}
      </div>
      <p className="pred-intro">{allClosed ? t('Voting is closed. Here is what the community predicted.') : t('Pick the champion and the third-place winner. Votes close when each match starts.')}</p>
      <div className="pred-grid">{polls.map((p) => <Poll key={p.key} poll={p} t={t} />)}</div>
    </section>
  );
}
