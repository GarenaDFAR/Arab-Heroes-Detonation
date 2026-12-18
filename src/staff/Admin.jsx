import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useAuth } from '../lib/data.jsx';
import { api, uploadImage } from '../lib/api.js';
import { Field, Modal, Switch, Empty, ImageInput, useAsync, useConfirm, useToast } from '../components/ui.jsx';
import { fmtStamp, toLocalInput, fromLocalInput, tzName } from '../lib/time.js';
import {
  UserPlus, KeyRound, Trash, Copy, Ban, Check, ShieldCheck, Save, Plus, ArrowUp, ArrowDown, ImagePlus, X, Download, FileUp, RotateCcw, Alert, Search, Logs,
} from '../icons.js';

function useLoad(path, key) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => api(path).then((d) => setData(d[key])).catch((e) => setErr(e.message)), [path, key]);
  useEffect(() => { load(); }, [load]);
  return [data, load, err];
}

// ---------------------------------------------------------------- staff accounts
function SecretModal({ title, user, password, onClose }) {
  const { t } = useLang();
  const toast = useToast();
  const copy = async () => { try { await navigator.clipboard.writeText(password); toast(t('Copied')); } catch { /* ignore */ } };
  return (
    <Modal title={title} onClose={onClose} footer={<button className="btn btn-gold" onClick={onClose}>{t('Done')}</button>}>
      <div className="stack" style={{ '--gap': '14px' }}>
        <p className="dim">{t('Send these sign-in details to {n} privately (for example in a Discord DM). The password is shown only once. They choose their own password when they first sign in.', { n: user })}</p>
        <Field label={t('Username')}><div className="secret" dir="ltr">{user}</div></Field>
        <Field label={t('Temporary password')}>
          <div className="secret" dir="ltr"><span className="grow">{password}</span><button className="btn btn-quiet btn-xs btn-icon" onClick={copy} aria-label={t('Copy')}><Copy /></button></div>
        </Field>
        <p className="hint">{t('Sign-in page')}: <span dir="ltr">{window.location.origin}/staff</span></p>
      </div>
    </Modal>
  );
}

