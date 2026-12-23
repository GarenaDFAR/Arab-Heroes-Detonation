// KOLs: content creators' videos about the tournament, from the "Tournament content" tab of the spreadsheet
// (static-site/kols.json, written by the Refresh job). Clicking a video plays it here in TikTok's or YouTube's player.
import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../lib/i18n.jsx';
import { Empty } from '../components/ui.jsx';
import { Play, Eye, Heart, MessageCircle, ExternalLink, Video, X, Hash } from '../icons.js';

const HASHTAG = 'dfarabheroesdetonation';
const nf = (lang) => new Intl.NumberFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en', { notation: 'compact', maximumFractionDigits: 1 });

function cover(v) {
  if (v.cover) return v.cover;                 // an image link from the sheet's "Cover" column
  if (v.thumb) return v.thumb;                 // a cover saved by the Refresh job
  if (v.platform === 'youtube') return `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
  return null;
}
// A video plays on the page in its platform's own embed, loaded only when clicked (one at a time: TikTok refuses many
// players at once). TikTok's standard embed is the one its own "Embed" button gives.
// TikTok's "embed player" is just the video on black; the classic embed (with a white card) is the fallback.
const player = (v, alt) => (v.platform === 'youtube' ? `https://www.youtube.com/embed/${v.id}?autoplay=1&rel=0`
  : v.platform === 'tiktok' ? (alt ? `https://www.tiktok.com/embed/v2/${v.id}?lang=ar`
    : `https://www.tiktok.com/player/v1/${v.id}?autoplay=1&music_info=1&description=1&rel=0&closed_caption=0`) : null);

function VideoCard({ v, onPlay, lang, t }) {
  const n = nf(lang);
  const [broken, setBroken] = useState(false);
  const img = !broken && cover(v);
  const open = () => (player(v) ? onPlay(v) : window.open(v.url, '_blank', 'noopener'));
  return (
    <button type="button" className={`kol-video ${v.platform}`} onClick={open} title={v.caption}>
      <span className="kol-cover">
        {img ? <img src={img} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : (
          <span className="kol-poster">
            <span className="kol-poster-name" dir="auto">{v.creator}</span>
            <span className="kol-poster-text" dir="auto">{(v.caption || '').replace(/#\S+/g, '').trim() || '#' + HASHTAG}</span>
          </span>
        )}
        <span className={`kol-play ${img ? '' : 'top'}`}><Play /></span>
        <span className="kol-platform">{v.platform === 'youtube' ? 'YouTube' : 'TikTok'}</span>
        {v.views != null && <span className="kol-views num"><Eye size={13} />{n.format(v.views)}</span>}
      </span>
      <span className="kol-meta">
        {img && <span className="kol-caption" dir="auto">{v.caption || t('Video')}</span>}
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
  const [alt, setAlt] = useState(false);
  useEffect(() => { setAlt(false); }, [playing]);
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
            <iframe key={alt ? 'alt' : 'main'} src={player(playing, alt)} title={playing.caption || 'Video'} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen />
            <div className="kol-player-bar">
              <a href={playing.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm"><ExternalLink />{playing.platform === 'youtube' ? t('Open on YouTube') : t('Open on TikTok')}</a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPlaying(null)}><X />{t('Close')}</button>
            </div>
            {playing.platform === 'tiktok' && (
              <button type="button" className="kol-alt" onClick={() => setAlt((x) => !x)}>
                {alt ? t('Back to the first player') : t('Video not loading? Try the other player')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
