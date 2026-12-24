// "Predict the winner" minigame, voted on the site. Votes go to a Google Apps Script attached to the spreadsheet
// (scripts/vote-apps-script.gs), which saves them in the Vote tab and returns the totals. Its address reaches the site
// through the Refresh job (static-site/votes.json → apiUrl). One vote per browser per question; changing it replaces it.
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { SNAPSHOT } from '../lib/env.js';
import { TeamLogo } from './brand.jsx';
import { Vote, Trophy, Medal, Check } from '../icons.js';

const MINE = 'ah_votes';
function voterId() {
  let id = localStorage.getItem('ah_voter');
  if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('ah_voter', id); }
  return id;
}
const mine = () => { try { return JSON.parse(localStorage.getItem(MINE) || '{}'); } catch { return {}; } };

export function usePredictions() {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!SNAPSHOT) return;
    fetch(`votes.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => {});
  }, []);
  return data;
}

function Poll({ k, m, counts, pick, busy, onVote, t }) {
  const { teamById } = useData();
  const started = m.status === 'done' || m.live || (m.scheduledAt && Date.parse(m.scheduledAt) <= Date.now());
  const ready = m.slots.every((s) => teamById.get(s.team));
  const open = ready && !started && counts?.open !== false;
  const winner = m.status === 'done' ? m.result?.winner : null;
  const total = counts?.total || 0;
  const Icon = k === 'final' ? Trophy : Medal;
  const voted = !!pick;
  return (
    <div className="pred-poll">
      <div className="pred-poll-head">
        <Icon size={16} color="var(--gold)" />
        <b>{k === 'final' ? t('Who wins the final?') : t('Who takes third place?')}</b>
        <span className={`pred-state ${open ? 'open' : 'closed'}`}>{winner ? t('Result') : open ? t('Voting open') : t('Voting closed')}</span>
      </div>
      {m.slots.map((s, i) => {
        const tm = teamById.get(s.team);
        const v = counts?.teams?.find((x) => x.name === tm?.name)?.votes || 0;
        const pct = total ? Math.round((v / total) * 100) : 0;
        const isPick = tm && pick === tm.name;
        return (
          <button key={s.team || i} type="button" disabled={!open || busy || !tm} onClick={() => onVote(k, tm.name)}
            className={`pred-team ${isPick ? 'picked' : ''} ${winner && winner === s.team ? 'won' : ''}`}>
            <TeamLogo team={tm} size={28} />
            <span className="pred-name">{tm?.name || t('TBD')}{(isPick || (winner && winner === s.team)) && <Check size={14} />}</span>
            <span className="pred-bar"><span style={{ width: `${voted || !open ? pct : 0}%` }} /></span>
            <span className="pred-pct num">{voted || !open ? `${pct}%` : ''}</span>
          </button>
        );
      })}
      <div className="pred-foot">
        <span className="num">{t('{n} votes', { n: total })}</span>
        {open && <span>{voted ? t('Your pick: {team} — tap the other team to change it.', { team: pick }) : t('Tap a team to vote.')}</span>}
      </div>
    </div>
  );
}

export function Predictions({ data }) {
  const { t } = useLang();
  const { stages } = useData();
  const [counts, setCounts] = useState(null);
  const [picks, setPicks] = useState(mine);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const api = data?.apiUrl;
  useEffect(() => {
    if (!api) return;
    fetch(`${api}?action=counts`).then((r) => r.json()).then((j) => setCounts(j.polls || null)).catch(() => {});
  }, [api]);
  const st = stages[0];
  if (!api || !st) return null;
  const W = st.matches.filter((m) => m.bracket === 'W');
  const last = Math.max(...W.map((m) => m.round));
  const list = [['final', W.find((m) => m.round === last)], ['third', st.matches.find((m) => m.bracket === '3P')]].filter((x) => x[1]);
  const vote = async (k, team) => {
    setBusy(true); setErr('');
    try {
      const q = new URLSearchParams({ action: 'vote', poll: k, team, voter: voterId() });
      const j = await (await fetch(`${api}?${q}`)).json();
      if (j.polls) setCounts(j.polls);
      if (!j.ok) throw new Error(j.error === 'closed' ? t('Voting for this match is closed.') : t('The vote was not saved. Please try again.'));
      const next = { ...mine(), [k]: team };
      localStorage.setItem(MINE, JSON.stringify(next)); setPicks(next);
    } catch (e) { setErr(e.message || t('The vote was not saved. Please try again.')); }
    setBusy(false);
  };
  return (
    <section className="section pred">
      <div className="section-head">
        <h2 className="section-title"><Vote style={{ verticalAlign: '-3px', marginInlineEnd: 10 }} color="var(--gold)" />{t('Predict the winner')}</h2>
      </div>
      <p className="pred-intro">{t('Pick the champion and the third-place winner. Votes close when each match starts.')}</p>
      {err && <p className="pred-err">{err}</p>}
      <div className="pred-grid">{list.map(([k, m]) => <Poll key={k} k={k} m={m} counts={counts?.[k]} pick={picks[k]} busy={busy} onVote={vote} t={t} />)}</div>
    </section>
  );
}
