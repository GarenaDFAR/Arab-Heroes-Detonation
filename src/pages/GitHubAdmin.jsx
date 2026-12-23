// Admin page of the GitHub Pages copy. Moderators sign in with the username and password the site owner gave them,
// then refresh teams and players from the tournament spreadsheet and change team logos. Visitors never see the
// tools: without a valid login this page only shows the sign-in form, and GitHub refuses any job anyway.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { resizeImage } from '../lib/api.js';
import { TeamLogo, AdminIcon } from '../components/brand.jsx';
import { Field, useConfirm, useToast } from '../components/ui.jsx';
import { fmtStamp } from '../lib/time.js';
import {
  siteRepo, session, passwordSignIn, readFile, startWorkflow, waitRun, latestPublish, siteJobRunning, sleep,
} from '../lib/github.js';
import {
  RefreshCw, FileSpreadsheet, Alert, CircleCheck, ExternalLink, LogOut, ImagePlus, ShieldCheck, Search, Eye, Dices, Users, Copy, Crown, Lock,
} from '../icons.js';

// ---------------------------------------------------------------- sign in
function SignIn({ repo, onSignedIn }) {
  const { t } = useLang();
  const [f, setF] = useState({ username: '', password: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const s = await passwordSignIn(f.username, f.password, repo);
      session.set(s);
      onSignedIn(s);
    } catch (e2) { setErr(t(e2.key || e2.message, e2.vars)); } finally { setBusy(false); }
  };
  return (
    <div className="gha-login">
      <form className="panel login-card topline stack" style={{ '--gap': '16px' }} onSubmit={submit}>
        <div className="row" style={{ '--gap': '12px' }}>
          <span className="admin-badge"><AdminIcon size={26} /></span>
          <div><div className="eyebrow">{t('Administrators only')}</div><h1 style={{ marginTop: 4, fontSize: 24 }}>{t('Admin sign in')}</h1></div>
        </div>
        <Field label={t('Username')}>
          <input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="username" autoCapitalize="none" spellCheck={false} dir="ltr" autoFocus />
        </Field>
        <Field label={t('Password')}>
          <input className="input" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" dir="ltr" />
        </Field>
        {err && <div className="errbox">{err}</div>}
        <button className="btn btn-gold btn-block" disabled={busy || !f.username.trim() || !f.password}>{busy ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <ShieldCheck />}{busy ? t('Signing in…') : t('Sign in')}</button>
        <Link to="/" className="btn btn-quiet btn-sm">{t('Back to the site')}</Link>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- spreadsheet refresh
const STEP = { idle: 0, starting: 1, running: 2, publishing: 3, done: 4 };

function RefreshPanel({ repo, token, user, onBusy, onDone }) {
  const { t, lang } = useLang();
  const toast = useToast();
  const confirm = useConfirm();
  const [last, setLast] = useState(undefined);
  const [step, setStep] = useState('idle');
  const [runUrl, setRunUrl] = useState(null);
  const [err, setErr] = useState(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const loadStatus = useCallback(async () => {
    try { setLast(JSON.parse(await readFile(repo, 'sheet-sync/status.json', token))); } catch { setLast(null); }
  }, [repo, token]);
  useEffect(() => { loadStatus(); }, [loadStatus]);
  useEffect(() => { onBusy?.(step !== 'idle' && step !== 'done'); }, [step, onBusy]);

  const run = async (confirmRemovals = false) => {
    setErr(null);
    setRunUrl(null);
    setStep('starting');
    try {
      const { id, requestId } = await startWorkflow(repo, token, 'sheet-sync.yml', { confirm_removals: confirmRemovals, by: user });
      setStep('running');
      const r = await waitRun(repo, token, id, (x) => setRunUrl(x.html_url));
      let status = null;
      try { status = JSON.parse(await readFile(repo, 'sheet-sync/status.json', token)); } catch { /* not written */ }
      const mine = status && status.requestId === requestId ? status : null;
      if (mine) setLast(mine);
      if (mine?.needsConfirm) {
        setStep('idle');
        const ok = await confirm({
          title: t('Remove {n} teams?', { n: mine.summary.teamsRemoved }),
          body: t('{msg} Continue only if these teams really left the tournament. Otherwise check the spreadsheet first.', { msg: t(mine.error) }),
          danger: true,
          confirmLabel: t('Remove and refresh'),
        });
        if (ok) return run(true);
        return;
      }
      if (r.conclusion !== 'success' || !mine?.ok) {
        setStep('idle');
        setErr(mine?.error ? t(mine.error) : t('The refresh failed. Try again in a minute.'));
        toast(t('Synchronization failed'), 'error');
        return;
      }
      toast(t('Synchronization successful'), 'ok');
      setStep('publishing');
      for (let i = 0; i < 90 && alive.current; i++) {
        const p = await latestPublish(repo, token, r.updated_at || r.created_at);
        if (p?.status === 'completed') {
          if (p.conclusion !== 'success') setErr(t('The teams were saved, but the site could not be updated. Press Refresh again.'));
          break;
        }
        await sleep(5000);
      }
      setStep('done');
      onDone?.();
    } catch (e) {
      setStep('idle');
      setErr(t(e.key || e.message, e.vars));
      toast(t('Synchronization failed'), 'error');
    }
  };

  const busy = step !== 'idle' && step !== 'done';
  const steps = [
    ['starting', t('Starting the refresh')],
    ['running', t('Reading the spreadsheet and updating teams')],
    ['publishing', t('Publishing the updated site (about 1–2 minutes)')],
  ];
  return (
    <section className="panel sync-panel topline">
      <div className="sync-head">
        <div className="row" style={{ '--gap': '12px', minWidth: 0 }}>
          <span className="sync-ico"><FileSpreadsheet /></span>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{t('Admin · Source of truth')}</div>
            <h2 className="sync-title">{t('Tournament spreadsheet')}</h2>
            <small className="dim">{t('One refresh updates the teams and players (“Tournament Teams”), the results and match times (“Tournament Matchs”) and the map-by-map results and live matches (“المباريات”). Change the spreadsheet first, then refresh here.')}</small>
          </div>
        </div>
        <button className="btn btn-gold sync-btn" onClick={() => run(false)} disabled={busy} aria-busy={busy}>
          {busy ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <RefreshCw />}
          {busy ? t('Refreshing…') : t('Refresh Data from tournament spreadsheet')}
        </button>
      </div>

      {(busy || step === 'done') && (
        <ol className="gha-steps" role="status">
          {steps.map(([k, label]) => {
            const state = STEP[step] > STEP[k] ? 'done' : step === k ? 'now' : 'wait';
            return <li key={k} className={state}>{state === 'done' ? <CircleCheck size={16} /> : state === 'now' ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <span className="dot" />}{label}</li>;
          })}
          {step === 'done' && <li className="done"><CircleCheck size={16} />{t('Done. Visitors see the new teams now (reload the page if it was already open).')}</li>}
        </ol>
      )}

      {err && <div className="errbox" role="alert"><b>{t('Synchronization failed')}</b><div style={{ marginTop: 6 }}>{err}</div><div className="dim" style={{ marginTop: 6, fontSize: 12.5 }}>{t('Nothing on the site was changed.')}</div></div>}

      {last === undefined ? <div className="spinner" /> : last && !busy && (last.ok ? (
        <div className="stack" style={{ '--gap': '10px' }}>
          <div className="sync-result ok"><CircleCheck size={18} /><b>{t('Last refresh: successful')}</b><span className="dim">· {fmtStamp(last.at, lang)}{last.by ? ` · ${last.by}` : ''}</span></div>
          <div className="sync-stats">
            <Stat k={t('Updated teams')} v={last.teamsUpdated} />
            <Stat k={t('New teams')} v={last.teamsAdded} />
            <Stat k={t('New players added')} v={last.playersAdded} tone={last.playersAdded ? 'var(--ok)' : undefined} />
            <Stat k={t('Players updated')} v={last.playersUpdated} />
            <Stat k={t('Removed or inactive')} v={(last.playersRemoved || 0) + (last.teamsRemoved || 0)} tone={(last.playersRemoved || last.teamsRemoved) ? 'var(--warn)' : undefined} />
            <Stat k={t('Last synchronization')} v={fmtStamp(last.at, lang)} />
          </div>
          <small className="hint">{t('{p} players removed from rosters, {t} teams removed from the site, {m} players moved to another team.', { p: last.playersRemoved || 0, t: last.teamsRemoved || 0, m: last.playersMoved || 0 })}</small>
          {last.kolVideos != null && <small className="hint">{t('KOL videos in the “Tournament content” tab: {n} ({m} new).', { n: last.kolVideos, m: last.kolNew || 0 })}</small>}
          {last.resultsUpdated != null && <small className="hint">{t('Results changed: {n}.', { n: last.resultsUpdated })}</small>}
          {last.matchTimesUpdated != null && <small className="hint">{t('Match times changed: {n}.', { n: last.matchTimesUpdated })}</small>}
          {last.warnings?.length > 0 && (
            <details className="sync-warn">
              <summary><Alert size={16} />{t('{n} things to check in the spreadsheet', { n: last.warnings.length })}</summary>
              <ul>{last.warnings.map((w, i) => <li key={i} dir="auto">{w}</li>)}</ul>
            </details>
          )}
        </div>
      ) : !err && !last.needsConfirm && (
        <div className="errbox"><b>{t('Last refresh failed')}</b> · {fmtStamp(last.at, lang)}<div style={{ marginTop: 6 }}>{t(last.error)}</div></div>
      ))}
      {last === null && !busy && !err && <p className="hint">{t('No refresh has run yet.')}</p>}
      <p className="hint">{t('Game IDs and Discord usernames are never published on this site. To look them up, open the spreadsheet.')}</p>
    </section>
  );
}

function Stat({ k, v, tone }) {
  return <div className="sync-stat"><span className="k">{k}</span><span className="v num" style={{ color: tone }}>{v}</span></div>;
}

// ---------------------------------------------------------------- team logos
function LogosPanel({ repo, token, user, locked }) {
  const { t } = useLang();
  const toast = useToast();
  const { state } = useData();
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(null); // team id
  const [saved, setSaved] = useState({}); // team id → { logo, state } (shown until the site republishes)
  const input = useRef(null);
  const target = useRef(null);

  const pick = (team) => { target.current = team; input.current?.click(); };
  const onFile = async (file) => {
    const team = target.current;
    if (!file || !team) return;
    setSaving(team.id);
    try {
      if (await siteJobRunning(repo, token)) throw new Error(t('Another change is being saved. Wait until it finishes, then try again.'));
      // GitHub limits what a job can receive, so the logo is made small enough to fit (under ~60 KB of text).
      let logo = null;
      for (const [size, q] of [[512, 0.85], [384, 0.85], [384, 0.7], [256, 0.8], [256, 0.6], [192, 0.6]]) {
        logo = await resizeImage(file, { size, fit: 'contain', quality: q });
        if (logo.length <= 60000) break;
      }
      if (logo.length > 60000) throw new Error(t('This image is too detailed to save. Try a simpler PNG or a smaller file.'));
      const { id } = await startWorkflow(repo, token, 'team-logo.yml', { team_id: String(team.id), logo, by: user });
      setSaved((s) => ({ ...s, [team.id]: { logo, state: 'saving' } }));
      const r = await waitRun(repo, token, id, null, 3000);
      if (r.conclusion !== 'success') throw new Error(t('Saving the logo failed. Try again.'));
      setSaved((s) => ({ ...s, [team.id]: { logo, state: 'saved' } }));
      toast(t('Logo saved. It appears on the site in about 2 minutes.'), 'ok');
    } catch (e) {
      setSaved((s) => { const n = { ...s }; if (n[team.id]?.state === 'saving') delete n[team.id]; return n; });
      toast(t(e.key || e.message, e.vars), 'error');
    } finally {
      setSaving(null);
    }
  };

  const teams = (state?.teams || []).filter((x) => !q.trim() || x.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className="panel panel-pad stack" style={{ '--gap': '14px' }}>
      <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 className="sync-title">{t('Team logos')}</h2>
          <small className="dim">{t('Click a logo to replace it. PNG, JPG or WEBP; transparent PNGs look best.')}</small>
        </div>
        <div className="search" style={{ width: 220 }}><Search /><input className="input input-sm" placeholder={t('Search teams')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {locked && <div className="warnbox"><Alert /><span>{t('Logos can be changed again when the refresh has finished.')}</span></div>}
      <div className="gha-logos">
        {teams.map((x) => (
          <button key={x.id} type="button" className="gha-logo" onClick={() => pick(x)} disabled={locked || saving != null} title={t('Change logo of {n}', { n: x.name })}>
            <span className="img">
              <TeamLogo team={{ ...x, logo: saved[x.id]?.logo || x.logo }} size={64} />
              <span className="over">{saving === x.id ? <span className="spinner" style={{ width: 18, height: 18 }} /> : <ImagePlus />}</span>
            </span>
            <b className="ellipsis">{x.name}</b>
            {saved[x.id]?.state === 'saved' && <small className="ok">{t('Saved')}</small>}
            {saved[x.id]?.state === 'saving' && <small className="dim">{t('Saving…')}</small>}
          </button>
        ))}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </section>
  );
}

// ---------------------------------------------------------------- player details (admins only)
// Written by each spreadsheet refresh to admin-players.json, encrypted with a key made from the site's admin token.
// The token is only known after signing in, so visitors and readers of the public repository can't read it.
async function loadPlayers(token) {
  const r = await fetch(`admin-players.json?t=${Date.now()}`, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('Could not load the player details.');
  const f = await r.json();
  const b = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ah-admin-players:${token}`)), 'AES-GCM', false, ['decrypt']);
  try {
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(f.iv) }, key, b(f.data))));
  } catch {
    throw new Error('The player details were saved with another admin token. Press Refresh Data to update them.');
  }
}

function PlayersPanel({ token, version }) {
  const { t, lang } = useLang();
  const toast = useToast();
  const { state } = useData();
  const [data, setData] = useState(undefined);
  const [err, setErr] = useState(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => {
    let live = true;
    setErr(null);
    loadPlayers(token).then((d) => { if (live) setData(d); }).catch((e) => { if (live) { setData(null); setErr(t(e.message)); } });
    return () => { live = false; };
  }, [token, version, t]);
  const copy = (v) => navigator.clipboard?.writeText(v).then(() => toast(t('Copied')));

  const teams = data ? Object.entries(data.teams).map(([id, x]) => ({ id: Number(id), ...x, logo: state?.teams?.find((s) => s.id === Number(id)) })).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const s = q.trim().toLowerCase();
  const hit = (p) => [p.ign, p.gameId, p.discord].some((v) => String(v || '').toLowerCase().includes(s));
  const shown = !s ? teams : teams.map((x) => (x.name.toLowerCase().includes(s) || (x.sheetName || '').toLowerCase().includes(s) ? x : { ...x, players: x.players.filter(hit) })).filter((x) => x.players.length);

  return (
    <section className="panel panel-pad stack" style={{ '--gap': '14px' }}>
      <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 className="sync-title row" style={{ '--gap': '8px' }}><Users size={20} />{t('Players')}</h2>
          <small className="dim row" style={{ '--gap': '6px' }}><Lock size={12} />{t('Game IDs and Discord usernames: visible to signed-in admins only.')}{data?.at ? ` · ${t('Updated {d}', { d: fmtStamp(data.at, lang) })}` : ''}</small>
        </div>
        <div className="search" style={{ width: 260 }}><Search /><input className="input input-sm" placeholder={t('Search player, Game ID or Discord')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {data === undefined ? <div className="spinner" /> : err ? <div className="warnbox"><Alert /><span>{err}</span></div> : !data ? (
        <div className="warnbox"><Alert /><span>{t('No player details yet. Press Refresh Data from tournament spreadsheet above to load them.')}</span></div>
      ) : !shown.length ? <p className="hint">{t('No player matches your search.')}</p> : (
        <div className="gha-teams">
          {shown.map((x) => {
            const isOpen = !!s || open === x.id;
            return (
              <div key={x.id} className={`gha-team ${isOpen ? 'open' : ''}`}>
                <button type="button" className="gha-team-head" onClick={() => setOpen(open === x.id ? null : x.id)} aria-expanded={isOpen}>
                  {x.logo && <TeamLogo team={x.logo} size={28} />}
                  <b>{x.name}</b>
                  <small className="dim">{t('{n} players', { n: x.players.length })}</small>
                </button>
                {isOpen && (
                  <div className="gha-roster" role="table">
                    <div className="gha-row head" role="row"><span>{t('Player')}</span><span>{t('Game ID')}</span><span>Discord</span></div>
                    {x.players.map((p, i) => (
                      <div key={p.id || i} className="gha-row" role="row">
                        <span className="nm" dir="auto">{p.captain && <Crown size={13} className="cap" />}{p.ign}{p.sub && <em>{t('Sub')}</em>}</span>
                        <span>{p.gameId ? <button type="button" className="mono-chip" onClick={() => copy(p.gameId)} title={t('Copy')} dir="ltr">{p.gameId}<Copy size={11} /></button> : <span className="dim">—</span>}</span>
                        <span>{p.discord ? <button type="button" className="mono-chip" onClick={() => copy(p.discord)} title={t('Copy')} dir="ltr">{p.discord}<Copy size={11} /></button> : <span className="dim">—</span>}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- page
export default function GitHubAdmin() {
  const { t } = useLang();
  const repo = siteRepo();
  const [me, setMe] = useState(() => session.get());
  const [busy, setBusy] = useState(false);
  const [synced, setSynced] = useState(0);
  useEffect(() => { document.title = `${t('Admin')} · Arab Heroes`; }, [t]);

  const signOut = () => { session.clear(); setMe(null); };

  if (!repo) return <div className="wrap page"><div className="errbox">{t('The admin page only works on the published GitHub Pages site.')}</div></div>;
  if (!me?.token) return <div className="wrap page"><SignIn repo={repo} onSignedIn={setMe} /></div>;

  return (
    <div className="wrap page stack" style={{ '--gap': '18px' }}>
      <div className="gha-bar">
        <div className="row" style={{ '--gap': '10px', minWidth: 0 }}>
          <span className="admin-badge"><AdminIcon size={20} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{t('Admin dashboard')}</div>
            <b className="ellipsis" dir="ltr">{me.user}</b>
          </div>
        </div>
        <div className="row-wrap">
          <Link to="/draw" className="btn btn-gold btn-sm"><Dices />{t('Run the draw')}</Link>
          <Link to="/" className="btn btn-ghost btn-sm"><Eye />{t('View site')}</Link>
          <button className="btn btn-ghost btn-sm" onClick={signOut}><LogOut />{t('Sign out')}</button>
        </div>
      </div>
      <RefreshPanel repo={repo} token={me.token} user={me.user} onBusy={setBusy} onDone={() => setSynced((n) => n + 1)} />
      <PlayersPanel token={me.token} version={synced} />
      <LogosPanel repo={repo} token={me.token} user={me.user} locked={busy} />
    </div>
  );
}
