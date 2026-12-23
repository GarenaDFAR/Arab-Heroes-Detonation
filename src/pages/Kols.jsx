// KOLs: content creators' videos about the tournament, from the "Tournament content" tab of the spreadsheet
// (static-site/kols.json, written by the Refresh job). Clicking a video plays it here in TikTok's or YouTube's player.
import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { Empty } from '../components/ui.jsx';
import { Play, Eye, Heart, MessageCircle, ExternalLink, Video, X, Hash } from '../icons.js';

const HASHTAG = 'dfarabheroesdetonation';
const nf = (lang) => new Intl.NumberFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en', { notation: 'compact', maximumFractionDigits: 1 });

function cover(v) {
  if (v.thumb) return v.thumb;
  if (v.platform === 'youtube') return `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
  return null;
}
function player(v) {
  if (v.platform === 'tiktok') return `https://www.tiktok.com/player/v1/${v.id}?autoplay=1&rel=0`;
  if (v.platform === 'youtube') return `https://www.youtube.com/embed/${v.id}?autoplay=1&rel=0`;
  return null;
}

// Covers not saved by the Refresh job are asked from TikTok's public oEmbed service by the visitor's browser. If that or
// the image fails (TikTok can refuse both on other websites), the card shows TikTok's own embedded player, paused and
// without controls, as the cover: TikTok's official way to show its videos elsewhere.
const coverCache = new Map();
function useCover(v) {
  const [src, setSrc] = useState(() => cover(v) || coverCache.get(v.id) || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (src || failed || v.platform !== 'tiktok') return undefined;
    let live = true;
    fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(v.url)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!live) return;
        if (j?.thumbnail_url) { coverCache.set(v.id, j.thumbnail_url); setSrc(j.thumbnail_url); } else setFailed(true);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [v, src, failed]);
  return { src, failed, onError: () => { coverCache.delete(v.id); setSrc(null); setFailed(true); } };
}
const STILL = 'controls=0&autoplay=0&play_button=0&progress_bar=0&volume_control=0&fullscreen_button=0&timestamp=0&music_info=0&description=0&rel=0&closed_caption=0&native_context_menu=0&loop=0';

function VideoCard({ v, onPlay, lang, t }) {
  const n = nf(lang);
  const { src: img, failed, onError } = useCover(v);
  return (
    <button type="button" className={`kol-video ${v.platform}`} onClick={() => (player(v) ? onPlay(v) : window.open(v.url, '_blank', 'noopener'))} title={v.caption}>
      <span className="kol-cover">
        {img ? <img src={img} alt="" loading="lazy" referrerPolicy="no-referrer" onError={onError} />
          : failed && v.platform === 'tiktok' ? <iframe className="kol-still" src={`https://www.tiktok.com/player/v1/${v.id}?${STILL}`} title="" loading="lazy" tabIndex={-1} aria-hidden="true" />
            : <span className="ph"><Video /></span>}
        <span className="kol-play"><Play /></span>
        <span className="kol-platform">{v.platform === 'youtube' ? 'YouTube' : 'TikTok'}</span>
        {v.views != null && <span className="kol-views num"><Eye size={13} />{n.format(v.views)}</span>}
      </span>
      <span className="kol-meta">
        <span className="kol-caption" dir="auto">{v.caption || t('Video')}</span>
        <span className="kol-stats num">
          {v.date && <span>{v.date}</span>}
          {v.likes != null && <span><Heart size={12} />{n.format(v.likes)}</span>}
          {v.comments != null && <span><MessageCircle size={12} />{n.format(v.comments)}</span>}
        </span>
      </span>
    </button>
  );
}

export default function KolsPage() {
  const { t, lang } = useLang();
  const [data, setData] = useState(undefined);
  const [playing, setPlaying] = useState(null);
  useEffect(() => {
    fetch(`kols.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null));
  }, []);
  useEffect(() => {
    if (!playing) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setPlaying(null); };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [playing]);
  const n = nf(lang);

  // Creators, most viewed first; each creator's videos newest first.
  const creators = useMemo(() => {
    const by = new Map();
    for (const v of data?.videos || []) {
      const k = (v.handle || v.creator || '').toLowerCase();
      if (!by.has(k)) by.set(k, { key: k, name: v.creator, handle: v.handle, platform: v.platform, videos: [], views: 0 });
      const c = by.get(k);
      c.videos.push(v);
      c.views += v.views || 0;
    }
    for (const c of by.values()) c.videos.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return [...by.values()].sort((a, b) => b.views - a.views);
  }, [data]);
  const total = creators.reduce((a, c) => a + c.views, 0);
  const count = (data?.videos || []).length;

  return (
    <div className="wrap page stack" style={{ '--gap': '22px' }}>
      <div className="kol-head">
        <div>
          <div className="eyebrow">{t('Content creators')}</div>
          <h1 className="page-title" style={{ marginTop: 8 }}>{t('KOLs')}</h1>
          <p className="dim" style={{ marginTop: 8, maxWidth: 620 }}>{t('Videos made by content creators about the Arab Heroes Detonation tournament.')}</p>
        </div>
        <a className="btn btn-gold" style={{ textTransform: 'none', letterSpacing: 0 }} href={`https://www.tiktok.com/tag/${HASHTAG}`} target="_blank" rel="noreferrer"><Hash />{HASHTAG}<ExternalLink size={14} /></a>
      </div>

      {data === undefined ? <div className="spinner" /> : !count ? (
        <div className="panel"><Empty icon={<Video />} title={t('No videos yet')}>{t('Videos appear here as content creators post about the tournament.')}</Empty></div>
      ) : (
        <>
          <div className="kol-totals">
            <div><span className="v num">{n.format(total)}</span><span className="k">{t('Total views')}</span></div>
            <div><span className="v num">{count}</span><span className="k">{t('Videos')}</span></div>
            <div><span className="v num">{creators.length}</span><span className="k">{t('Creators')}</span></div>
          </div>
          {creators.map((c) => (
            <section key={c.key} className="kol-creator panel">
              <div className="kol-creator-head">
                <span className="kol-avatar">{(c.name || '?').replace(/^@/, '').slice(0, 1).toUpperCase()}</span>
                <div style={{ minWidth: 0 }}>
                  <h2 className="ellipsis" dir="auto">{c.name}</h2>
                  {c.handle && <a className="dim kol-handle" href={`https://www.tiktok.com/@${c.handle}`} target="_blank" rel="noreferrer" dir="ltr">@{c.handle}</a>}
                </div>
                <span className="kol-creator-stats num">{t('{n} videos', { n: c.videos.length })} · <Eye size={13} /> {n.format(c.views)}</span>
              </div>
              <div className="kol-videos">
                {c.videos.map((v) => <VideoCard key={v.id} v={v} onPlay={setPlaying} lang={lang} t={t} />)}
              </div>
            </section>
          ))}
        </>
      )}

      {playing && (
        <div className="kol-modal" role="dialog" aria-modal="true" onClick={() => setPlaying(null)}>
          <div className={`kol-player ${playing.platform}`} onClick={(e) => e.stopPropagation()}>
            <iframe src={player(playing)} title={playing.caption || 'Video'} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen />
            <div className="kol-player-bar">
              <a href={playing.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm"><ExternalLink />{playing.platform === 'youtube' ? t('Open on YouTube') : t('Open on TikTok')}</a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPlaying(null)}><X />{t('Close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
