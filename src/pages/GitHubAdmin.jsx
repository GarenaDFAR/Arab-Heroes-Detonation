// Admin page of the GitHub Pages copy. Admins sign in with a GitHub token (write access to the repository),
// refresh teams and players from the tournament spreadsheet, and change team logos. Visitors never see the tools:
// without a valid token this page only shows the sign-in form, and GitHub refuses any change anyway.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { resizeImage } from '../lib/api.js';
import { TeamLogo } from '../components/brand.jsx';
import { Field, useConfirm, useToast } from '../components/ui.jsx';
import { fmtStamp } from '../lib/time.js';
import {
  siteRepo, tokenStore, signIn, readFile, commitFile, startRefresh, findRun, getRun, latestPublish, refreshRunning, sleep,
} from '../lib/github.js';
import {
  RefreshCw, FileSpreadsheet, Alert, CircleCheck, ExternalLink, LogOut, Lock, ImagePlus, ShieldCheck, Search,
} from '../icons.js';

// ---------------------------------------------------------------- sign in
function SignIn({ repo, onSignedIn }) {
  const { t } = useLang();
  const [token, setToken] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const user = await signIn(token.trim(), repo);
      tokenStore.set(token.trim());
      onSignedIn(user, token.trim());
    } catch (e2) { setErr(t(e2.key || e2.message, e2.vars)); } finally { setBusy(false); }
  };
  const [owner] = repo.split('/');
  return (
    <div className="gha-login">
      <form className="panel login-card topline stack" style={{ '--gap': '16px' }} onSubmit={submit}>
        <div className="row" style={{ '--gap': '12px' }}>
          <span className="sync-ico"><Lock /></span>
          <div><div className="eyebrow">{t('Administrators only')}</div><h1 style={{ marginTop: 4, fontSize: 24 }}>{t('Admin sign in')}</h1></div>
        </div>
        <p className="hint">{t('Sign in with a GitHub access token from an account that can edit the {repo} repository. Visitors don’t need to sign in.', { repo })}</p>
        <Field label={t('GitHub access token')}>
          <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder="github_pat_…" autoFocus />
        </Field>
        {err && <div className="errbox">{err}</div>}
        <button className="btn btn-gold btn-block" disabled={busy || token.trim().length < 20}>{busy ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <ShieldCheck />}{t('Sign in')}</button>
        <details className="gha-help">
          <summary>{t('How do I get a token?')}</summary>
          <ol>
            <li>{t('Open')} <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="link-inline">{t('GitHub → New fine-grained token')}<ExternalLink size={12} /></a></li>
            <li>{t('Resource owner: {o}. Repository access: only {repo}.', { o: owner, repo })}</li>
            <li>{t('Permissions → Repository: Actions “Read and write” and Contents “Read and write”.')}</li>
            <li>{t('Generate the token, copy it and paste it here. It stays in this browser tab only and is forgotten when you sign out or close the tab.')}</li>
          </ol>
        </details>
        <Link to="/" className="btn btn-quiet btn-sm">{t('Back to the site')}</Link>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- spreadsheet refresh
const STEP = { idle: 0, starting: 1, running: 2, publishing: 3, done: 4 };

function RefreshPanel({ repo, token, onBusy }) {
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
    const requestId = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    try {
      let id = await startRefresh(repo, token, { confirmRemovals, requestId });
      for (let i = 0; !id && i < 30 && alive.current; i++) {
        await sleep(2000);
        id = (await findRun(repo, token, requestId))?.id;
      }
      if (!id) throw new Error(t('GitHub did not start the refresh. Try again in a minute.'));
      setStep('running');
      let r;
      for (;;) {
        r = await getRun(repo, token, id);
        setRunUrl(r.html_url);
        if (r.status === 'completed' || !alive.current) break;
        await sleep(4000);
      }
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
        setErr(mine?.error ? t(mine.error) : t('The refresh job failed on GitHub. Open the run for details.'));
        toast(t('Synchronization failed'), 'error');
        return;
      }
      toast(t('Synchronization successful'), 'ok');
      setStep('publishing');
      for (let i = 0; i < 90 && alive.current; i++) {
        const p = await latestPublish(repo, token, r.updated_at || r.created_at);
        if (p?.status === 'completed') {
          if (p.conclusion !== 'success') setErr(t('The teams were saved, but publishing the site failed. Open the Actions tab on GitHub to run “Publish to GitHub Pages” again.'));
          break;
        }
        await sleep(5000);
      }
      setStep('done');
    } catch (e) {
      setStep('idle');
      setErr(t(e.key || e.message, e.vars));
      toast(t('Synchronization failed'), 'error');
    }
  };

  const busy = step !== 'idle' && step !== 'done';
  const steps = [
    ['starting', t('Starting the refresh on GitHub')],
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
            <small className="dim">{t('Teams and players come from the “{tab}” tab. Change registrations in the spreadsheet, then refresh here.', { tab: 'Tournament Teams' })}</small>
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
          {runUrl && <li className="wait"><a href={runUrl} target="_blank" rel="noreferrer" className="link-inline">{t('Open this run on GitHub')}<ExternalLink size={12} /></a></li>}
        </ol>
      )}

      {err && <div className="errbox" role="alert"><b>{t('Synchronization failed')}</b><div style={{ marginTop: 6 }}>{err}</div><div className="dim" style={{ marginTop: 6, fontSize: 12.5 }}>{t('Nothing on the site was changed.')}</div></div>}

      {last === undefined ? <div className="spinner" /> : last && !busy && (last.ok ? (
        <div className="stack" style={{ '--gap': '10px' }}>
          <div className="sync-result ok"><CircleCheck size={18} /><b>{t('Last refresh: successful')}</b><span className="dim">· {fmtStamp(last.at, lang)}{last.by ? ` · @${last.by}` : ''}</span></div>
          <div className="sync-stats">
            <Stat k={t('Updated teams')} v={last.teamsUpdated} />
            <Stat k={t('New teams')} v={last.teamsAdded} />
            <Stat k={t('New players added')} v={last.playersAdded} tone={last.playersAdded ? 'var(--ok)' : undefined} />
            <Stat k={t('Players updated')} v={last.playersUpdated} />
            <Stat k={t('Removed or inactive')} v={(last.playersRemoved || 0) + (last.teamsRemoved || 0)} tone={(last.playersRemoved || last.teamsRemoved) ? 'var(--warn)' : undefined} />
            <Stat k={t('Last synchronization')} v={fmtStamp(last.at, lang)} />
          </div>
          <small className="hint">{t('{p} players removed from rosters, {t} teams removed from the site, {m} players moved to another team.', { p: last.playersRemoved || 0, t: last.teamsRemoved || 0, m: last.playersMoved || 0 })}</small>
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
function LogosPanel({ repo, token, locked }) {
  const { t } = useLang();
  const toast = useToast();
  const { state } = useData();
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(null); // team id
  const [saved, setSaved] = useState({}); // team id → new logo (shown until the site republishes)
  const input = useRef(null);
  const target = useRef(null);

  const pick = (team) => { target.current = team; input.current?.click(); };
  const onFile = async (file) => {
    const team = target.current;
    if (!file || !team) return;
    setSaving(team.id);
    try {
      if (await refreshRunning(repo, token)) throw new Error(t('A spreadsheet refresh is running. Wait until it finishes, then change the logo.'));
      const logo = await resizeImage(file, { size: 512, fit: 'contain' });
      for (let attempt = 0; ; attempt++) {
        const data = JSON.parse(await readFile(repo, 'static-site/state.json', token));
        const tm = data.teams.find((x) => x.id === team.id);
        if (!tm) throw new Error(t('Team not found'));
        tm.logo = logo;
        try {
          await commitFile(repo, token, 'static-site/state.json', JSON.stringify(data), `Change the logo of ${tm.name}`);
          break;
        } catch (e) {
          if (attempt >= 2 || ![409, 422].includes(e.status)) throw e;
          await sleep(1500); // the site changed at the same moment: read it again and retry
        }
      }
      setSaved((s) => ({ ...s, [team.id]: logo }));
      toast(t('Logo saved. It appears on the site in about 2 minutes.'), 'ok');
    } catch (e) {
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
              <TeamLogo team={{ ...x, logo: saved[x.id] || x.logo }} size={64} />
              <span className="over">{saving === x.id ? <span className="spinner" style={{ width: 18, height: 18 }} /> : <ImagePlus />}</span>
            </span>
            <b className="ellipsis">{x.name}</b>
            {saved[x.id] && <small className="ok">{t('Saved')}</small>}
          </button>
        ))}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </section>
  );
}

// ---------------------------------------------------------------- page
export default function GitHubAdmin() {
  const { t } = useLang();
  const repo = siteRepo();
  const [token, setToken] = useState(() => tokenStore.get());
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(!!token);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || user) return;
    signIn(token, repo).then(setUser).catch(() => { tokenStore.clear(); setToken(''); }).finally(() => setChecking(false));
  }, [token, user, repo]);
  useEffect(() => { document.title = `${t('Admin')} · Arab Heroes`; }, [t]);

  const signOut = () => { tokenStore.clear(); setToken(''); setUser(null); };

  if (!repo) return <div className="wrap page"><div className="errbox">{t('The admin page only works on the published GitHub Pages site.')}</div></div>;
  if (checking) return <div className="wrap page" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}><div className="spinner" /></div>;
  if (!user) return <div className="wrap page"><SignIn repo={repo} onSignedIn={(u, tk) => { setUser(u); setToken(tk); }} /></div>;

  return (
    <div className="wrap page stack" style={{ '--gap': '18px' }}>
      <div className="gha-bar">
        <div className="row" style={{ '--gap': '10px', minWidth: 0 }}>
          <img src={user.avatar} alt="" width={36} height={36} className="gha-avatar" />
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{t('Admin dashboard')}</div>
            <b className="ellipsis">@{user.login}</b>
          </div>
        </div>
        <div className="row-wrap">
          <Link to="/" className="btn btn-ghost btn-sm">{t('View site')}</Link>
          <button className="btn btn-ghost btn-sm" onClick={signOut}><LogOut />{t('Sign out')}</button>
        </div>
      </div>
      <RefreshPanel repo={repo} token={token} onBusy={setBusy} />
      <LogosPanel repo={repo} token={token} locked={busy} />
    </div>
  );
}
