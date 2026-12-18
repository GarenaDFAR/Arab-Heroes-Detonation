// Admin panel: refresh teams and players from the Tournament Teams tab of the tournament spreadsheet.
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { api } from '../lib/api.js';
import { useConfirm, useToast } from '../components/ui.jsx';
import { fmtStamp } from '../lib/time.js';
import { RefreshCw, FileSpreadsheet, Alert, CircleCheck, ExternalLink, Copy } from '../icons.js';

function Stat({ k, v, tone }) {
  return (
    <div className="sync-stat">
      <span className="k">{k}</span>
      <span className="v num" style={{ color: tone }}>{v}</span>
    </div>
  );
}

export default function SheetSyncPanel({ onSynced }) {
  const { t, lang } = useLang();
  const toast = useToast();
  const confirm = useConfirm();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/admin/sheet-sync').then(setInfo).catch((e) => setInfo({ loadError: e.message }));
  }, []);

  const refresh = async (confirmRemovals = false) => {
    setBusy(true);
    try {
      const r = await api('/admin/sheet-sync', { method: 'POST', body: { confirmRemovals } });
      setInfo((x) => ({ ...x, last: r.last }));
      toast(t('Synchronization successful'), 'ok');
      onSynced?.();
    } catch (e) {
      if (e.data?.needsConfirm) {
        setBusy(false);
        const ok = await confirm({
          title: t('Remove {n} teams?', { n: e.data.summary.teamsRemoved }),
          body: t('{msg} Continue only if these teams really left the tournament. Otherwise check the spreadsheet first.', { msg: e.message }),
          danger: true,
          confirmLabel: t('Remove and refresh'),
        });
        if (ok) return refresh(true);
        return;
      }
      if (e.data?.last) setInfo((x) => ({ ...x, last: e.data.last }));
      toast(t('Synchronization failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!info) return <div className="panel panel-pad"><div className="spinner" /></div>;
  if (info.loadError) return <div className="errbox">{info.loadError}</div>;
  const { config = {}, last } = info;
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${config.sheetId}/edit`;
  const copy = (txt) => navigator.clipboard?.writeText(txt).then(() => toast(t('Copied')));

  return (
    <section className="panel sync-panel topline">
      <div className="sync-head">
        <div className="row" style={{ '--gap': '12px', minWidth: 0 }}>
          <span className="sync-ico"><FileSpreadsheet /></span>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{t('Admin · Source of truth')}</div>
            <h2 className="sync-title">{t('Tournament spreadsheet')}</h2>
            <small className="dim">
              {t('Teams and players come from the “{tab}” tab. Change registrations in the spreadsheet, then refresh here.', { tab: config.tab || 'Tournament Teams' })}
              {config.sheetId && <>{' '}<a href={sheetUrl} target="_blank" rel="noreferrer" className="link-inline">{t('Open spreadsheet')}<ExternalLink size={12} /></a></>}
            </small>
          </div>
        </div>
        <button className="btn btn-gold sync-btn" onClick={() => refresh(false)} disabled={busy || !config.configured} aria-busy={busy}>
          {busy ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <RefreshCw />}
          {busy ? t('Refreshing…') : t('Refresh Data from tournament spreadsheet')}
        </button>
      </div>

      {!config.configured && (
        <div className="warnbox">
          <Alert />
          <span>
            {config.error || t('Google Sheets is not connected yet. Add the service account key to the server (GOOGLE_SERVICE_ACCOUNT_JSON) and restart it. The README explains each step.')}
          </span>
        </div>
      )}
      {config.configured && config.serviceAccount && (
        <p className="hint">
          {t('The server reads the spreadsheet as')}{' '}
          <button type="button" className="mono-chip" onClick={() => copy(config.serviceAccount)} title={t('Copy')} dir="ltr">{config.serviceAccount}<Copy size={12} /></button>
          {' '}{t('— this address must have Viewer access to the spreadsheet.')}
        </p>
      )}

      {busy && <div className="sync-progress" role="status"><span />{t('Connecting to Google Sheets and importing teams…')}</div>}

      {last && !busy && (last.ok ? (
        <div className="stack" style={{ '--gap': '10px' }}>
          <div className="sync-result ok"><CircleCheck size={18} /><b>{t('Synchronization successful')}</b><span className="dim">· {fmtStamp(last.at, lang)}{last.by ? ` · ${last.by}` : ''}</span></div>
          <div className="sync-stats">
            <Stat k={t('Updated teams')} v={last.teamsUpdated} />
            <Stat k={t('New teams')} v={last.teamsAdded} />
            <Stat k={t('New players added')} v={last.playersAdded} tone={last.playersAdded ? 'var(--ok)' : undefined} />
            <Stat k={t('Players updated')} v={last.playersUpdated} />
            <Stat k={t('Removed or inactive')} v={(last.playersRemoved || 0) + (last.teamsRemoved || 0)} tone={(last.playersRemoved || last.teamsRemoved) ? 'var(--warn)' : undefined} />
            <Stat k={t('Last synchronization')} v={fmtStamp(last.at, lang)} />
          </div>
          <small className="hint">
            {t('{p} players removed from rosters, {t} teams removed from the site, {m} players moved to another team.', { p: last.playersRemoved || 0, t: last.teamsRemoved || 0, m: last.playersMoved || 0 })}
          </small>
          {last.warnings?.length > 0 && (
            <details className="sync-warn">
              <summary><Alert size={16} />{t('{n} things to check in the spreadsheet', { n: last.warnings.length })}</summary>
              <ul>{last.warnings.map((w, i) => <li key={i} dir="auto">{w}</li>)}</ul>
            </details>
          )}
        </div>
      ) : (
        <div className="errbox" role="alert">
          <b>{t('Synchronization failed')}</b> · {fmtStamp(last.at, lang)}
          <div style={{ marginTop: 6 }}>{t(last.error)}</div>
          <div className="dim" style={{ marginTop: 6, fontSize: 12.5 }}>{t('Nothing on the site was changed.')}</div>
        </div>
      ))}
    </section>
  );
}
