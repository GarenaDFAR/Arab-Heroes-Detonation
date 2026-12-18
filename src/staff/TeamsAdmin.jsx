import { useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { useData, useAuth, teamStats } from '../lib/data.jsx';
import { Link } from '../lib/router.jsx';
import { api, uploadImage } from '../lib/api.js';
import { COUNTRIES, countryName } from '../../shared/countries.js';
import { TeamLogo, Flag } from '../components/brand.jsx';
import { Modal, Field, Seg, ImageInput, Empty, useAsync, useConfirm, useToast } from '../components/ui.jsx';
import { RosterEditor } from '../pages/Register.jsx';
import { useStaffTeams } from './StaffApp.jsx';
import SheetSyncPanel from './SheetSync.jsx';
import { fmtStamp } from '../lib/time.js';
import {
  Plus, Pencil, Check, X, Ban, Trash, Search, Upload, ImagePlus, Users, ExternalLink, RotateCcw, CircleCheck, Alert,
} from '../icons.js';

const STATUS_CHIP = { approved: 'chip-ok', pending: 'chip-warn', rejected: 'chip-outline', disqualified: 'chip-red' };
const STATUS_LABEL = { approved: 'Approved', pending: 'Pending', rejected: 'Rejected', disqualified: 'Disqualified' };

// ---------------------------------------------------------------- editor
const blankTeam = () => ({ name: '', tag: '', country: '', logo: null, roster: [], contact: { discord: '', email: '', phone: '' }, notes: '', status: 'approved' });

function TeamEditor({ team, onClose }) {
  const { t, lang } = useLang();
  const { settings } = useData();
  const [busy, run] = useAsync();
  const isNew = !team.id;
  const [f, setF] = useState(() => ({ ...blankTeam(), ...team, contact: { discord: '', email: '', phone: '', ...(team.contact || {}) } }));
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const save = (e) => {
    e?.preventDefault();
    const body = { ...f, roster: f.roster.filter((p) => p.ign?.trim()) };
    run(() => (isNew ? api('/teams', { method: 'POST', body }) : api(`/teams/${team.id}`, { method: 'PUT', body })), isNew ? t('Team added') : t('Team saved'))
      .then(onClose).catch(() => {});
  };
  return (
    <Modal
      drawer
      title={isNew ? t('Add team') : f.name || t('Edit team')}
      onClose={onClose}
      footer={(
        <>
          {!isNew && team.status !== 'pending' && <Link to={`/teams/${team.id}`} target="_blank" className="btn btn-quiet btn-sm" style={{ marginInlineEnd: 'auto' }}><ExternalLink />{t('Public page')}</Link>}
          <button className="btn btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn btn-gold" onClick={save} disabled={busy}>{t('Save team')}</button>
        </>
      )}
    >
      <form className="stack" style={{ '--gap': '18px' }} onSubmit={save}>
        <div className="row" style={{ alignItems: 'flex-start', '--gap': '16px' }}>
          <div className="stack" style={{ '--gap': '6px', alignItems: 'center' }}>
            <ImageInput value={f.logo} onChange={(logo) => set({ logo })} size={96} label={t('Team logo')} />
            <small className="hint">{t('Logo')}</small>
          </div>
          <div className="grow stack" style={{ '--gap': '12px' }}>
            <Field label={t('Team name')}><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={32} autoFocus={isNew} /></Field>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Field label={t('Tag')} className="grow"><input className="input" value={f.tag} onChange={(e) => set({ tag: e.target.value.toUpperCase() })} maxLength={5} dir="ltr" /></Field>
              <Field label={t('Country')} className="grow">
                <select className="select" value={f.country || ''} onChange={(e) => set({ country: e.target.value })}>
                  <option value="">—</option>
                  {COUNTRIES.map(([code]) => <option key={code} value={code}>{countryName(code, lang)}</option>)}
                </select>
              </Field>
            </div>
          </div>
        </div>
        {isNew && (
          <Field label={t('Status')}>
            <Seg small value={f.status} onChange={(status) => set({ status })} options={[{ value: 'approved', label: t('Approved') }, { value: 'pending', label: t('Pending') }]} />
          </Field>
        )}
        <div>
          <div className="label" style={{ marginBottom: 10 }}>{t('Roster')}</div>
          {f.roster.length ? (
            <>
              <p className="hint" style={{ marginBottom: 6 }}>{t('Game ID and Discord username are visible to staff only.')}</p>
              <RosterEditor roster={f.roster} setRoster={(roster) => set({ roster })} max={settings.maxPlayers} min={settings.minPlayers} showDiscord />
            </>
          ) : (
            <div className="spread panel" style={{ padding: 12 }}>
              <span className="hint">{t('No players yet. You can add them later.')}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ roster: [{ key: Math.random(), ign: '', uid: '', discord: '', cls: null, photo: null, captain: true, sub: false }] })}><Plus />{t('Add player')}</button>
            </div>
          )}
        </div>
        <div className="stack" style={{ '--gap': '10px' }}>
          <div className="label">{t('Captain contact (staff only)')}</div>
          <div className="opt-grid">
            <Field label="Discord"><input className="input input-sm" value={f.contact.discord} onChange={(e) => set({ contact: { ...f.contact, discord: e.target.value } })} dir="ltr" /></Field>
            <Field label={t('Email')}><input className="input input-sm" type="email" value={f.contact.email} onChange={(e) => set({ contact: { ...f.contact, email: e.target.value } })} dir="ltr" /></Field>
            <Field label={t('Phone')}><input className="input input-sm" value={f.contact.phone} onChange={(e) => set({ contact: { ...f.contact, phone: e.target.value } })} dir="ltr" /></Field>
          </div>
        </div>
        <Field label={t('Staff notes')} hint={t('Only staff can see this.')}>
          <textarea className="textarea" style={{ minHeight: 80 }} value={f.notes || ''} onChange={(e) => set({ notes: e.target.value })} maxLength={500} />
        </Field>
        {!isNew && team.ref && <p className="hint">{t('Registered {d} · reference {r}', { d: fmtStamp(team.createdAt, lang), r: team.ref })}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- bulk logo import
function nameFromFile(fname) {
  return fname.replace(/\.[^.]+$/, '').replace(/^\d{1,3}[\s._)-]+/, '').replace(/[_]+|-{1,}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32);
}
function tagFromName(name) {
  const words = name.split(/\s+/).filter(Boolean);
  const tag = words.length > 1 ? words.map((w) => w[0]).join('') : name.replace(/\s+/g, '').slice(0, 4);
  return tag.toUpperCase().slice(0, 5);
}

