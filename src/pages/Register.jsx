import { useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { api } from '../lib/api.js';
import { ImageInput, Field, useToast } from '../components/ui.jsx';
import { CLASS_LABEL } from '../components/brand.jsx';
import { COUNTRIES } from '../../shared/countries.js';
import { Plus, Trash, Crown, CircleCheck, Lock } from '../icons.js';

const newPlayer = (i) => ({ key: Math.random(), ign: '', uid: '', cls: ['assault', 'support', 'engineer', 'recon', 'assault'][i % 5], photo: null, captain: i === 0, sub: i >= 5 });

/** Roster editor shared by registration and the staff team editor. */
export function RosterEditor({ roster, setRoster, max, min, showUid = true, showDiscord = false }) {
  const { t } = useLang();
  const upd = (i, patch) => setRoster(roster.map((p, k) => (k === i ? { ...p, ...patch } : patch.captain ? { ...p, captain: false } : p)));
  return (
    <div>
      {roster.map((p, i) => (
        <div key={p.key || p.id} className={`player-row${showDiscord ? ' has-discord' : ''}`}>
          <ImageInput value={p.photo} onChange={(photo) => upd(i, { photo })} size={52} fit="cover" px={400} round label={t('Player photo')} />
          <input className="input" placeholder={t('In-game name')} value={p.ign} onChange={(e) => upd(i, { ign: e.target.value })} maxLength={24} aria-label={t('In-game name')} />
          {showUid ? <input className="input" placeholder={t('Delta Force UID')} value={p.uid || ''} onChange={(e) => upd(i, { uid: e.target.value })} maxLength={24} aria-label={t('Delta Force UID')} /> : <span />}
          {showDiscord && <input className="input" placeholder={t('Discord username')} value={p.discord || ''} onChange={(e) => upd(i, { discord: e.target.value })} maxLength={40} aria-label={t('Discord username')} dir="ltr" />}
          <select className="select" value={p.cls || ''} onChange={(e) => upd(i, { cls: e.target.value || null })} aria-label={t('Main class')}>
            <option value="">{t('Main class')}</option>
            {Object.keys(CLASS_LABEL).map((k) => <option key={k} value={k}>{t(CLASS_LABEL[k])}</option>)}
          </select>
          <div className="flags">
            <button type="button" className={`btn btn-xs ${p.captain ? 'btn-gold' : 'btn-ghost'}`} onClick={() => upd(i, { captain: true })} title={t('Captain')}><Crown />{t('C')}</button>
            <button type="button" className={`btn btn-xs ${p.sub ? 'btn-gold' : 'btn-ghost'}`} onClick={() => upd(i, { sub: !p.sub })}>{t('Sub')}</button>
            <button type="button" className="btn btn-xs btn-quiet btn-icon" disabled={roster.length <= 1} onClick={() => setRoster(roster.filter((_, k) => k !== i))} aria-label={t('Remove player')}><Trash /></button>
          </div>
        </div>
      ))}
      <div className="spread" style={{ marginTop: 14 }}>
        <span className="hint">{t('{n} of {max} players · at least {min} starters', { n: roster.length, max, min })}</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={roster.length >= max} onClick={() => setRoster([...roster, newPlayer(roster.length)])}><Plus />{t('Add player')}</button>
      </div>
    </div>
  );
}

export default function Register() {
  const { t, lang } = useLang();
  const { settings: s, state } = useData();
  const toast = useToast();
  const [team, setTeam] = useState({ name: '', tag: '', country: '', logo: null });
  const [roster, setRoster] = useState(() => Array.from({ length: s.minPlayers || 5 }, (_, i) => newPlayer(i)));
  const [contact, setContact] = useState({ discord: '', email: '', phone: '' });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [err, setErr] = useState(null);

  if (!s.registrationOpen) {
    return (
      <div className="wrap page" style={{ maxWidth: 720 }}>
        <div className="panel panel-pad" style={{ textAlign: 'center', padding: 48 }}>
          <Lock size={34} color="var(--gold)" />
          <h1 className="page-title" style={{ marginTop: 14 }}>{t('Registration is closed')}</h1>
          <p className="dim" style={{ marginTop: 10 }}>{t('Follow the bracket and schedule to watch the tournament.')}</p>
          <Link to="/bracket" className="btn btn-gold" style={{ marginTop: 22 }}>{t('View bracket')}</Link>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="wrap page" style={{ maxWidth: 720 }}>
        <div className="panel panel-pad topline" style={{ textAlign: 'center', padding: 48 }}>
          <CircleCheck size={40} color="var(--ok)" />
          <h1 className="page-title" style={{ marginTop: 14 }}>{t('Registration received')}</h1>
          <p className="dim" style={{ marginTop: 12 }}>{done.waitlist ? t('All {n} spots are taken, so your team is on the waiting list. We will contact the captain if a spot opens.', { n: s.maxTeams }) : t('Our moderators will review your team and contact the captain. Keep this reference code:')}</p>
          <div className="secret" style={{ justifyContent: 'center', margin: '20px auto 0', maxWidth: 240 }}>{done.ref}</div>
          <Link to="/" className="btn btn-ghost" style={{ marginTop: 24 }}>{t('Back to overview')}</Link>
        </div>
      </div>
    );
  }

  const starters = roster.filter((p) => p.ign.trim() && !p.sub).length;
  const steps = [
    { id: 'team', label: t('Team'), ok: team.name.trim().length >= 2 && team.tag.trim() },
    { id: 'roster', label: t('Roster'), ok: starters >= (s.minPlayers || 5) },
    { id: 'contact', label: t('Contact'), ok: !!(contact.discord || contact.email || contact.phone) },
    { id: 'confirm', label: t('Confirm'), ok: agree },
  ];
  const ready = steps.every((x) => x.ok);

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (!ready) { setErr(t('Fill in every step first.')); return; }
    setBusy(true);
    try {
      const r = await api('/register', { method: 'POST', body: { ...team, roster, contact, agree } });
      setDone(r);
      window.scrollTo(0, 0);
    } catch (e2) {
      setErr(e2.message);
      toast(e2.message, 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('{a} of {b} spots filled', { a: state.counts.approved, b: s.maxTeams })}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('Register your team')}</h1>
        </div>
      </div>
      <form className="reg" onSubmit={submit} noValidate>
        <nav className="reg-steps" aria-label={t('Steps')}>
          {steps.map((x, i) => <a key={x.id} href={`#${x.id}`} className={x.ok ? 'done' : ''}><span className="n">{x.ok ? '✓' : i + 1}</span>{x.label}</a>)}
        </nav>
        <div>
          <section id="team" className="panel form-section topline">
            <div className="panel-title" style={{ marginBottom: 18 }}>1 · {t('Team')}</div>
            <div className="row" style={{ '--gap': '20px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div className="stack" style={{ '--gap': '8px', alignItems: 'center' }}>
                <ImageInput value={team.logo} onChange={(logo) => setTeam({ ...team, logo })} size={112} label={t('Team logo')} />
                <span className="hint">{t('Logo (square, PNG)')}</span>
              </div>
              <div className="form-grid grow" style={{ minWidth: 260 }}>
                <Field label={t('Team name')} className="full"><input className="input" value={team.name} onChange={(e) => setTeam({ ...team, name: e.target.value })} maxLength={32} required /></Field>
                <Field label={t('Tag')} hint={t('1–5 characters, shown on small screens')}><input className="input" value={team.tag} onChange={(e) => setTeam({ ...team, tag: e.target.value.toUpperCase() })} maxLength={5} required /></Field>
                <Field label={t('Country')}>
                  <select className="select" value={team.country} onChange={(e) => setTeam({ ...team, country: e.target.value })}>
                    <option value="">—</option>
                    {COUNTRIES.map(([c, en, ar]) => <option key={c} value={c}>{lang === 'ar' ? ar : en}</option>)}
                  </select>
                </Field>
              </div>
            </div>
          </section>
          <section id="roster" className="panel form-section">
            <div className="panel-title" style={{ marginBottom: 8 }}>2 · {t('Roster')}</div>
            <p className="hint" style={{ marginBottom: 8 }}>{t('Add your 5 starters and up to {n} substitutes. Photos are optional but make the bracket look great.', { n: Math.max(0, s.maxPlayers - 5) })}</p>
            <RosterEditor roster={roster} setRoster={setRoster} max={s.maxPlayers} min={s.minPlayers} />
          </section>
          <section id="contact" className="panel form-section">
            <div className="panel-title" style={{ marginBottom: 8 }}>3 · {t('Captain contact')}</div>
            <p className="hint" style={{ marginBottom: 14 }}>{t('Only moderators can see this. Give at least one.')}</p>
            <div className="form-grid">
              <Field label="Discord"><input className="input" value={contact.discord} onChange={(e) => setContact({ ...contact, discord: e.target.value })} maxLength={40} /></Field>
              <Field label={t('Email')}><input className="input" type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} maxLength={80} /></Field>
              <Field label={t('Phone / WhatsApp')}><input className="input" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} maxLength={24} dir="ltr" /></Field>
            </div>
          </section>
          <section id="confirm" className="panel form-section">
            <div className="panel-title" style={{ marginBottom: 14 }}>4 · {t('Confirm')}</div>
            <label className="row" style={{ alignItems: 'flex-start', cursor: 'pointer' }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 4, accentColor: 'var(--gold)' }} />
              <span>{t('Our team has read and accepts the')} <Link to="/rules" target="_blank" className="gold">{t('tournament rules')}</Link>.</span>
            </label>
            {err && <div className="errbox" style={{ marginTop: 16 }}>{err}</div>}
            <button className="btn btn-gold btn-lg" style={{ marginTop: 20 }} disabled={busy}>{busy ? t('Sending…') : t('Submit registration')}</button>
          </section>
        </div>
      </form>
    </div>
  );
}