function AddUser({ onClose, onCreated }) {
  const { t } = useLang();
  const [busy, run] = useAsync();
  const [f, setF] = useState({ username: '', displayName: '', role: 'moderator' });
  const submit = (e) => {
    e.preventDefault();
    run(() => api('/admin/users', { method: 'POST', body: f })).then((r) => onCreated(f.username, r.tempPassword)).catch(() => {});
  };
  return (
    <Modal title={t('Add staff member')} onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>{t('Cancel')}</button><button className="btn btn-gold" onClick={submit} disabled={busy || f.username.length < 3}><UserPlus />{t('Create account')}</button></>}>
      <form className="stack" style={{ '--gap': '14px' }} onSubmit={submit}>
        <Field label={t('Username')} hint={t('Letters, numbers, dots, dashes or underscores. Used to sign in.')}><input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.replace(/\s/g, '') })} dir="ltr" autoFocus maxLength={32} /></Field>
        <Field label={t('Display name')}><input className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} maxLength={40} /></Field>
        <Field label={t('Role')}>
          <div className="stack" style={{ '--gap': '8px' }}>
            {[['moderator', t('Moderator'), t('Runs the event: matches, brackets, draw, teams, format, rules and news.')], ['admin', t('Admin'), t('Everything moderators can do, plus staff accounts, site settings, audit log and backups.')]].map(([v, l, d]) => (
              <label key={v} className="row panel" style={{ padding: '10px 12px', alignItems: 'flex-start', cursor: 'pointer', borderColor: f.role === v ? 'var(--gold)' : undefined }}>
                <input type="radio" name="role" checked={f.role === v} onChange={() => setF({ ...f, role: v })} style={{ marginTop: 4 }} />
                <div><b>{l}</b><div className="hint">{d}</div></div>
              </label>
            ))}
          </div>
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function UsersPage() {
  const { t, lang } = useLang();
  const { user: me } = useAuth();
  const [users, reload] = useLoad('/admin/users', 'users');
  const [busy, run] = useAsync();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState(null);

  const patch = (u, body, msg) => run(() => api(`/admin/users/${u.id}`, { method: 'PATCH', body }), msg).then(reload).catch(() => {});
  const resetPw = async (u) => {
    if (!(await confirm({ title: t('Reset password for {n}?', { n: u.displayName }), body: t('They are signed out everywhere and get a new temporary password.'), confirmLabel: t('Reset password') }))) return;
    run(() => api(`/admin/users/${u.id}/reset-password`, { method: 'POST' })).then((r) => { setSecret({ user: u.username, password: r.tempPassword, title: t('New temporary password') }); reload(); }).catch(() => {});
  };
  const del = async (u) => {
    if (!(await confirm({ title: t('Delete {n}?', { n: u.displayName }), body: t('The account is removed. Their past actions stay in the audit log.'), danger: true, confirmLabel: t('Delete account') }))) return;
    run(() => api(`/admin/users/${u.id}`, { method: 'DELETE' }), t('Account deleted')).then(reload).catch(() => {});
  };
  const toggleRole = async (u) => {
    const role = u.role === 'admin' ? 'moderator' : 'admin';
    if (!(await confirm({ title: role === 'admin' ? t('Make {n} an admin?', { n: u.displayName }) : t('Make {n} a moderator?', { n: u.displayName }), body: role === 'admin' ? t('Admins have full control, including staff accounts and resetting all data.') : t('They lose access to staff accounts, settings, audit log and backups.'), confirmLabel: t('Change role') }))) return;
    patch(u, { role }, t('Role changed'));
  };

  return (
    <div className="stack" style={{ '--gap': '16px' }}>
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <p className="dim" style={{ maxWidth: 640 }}>{t('Moderators run the tournament. Admins also manage staff accounts, site settings and backups. New accounts get a temporary password that must be changed at first sign-in.')}</p>
        <button className="btn btn-gold btn-sm" onClick={() => setAdding(true)}><UserPlus />{t('Add staff member')}</button>
      </div>
      {!users ? <div className="spinner" /> : (
        <div className="panel table-wrap">
          <table className="table">
            <thead><tr><th>{t('Name')}</th><th>{t('Role')}</th><th>{t('Status')}</th><th>{t('Last sign-in')}</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={u.disabled ? { opacity: 0.55 } : undefined}>
                  <td><b>{u.displayName}</b>{u.id === me.id && <span className="muted"> · {t('you')}</span>}<div className="hint" dir="ltr" style={{ textAlign: 'start' }}>@{u.username}</div></td>
                  <td><span className={`chip role-${u.role}`}>{u.role === 'admin' ? t('Admin') : t('Moderator')}</span></td>
                  <td>{u.disabled ? <span className="chip chip-red">{t('Disabled')}</span> : u.mustChange ? <span className="chip chip-warn">{t('Awaiting first sign-in')}</span> : <span className="chip chip-ok">{t('Active')}</span>}</td>
                  <td className="dim nowrap">{u.lastLogin ? fmtStamp(u.lastLogin, lang) : '—'}</td>
                  <td>
                    {u.id !== me.id && (
                      <div className="row" style={{ '--gap': '4px', justifyContent: 'flex-end' }}>
                        <button className="btn btn-ghost btn-xs" onClick={() => toggleRole(u)} disabled={busy}><ShieldCheck />{u.role === 'admin' ? t('Make moderator') : t('Make admin')}</button>
                        <button className="btn btn-ghost btn-xs btn-icon" onClick={() => resetPw(u)} disabled={busy} title={t('Reset password')} aria-label={t('Reset password')}><KeyRound /></button>
                        <button className="btn btn-ghost btn-xs btn-icon" onClick={() => patch(u, { disabled: !u.disabled }, u.disabled ? t('Account enabled') : t('Account disabled'))} disabled={busy} title={u.disabled ? t('Enable') : t('Disable')} aria-label={u.disabled ? t('Enable') : t('Disable')}>{u.disabled ? <Check /> : <Ban />}</button>
                        <button className="btn btn-quiet btn-xs btn-icon" onClick={() => del(u)} disabled={busy} title={t('Delete')} aria-label={t('Delete')}><Trash /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddUser onClose={() => setAdding(false)} onCreated={(user, password) => { setAdding(false); setSecret({ user, password, title: t('Account created') }); reload(); }} />}
      {secret && <SecretModal {...secret} onClose={() => setSecret(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- site settings
function WideImage({ value, onChange, width = 1920, height = 1080, label, w = 240 }) {
  const { t } = useLang();
  const toast = useToast();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const take = async (file) => {
    if (!file) return;
    setBusy(true);
    try { onChange(await uploadImage(file, { width, height, fit: 'cover' })); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div
      className="img-drop cover"
      style={{ width: w, height: Math.round((w * height) / width), borderRadius: 2 }}
      role="button" tabIndex={0} aria-label={label} title={label}
      onClick={() => ref.current?.click()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ref.current?.click(); } }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files?.[0]); }}
    >
      {value ? <img src={value} alt="" /> : <ImagePlus />}
      {busy && <div className="busy"><div className="spinner" /></div>}
      {value && !busy && <button type="button" className="clear" aria-label={t('Remove image')} onClick={(e) => { e.stopPropagation(); onChange(null); }}><X /></button>}
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

const TIMEZONES = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Bahrain', 'Asia/Muscat', 'Asia/Baghdad', 'Asia/Amman', 'Asia/Beirut', 'Asia/Damascus', 'Asia/Jerusalem', 'Africa/Cairo', 'Africa/Tripoli', 'Africa/Tunis', 'Africa/Algiers', 'Africa/Casablanca', 'Africa/Khartoum', 'Europe/Istanbul', 'Europe/London', 'UTC'];
const EDIT_KEYS = ['name_ar', 'name_en', 'subtitle_ar', 'subtitle_en', 'tagline_ar', 'tagline_en', 'modeLabel_ar', 'modeLabel_en', 'prizeAmount', 'prizeUnit_ar', 'prizeUnit_en', 'prizes', 'logo', 'heroImage', 'startDate', 'endDate', 'timezone', 'registrationOpen', 'maxTeams', 'minPlayers', 'maxPlayers', 'roundsToWin', 'minutesPerMap', 'parallelMatches', 'maps', 'discordUrl', 'streamUrl', 'tiktokUrl', 'youtubeUrl', 'instagramUrl', 'facebookUrl'];

function Pair({ label, f, k, set, max = 200 }) {
  const { t } = useLang();
  return (
    <div className="opt-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
      <Field label={`${label} · ${t('Arabic')}`}><input className="input" dir="rtl" value={f[`${k}_ar`] || ''} maxLength={max} onChange={(e) => set({ [`${k}_ar`]: e.target.value })} /></Field>
      <Field label={`${label} · ${t('English')}`}><input className="input" dir="ltr" value={f[`${k}_en`] || ''} maxLength={max} onChange={(e) => set({ [`${k}_en`]: e.target.value })} /></Field>
    </div>
  );
}

function Section({ title, children, hint }) {
  return (
    <section className="panel">
      <div className="panel-head"><div className="panel-title">{title}</div></div>
      <div className="stack" style={{ '--gap': '16px', padding: 18 }}>{hint && <p className="hint">{hint}</p>}{children}</div>
    </section>
  );
}

export function SettingsPage() {
  const { t, lang } = useLang();
  const [busy, run] = useAsync();
  const [server, reload] = useLoad('/admin/settings', 'settings');
  const [f, setF] = useState(null);
  useEffect(() => { if (server) setF(Object.fromEntries(EDIT_KEYS.map((k) => [k, server[k]]))); }, [server]);
  if (!f) return <div className="spinner" />;
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const dirty = JSON.stringify(f) !== JSON.stringify(Object.fromEntries(EDIT_KEYS.map((k) => [k, server[k]])));
  const save = () => run(() => api('/admin/settings', { method: 'PUT', body: f }), t('Settings saved')).then(reload).catch(() => {});
  const num = (k, min, max) => <input className="input" type="number" min={min} max={max} value={f[k] ?? ''} onChange={(e) => set({ [k]: e.target.value === '' ? '' : Number(e.target.value) })} dir="ltr" />;
  const maps = f.maps || [];
  const setMap = (i, patch) => set({ maps: maps.map((m, k) => (k === i ? { ...m, ...patch } : m)) });
  const moveMap = (i, d) => { const a = [...maps]; [a[i], a[i + d]] = [a[i + d], a[i]]; set({ maps: a }); };
  const prizes = f.prizes || [];
  const setPrize = (i, patch) => set({ prizes: prizes.map((p, k) => (k === i ? { ...p, ...patch } : p)) });

  return (
    <div className="stack" style={{ '--gap': '20px', maxWidth: 1000 }}>
      <Section title={t('Branding')} hint={t('The logo appears in the header, the home page and the draw. Upload one only to replace the built-in logo, and use a transparent PNG. The hero image is the large background on the home page (16:9).')}>
        <div className="row-wrap" style={{ '--gap': '24px', alignItems: 'flex-start' }}>
          <div className="stack" style={{ '--gap': '6px' }}><span className="label">{t('Tournament logo')}</span><ImageInput value={f.logo} onChange={(logo) => set({ logo })} size={120} px={800} label={t('Tournament logo')} />{!f.logo && <span className="hint">{t('Empty: the built-in Arab Heroes logo is used.')}</span>}</div>
          <div className="stack" style={{ '--gap': '6px' }}><span className="label">{t('Hero image')}</span><WideImage value={f.heroImage} onChange={(heroImage) => set({ heroImage })} label={t('Hero image')} /></div>
        </div>
        <Pair label={t('Tournament name')} f={f} k="name" set={set} max={60} />
        <Pair label={t('Subtitle')} f={f} k="subtitle" set={set} max={80} />
        <Pair label={t('Tagline')} f={f} k="tagline" set={set} max={80} />
        <Pair label={t('Mode label')} f={f} k="modeLabel" set={set} max={60} />
        <div className="opt-grid" style={{ gridTemplateColumns: '180px repeat(auto-fit, minmax(200px, 1fr))' }}>
          <Field label={t('Prize amount')}><input className="input" dir="ltr" value={f.prizeAmount || ''} onChange={(e) => set({ prizeAmount: e.target.value })} maxLength={30} /></Field>
          <Field label={`${t('Prize unit')} · ${t('Arabic')}`}><input className="input" dir="rtl" value={f.prizeUnit_ar || ''} onChange={(e) => set({ prizeUnit_ar: e.target.value })} maxLength={40} /></Field>
          <Field label={`${t('Prize unit')} · ${t('English')}`}><input className="input" dir="ltr" value={f.prizeUnit_en || ''} onChange={(e) => set({ prizeUnit_en: e.target.value })} maxLength={40} /></Field>
        </div>
        <div className="stack" style={{ '--gap': '8px' }}>
          <span className="label">{t('Prize split')}</span>
          <span className="hint">{t('Shown under the prize pool on the home page, in this order.')}</span>
          {prizes.map((p, i) => (
            <div key={i} className="prize-edit">
              <input className="input" dir="rtl" value={p.label_ar || ''} maxLength={40} onChange={(e) => setPrize(i, { label_ar: e.target.value })} aria-label={`${t('Place')} · ${t('Arabic')}`} placeholder={`${t('Place')} · ${t('Arabic')}`} />
              <input className="input" dir="ltr" value={p.label_en || ''} maxLength={40} onChange={(e) => setPrize(i, { label_en: e.target.value })} aria-label={`${t('Place')} · ${t('English')}`} placeholder={`${t('Place')} · ${t('English')}`} />
              <input className="input num" dir="ltr" value={p.amount || ''} maxLength={20} onChange={(e) => setPrize(i, { amount: e.target.value })} aria-label={t('Prize amount')} placeholder="40,000" />
              <button type="button" className="btn btn-quiet btn-xs btn-icon" onClick={() => set({ prizes: prizes.filter((_, k) => k !== i) })} aria-label={t('Remove prize')}><Trash /></button>
            </div>
          ))}
          <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ prizes: [...prizes, { label_ar: '', label_en: '', amount: '' }] })} disabled={prizes.length >= 12}><Plus />{t('Add a prize')}</button></div>
        </div>
      </Section>

      <Section title={t('Dates & time zone')} hint={t('Match times are entered and shown in this time zone. Visitors in another zone also see their local time.')}>
        <div className="opt-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <Field label={t('Starts')}><input className="input" type="datetime-local" value={toLocalInput(f.startDate)} onChange={(e) => set({ startDate: fromLocalInput(e.target.value) })} dir="ltr" /></Field>
          <Field label={t('Ends')}><input className="input" type="datetime-local" value={toLocalInput(f.endDate)} onChange={(e) => set({ endDate: fromLocalInput(e.target.value) })} dir="ltr" /></Field>
          <Field label={t('Time zone')}>
            <select className="select" value={f.timezone} onChange={(e) => set({ timezone: e.target.value })}>
              {[...new Set([f.timezone, ...TIMEZONES])].map((z) => <option key={z} value={z}>{tzName(z, lang)} ({z})</option>)}
            </select>
          </Field>
        </div>
      </Section>

      <Section title={t('Registration & teams')}>
        <Switch checked={f.registrationOpen} onChange={(registrationOpen) => set({ registrationOpen })} label={t('Teams can register on the site')} />
        <div className="opt-grid">
          <Field label={t('Team limit')} hint={t('Extra registrations go to the waiting list')}>{num('maxTeams', 2, 256)}</Field>
          <Field label={t('Minimum starters')}>{num('minPlayers', 1, 20)}</Field>
          <Field label={t('Maximum roster size')}>{num('maxPlayers', 1, 20)}</Field>
        </div>
      </Section>

      <Section title={t('Matches')} hint={t('Used in the rules text and to estimate how long the tournament takes.')}>
        <div className="opt-grid">
          <Field label={t('Rounds to win a map')}>{num('roundsToWin', 1, 30)}</Field>
          <Field label={t('Minutes per map')}>{num('minutesPerMap', 5, 120)}</Field>
          <Field label={t('Matches played at the same time')}>{num('parallelMatches', 1, 32)}</Field>
        </div>
      </Section>

      <Section title={t('Map pool')} hint={t('Maps used in the veto and in score reports. Add a screenshot for each map (16:9).')}>
        {maps.map((m, i) => (
          <div key={m.id || i} className="map-edit">
            <WideImage value={m.image} onChange={(image) => setMap(i, { image })} width={960} height={540} w={120} label={t('Map image')} />
            <input className="input" value={m.name} onChange={(e) => setMap(i, { name: e.target.value })} maxLength={32} aria-label={t('Map name')} />
            <span className="row" style={{ '--gap': '2px' }}>
              <button className="btn btn-quiet btn-xs btn-icon" onClick={() => moveMap(i, -1)} disabled={i === 0} aria-label={t('Move up')}><ArrowUp /></button>
              <button className="btn btn-quiet btn-xs btn-icon" onClick={() => moveMap(i, 1)} disabled={i === maps.length - 1} aria-label={t('Move down')}><ArrowDown /></button>
              <button className="btn btn-quiet btn-xs btn-icon" onClick={() => set({ maps: maps.filter((_, k) => k !== i) })} aria-label={t('Remove map')}><Trash /></button>
            </span>
          </div>
        ))}
        <div><button className="btn btn-ghost btn-sm" onClick={() => set({ maps: [...maps, { id: '', name: '', image: null }] })} disabled={maps.length >= 20}><Plus />{t('Add map')}</button></div>
      </Section>

      <Section title={t('Links')}>
        <div className="opt-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          <Field label="Discord"><input className="input" dir="ltr" placeholder="https://discord.gg/…" value={f.discordUrl || ''} onChange={(e) => set({ discordUrl: e.target.value })} /></Field>
          <Field label={t('Main stream')}><input className="input" dir="ltr" placeholder="https://twitch.tv/…" value={f.streamUrl || ''} onChange={(e) => set({ streamUrl: e.target.value })} /></Field>
          <Field label="TikTok"><input className="input" dir="ltr" placeholder="https://www.tiktok.com/@…" value={f.tiktokUrl || ''} onChange={(e) => set({ tiktokUrl: e.target.value })} /></Field>
          <Field label="YouTube"><input className="input" dir="ltr" placeholder="https://www.youtube.com/@…" value={f.youtubeUrl || ''} onChange={(e) => set({ youtubeUrl: e.target.value })} /></Field>
          <Field label="Instagram"><input className="input" dir="ltr" placeholder="https://www.instagram.com/…" value={f.instagramUrl || ''} onChange={(e) => set({ instagramUrl: e.target.value })} /></Field>
          <Field label="Facebook"><input className="input" dir="ltr" placeholder="https://www.facebook.com/…" value={f.facebookUrl || ''} onChange={(e) => set({ facebookUrl: e.target.value })} /></Field>
        </div>
      </Section>

      <div className="row" style={{ position: 'sticky', bottom: 16, justifyContent: 'flex-end' }}>
        {dirty && <span className="chip chip-warn">{t('Unsaved changes')}</span>}
        <button className="btn btn-ghost" onClick={() => setF(Object.fromEntries(EDIT_KEYS.map((k) => [k, server[k]])))} disabled={!dirty || busy}>{t('Discard')}</button>
        <button className="btn btn-gold" onClick={save} disabled={!dirty || busy}><Save />{t('Save settings')}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- audit log
export function AuditPage() {
  const { t, lang } = useLang();
  const [entries, reload] = useLoad('/admin/audit', 'entries');
  const [q, setQ] = useState('');
  const list = (entries || []).filter((e) => !q.trim() || `${e.user} ${e.action} ${e.detail}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="stack" style={{ '--gap': '14px' }}>
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <p className="dim">{t('Every change made by staff, newest first (last 500).')}</p>
        <div className="row">
          <div className="search" style={{ width: 240 }}><Search /><input className="input input-sm" placeholder={t('Filter')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={reload} title={t('Refresh')} aria-label={t('Refresh')}><RotateCcw /></button>
        </div>
      </div>
      {!entries ? <div className="spinner" /> : !list.length ? <div className="panel"><Empty icon={<Logs />} title={t('Nothing logged yet')} /></div> : (
        <div className="panel">
          {list.map((e) => (
            <div key={e.id} className="audit-row">
              <span className="muted num nowrap">{fmtStamp(e.at, lang)}</span>
              <span className="ellipsis">{e.user || <span className="muted">{t('Public')}</span>}</span>
              <span className="a" dir="ltr" style={{ textAlign: 'start' }}>{e.action}</span>
              <span className="dim" style={{ overflowWrap: 'anywhere' }}>{e.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- backup & reset
export function DataPage() {
  const { t } = useLang();
  const [busy, run] = useAsync();
  const confirm = useConfirm();
  const toast = useToast();
  const file = useRef(null);
  const doImport = async (f) => {
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch { toast(t('That file is not a valid backup'), 'error'); return; }
    const n = Array.isArray(data.teams) ? data.teams.length : 0;
    if (!(await confirm({ title: t('Restore this backup?'), body: t('All current teams, stages, results and settings are replaced by the backup ({n} teams). Staff accounts are kept.', { n }), danger: true, typeToConfirm: 'RESTORE', confirmLabel: t('Restore backup') }))) return;
    run(() => api('/admin/import', { method: 'POST', body: data }), t('Backup restored')).catch(() => {});
  };
  const reset = async (scope) => {
    const everything = scope === 'everything';
    const ok = await confirm({
      title: everything ? t('Delete everything?') : t('Reset all results?'),
      body: everything
        ? t('Deletes every team, the format, all results and the site settings. Staff accounts are kept. Download a backup first.')
        : t('Clears every score and moves all stages back to setup. Teams and the format stay.'),
      danger: true,
      typeToConfirm: everything ? 'DELETE' : 'RESET',
      confirmLabel: everything ? t('Delete everything') : t('Reset results'),
    });
    if (ok) run(() => api('/admin/reset', { method: 'POST', body: { scope } }), t('Done')).catch(() => {});
  };
  return (
    <div className="stack" style={{ '--gap': '18px', maxWidth: 820 }}>
      <Section title={t('Backup')} hint={t('A backup file holds the teams, the format, all results and the settings. Uploaded images stay in the server’s data/uploads folder, so copy that folder too for a complete backup.')}>
        <div className="row-wrap">
          <a className="btn btn-gold btn-sm" href="/api/admin/export" download><Download />{t('Download backup')}</a>
          <button className="btn btn-ghost btn-sm" onClick={() => file.current?.click()} disabled={busy}><FileUp />{t('Restore from file')}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { doImport(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </Section>
      <Section title={t('Danger zone')}>
        <div className="spread panel" style={{ padding: 14, flexWrap: 'wrap' }}>
          <div><b>{t('Reset all results')}</b><div className="hint">{t('Use after a test run. Teams and format stay.')}</div></div>
          <button className="btn btn-danger btn-sm" onClick={() => reset('results')} disabled={busy}><RotateCcw />{t('Reset results')}</button>
        </div>
        <div className="spread panel" style={{ padding: 14, flexWrap: 'wrap', borderColor: 'rgba(224,36,45,.4)' }}>
          <div><b>{t('Delete everything')}</b><div className="hint">{t('Start over with an empty site. Staff accounts are kept.')}</div></div>
          <button className="btn btn-red btn-sm" onClick={() => reset('everything')} disabled={busy}><Alert />{t('Delete everything')}</button>
        </div>
      </Section>
    </div>
  );
}