function BulkImport({ teams, onClose }) {
  const { t } = useLang();
  const { settings, state } = useData();
  const toast = useToast();
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const [items, setItems] = useState([]);
  const [running, setRunning] = useState(false);
  useEffect(() => () => items.forEach((x) => URL.revokeObjectURL(x.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const live = (teams || []).filter((x) => x.status !== 'rejected');
  const findTeam = (name) => live.find((x) => x.name.toLowerCase() === name.toLowerCase());

  const add = (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    setItems((cur) => [...cur, ...imgs.map((file) => {
      const name = nameFromFile(file.name);
      const match = findTeam(name);
      return { key: Math.random(), file, url: URL.createObjectURL(file), name, tag: tagFromName(name), target: match ? match.id : 'new', state: 'idle', error: null };
    })]);
  };
  const upd = (key, patch) => setItems((cur) => cur.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const remove = (key) => setItems((cur) => cur.filter((x) => x.key !== key));

  const todo = items.filter((x) => x.state !== 'done');
  const newCount = todo.filter((x) => x.target === 'new').length;
  const over_cap = state.counts.approved + newCount > settings.maxTeams;

  const go = async () => {
    setRunning(true);
    let ok = 0;
    for (const it of todo) {
      upd(it.key, { state: 'busy', error: null });
      try {
        const logo = await uploadImage(it.file, { size: 512, fit: 'contain' });
        if (it.target === 'new') {
          await api('/teams', { method: 'POST', body: { name: it.name, tag: it.tag, logo, roster: [], status: 'approved' } });
        } else {
          const cur = (await api('/staff/teams')).teams.find((x) => x.id === it.target);
          if (!cur) throw new Error(t('Team not found'));
          await api(`/teams/${cur.id}`, { method: 'PUT', body: { ...cur, logo } });
        }
        upd(it.key, { state: 'done' });
        ok++;
      } catch (e) {
        upd(it.key, { state: 'error', error: e.message });
      }
    }
    setRunning(false);
    if (ok) toast(t('{n} logos imported', { n: ok }));
  };

  return (
    <Modal
      size="lg"
      title={t('Import team logos')}
      onClose={running ? undefined : onClose}
      footer={(
        <>
          {items.length > 0 && <span className="hint" style={{ marginInlineEnd: 'auto' }}>{t('{n} new teams, {m} logo updates', { n: newCount, m: todo.length - newCount })}</span>}
          <button className="btn btn-ghost" onClick={onClose} disabled={running}>{todo.length ? t('Cancel') : t('Close')}</button>
          <button className="btn btn-gold" onClick={go} disabled={running || !todo.length || todo.some((x) => x.target === 'new' && (x.name.trim().length < 2 || !x.tag.trim()))}>
            {running ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <Upload />}{t('Import {n}', { n: todo.length })}
          </button>
        </>
      )}
    >
      <div className="stack" style={{ '--gap': '14px' }}>
        <p className="hint">{t('Drop all the logo files at once. Each file name becomes the team name (for example “Desert Wolves.png”). If a team with that name already exists, its logo is replaced instead. Check the names and tags before importing.')}</p>
        <div
          className={`bulk-drop ${over ? 'over' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        >
          <ImagePlus />
          <b>{t('Drop logo images here or click to choose')}</b>
          <small className="muted">{t('PNG, JPG or WEBP. Transparent PNGs look best.')}</small>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </div>
        {over_cap && <div className="warnbox"><Alert /><span>{t('This adds more teams than the limit of {n}. You can raise the limit in Site settings.', { n: settings.maxTeams })}</span></div>}
        {items.length > 0 && (
          <div className="bulk-list">
            {items.map((it) => (
              <div key={it.key} className="bulk-item" style={{ gridTemplateColumns: '48px minmax(0,1fr) auto', opacity: it.state === 'done' ? 0.6 : 1 }}>
                <img src={it.url} alt="" style={{ width: 48, height: 48, objectFit: 'contain', background: '#0d0b09' }} />
                <div className="stack" style={{ '--gap': '4px', minWidth: 0 }}>
                  <select className="select input-sm" style={{ height: 30, fontSize: 12 }} value={it.target} onChange={(e) => upd(it.key, { target: e.target.value === 'new' ? 'new' : Number(e.target.value) })} disabled={it.state === 'done' || running} aria-label={t('Use for')}>
                    <option value="new">{t('New team')}</option>
                    {live.map((x) => <option key={x.id} value={x.id}>{t('Logo for {n}', { n: x.name })}</option>)}
                  </select>
                  {it.target === 'new' && (
                    <div className="row" style={{ '--gap': '4px' }}>
                      <input className="input grow" value={it.name} onChange={(e) => upd(it.key, { name: e.target.value })} maxLength={32} aria-label={t('Team name')} disabled={it.state === 'done' || running} />
                      <input className="input" style={{ width: 62 }} value={it.tag} onChange={(e) => upd(it.key, { tag: e.target.value.toUpperCase() })} maxLength={5} aria-label={t('Tag')} dir="ltr" disabled={it.state === 'done' || running} />
                    </div>
                  )}
                  {it.error && <small className="field-error">{it.error}</small>}
                </div>
                <div>
                  {it.state === 'busy' ? <span className="spinner" style={{ width: 16, height: 16 }} />
                    : it.state === 'done' ? <CircleCheck color="var(--ok)" size={18} />
                      : <button className="btn btn-quiet btn-xs btn-icon" onClick={() => remove(it.key)} disabled={running} aria-label={t('Remove')}><X /></button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- page
export default function TeamsAdmin() {
  const { t } = useLang();
  const { settings, stages, state } = useData();
  const [teams, reload] = useStaffTeams();
  const [busy, run] = useAsync();
  const confirm = useConfirm();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [bulk, setBulk] = useState(false);
  const { user } = useAuth();
  const drawing = stages.some((s) => s.draw?.status === 'running');

  const counts = useMemo(() => {
    const c = { all: 0, approved: 0, pending: 0, rejected: 0, disqualified: 0 };
    (teams || []).forEach((x) => { c.all++; c[x.status]++; });
    return c;
  }, [teams]);
  const list = (teams || [])
    .filter((x) => filter === 'all' || x.status === filter)
    .filter((x) => {
      if (!q.trim()) return true;
      const s = q.trim().toLowerCase();
      return x.name.toLowerCase().includes(s) || x.tag.toLowerCase().includes(s) || x.roster.some((p) => p.ign.toLowerCase().includes(s) || (p.uid || '').includes(s) || (p.discord || '').toLowerCase().includes(s)) || (x.ref || '').toLowerCase() === s;
    })
    .sort((a, b) => ['pending', 'approved', 'disqualified', 'rejected'].indexOf(a.status) - ['pending', 'approved', 'disqualified', 'rejected'].indexOf(b.status) || a.name.localeCompare(b.name));

  const setStatus = async (team, status) => {
    if (status === 'disqualified' && !(await confirm({ title: t('Disqualify {n}?', { n: team.name }), body: t('The team stays in the bracket, marked as disqualified. Report its remaining matches as forfeits.'), danger: true, confirmLabel: t('Disqualify') }))) return;
    if (status === 'rejected' && !(await confirm({ title: t('Reject {n}?', { n: team.name }), body: t('The team is hidden from the site. You can approve it again later.'), confirmLabel: t('Reject') }))) return;
    run(() => api(`/teams/${team.id}/status`, { method: 'POST', body: { status } }), t('Team updated')).then(reload).catch(() => {});
  };
  const del = async (team) => {
    if (!(await confirm({ title: t('Delete {n}?', { n: team.name }), body: t('The team, its roster and contact details are deleted for good.'), danger: true, confirmLabel: t('Delete team') }))) return;
    run(() => api(`/teams/${team.id}`, { method: 'DELETE' }), t('Team deleted')).then(reload).catch(() => {});
  };
  const setLogo = (team, logo) => run(() => api(`/teams/${team.id}`, { method: 'PUT', body: { ...team, logo } }), t('Logo saved')).then(reload).catch(() => {});

  const full = counts.approved >= settings.maxTeams;
  const noLogo = (teams || []).filter((x) => x.status === 'approved' && !x.logo).length;

  return (
    <div className="stack" style={{ '--gap': '16px' }}>
      {user?.role === 'admin' && <SheetSyncPanel onSynced={reload} />}
      <div className="kpis">
        <div className="kpi"><span className="k">{t('Approved')}</span><span className="v num" style={{ color: full ? 'var(--ok)' : undefined }}>{counts.approved}/{settings.maxTeams}</span></div>
        <div className="kpi"><span className="k">{t('Waiting for review')}</span><span className="v num" style={{ color: counts.pending ? 'var(--warn)' : undefined }}>{counts.pending}</span></div>
        <div className="kpi"><span className="k">{t('Missing logo')}</span><span className="v num">{noLogo}</span></div>
        <div className="kpi"><span className="k">{t('Registration')}</span><span className="v" style={{ fontSize: 20 }}>{settings.registrationOpen ? t('Open') : t('Closed')}</span></div>
      </div>
      {drawing && <div className="warnbox"><Alert /><span>{t('The live draw is running. Adding, removing or changing the status of teams is locked until it finishes.')}</span></div>}
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <div className="row-wrap">
          <Seg small value={filter} onChange={setFilter} options={['all', 'approved', 'pending', 'disqualified', 'rejected'].map((k) => ({ value: k, label: `${k === 'all' ? t('All') : t(STATUS_LABEL[k])} · ${counts[k]}` }))} />
          <div className="search" style={{ width: 220 }}><Search /><input className="input input-sm" placeholder={t('Search teams, players, Game ID or Discord')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <div className="row-wrap">
          <button className="btn btn-ghost btn-sm" onClick={() => setBulk(true)} disabled={drawing}><Upload />{t('Import logos')}</button>
          <button className="btn btn-gold btn-sm" onClick={() => setEdit(blankTeam())} disabled={drawing}><Plus />{t('Add team')}</button>
        </div>
      </div>
      <p className="hint">{t('Tip: click a logo to replace it. To add many teams at once, use Import logos and drop all the logo files together.')}</p>

      {teams == null ? <div className="spinner" /> : !list.length ? (
        <div className="panel"><Empty icon={<Users />} title={q ? t('No team matches your search') : t('No teams here yet')}>{!q && t('Add teams one by one, import their logos in bulk, or open registration in Site settings.')}</Empty></div>
      ) : (
        <div>
          {list.map((x) => {
            const s = x.status === 'approved' || x.status === 'disqualified' ? teamStats(stages, x.id) : null;
            const starters = x.roster.filter((p) => !p.sub).length;
            return (
              <div key={x.id} className="tadmin-row">
                <ImageInput value={x.logo} onChange={(logo) => setLogo(x, logo)} size={44} label={t('Change logo of {n}', { n: x.name })} />
                <div className="nm" style={{ minWidth: 0 }}>
                  <b className="ellipsis">{x.name} <span className="muted" style={{ fontWeight: 500 }}>[{x.tag}]</span></b>
                  <small className="row" style={{ '--gap': '6px' }}>
                    {x.country && <Flag code={x.country} />}
                    <span>{t('{n} players', { n: x.roster.length })}{starters < settings.minPlayers ? ` · ${t('needs {n} starters', { n: settings.minPlayers })}` : ''}</span>
                    {x.ref && <span className="muted">· {x.ref}</span>}
                  </small>
                </div>
                <div className="num dim" style={{ fontSize: 13 }} title={t('Matches won – lost')}>{s && s.mp ? `${s.mw}–${s.ml}` : '—'}</div>
                <div><span className={`chip ${STATUS_CHIP[x.status]}`}>{t(STATUS_LABEL[x.status])}</span></div>
                <div className="row" style={{ '--gap': '4px', justifyContent: 'flex-end' }}>
                  {x.status === 'pending' && (
                    <>
                      <button className="btn btn-gold btn-xs" onClick={() => setStatus(x, 'approved')} disabled={busy || drawing}><Check />{t('Approve')}</button>
                      <button className="btn btn-ghost btn-xs" onClick={() => setStatus(x, 'rejected')} disabled={busy || drawing}><X />{t('Reject')}</button>
                    </>
                  )}
                  {(x.status === 'rejected' || x.status === 'disqualified') && <button className="btn btn-ghost btn-xs" onClick={() => setStatus(x, 'approved')} disabled={busy || drawing}><RotateCcw />{t('Restore')}</button>}
                  <button className="btn btn-ghost btn-xs btn-icon" onClick={() => setEdit(x)} title={t('Edit')} aria-label={t('Edit')}><Pencil /></button>
                  {x.status === 'approved' && state.stages.some((st) => st.status !== 'setup' && st.seeding.includes(x.id))
                    ? <button className="btn btn-quiet btn-xs btn-icon" onClick={() => setStatus(x, 'disqualified')} disabled={busy} title={t('Disqualify')} aria-label={t('Disqualify')}><Ban /></button>
                    : <button className="btn btn-quiet btn-xs btn-icon" onClick={() => del(x)} disabled={busy || (drawing && x.status === 'approved')} title={t('Delete')} aria-label={t('Delete')}><Trash /></button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {edit && <TeamEditor key={edit.id || 'new'} team={edit} onClose={() => { setEdit(null); reload(); }} />}
      {bulk && <BulkImport teams={teams} onClose={() => { setBulk(false); reload(); }} />}
    </div>
  );
}
