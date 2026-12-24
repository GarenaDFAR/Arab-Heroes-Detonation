import { useEffect, useRef, useState } from 'react';
import { SNAPSHOT, asset } from '../lib/env.js';
import { Link, useRouter } from '../lib/router.jsx';
import { useLang } from '../lib/i18n.jsx';
import { useData } from '../lib/data.jsx';
import { countryName } from '../../shared/countries.js';
import {
  Crosshair, Cross, Wrench, Radar, Menu, X, Megaphone, House, Network, CalendarDays, Users, User, BookOpen, Dices, ArrowRight, Video, Star,
} from '../icons.js';
import { SocialLinks } from './social.jsx';

// ---------------------------------------------------------------- admin icon
/** Person silhouette for the admin sign-in (round head, rounded shoulders), drawn in the current colour. */
export function AdminIcon({ size = 18, ...rest }) {
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} fill="currentColor" aria-hidden="true" {...rest}>
      <circle cx="256" cy="144" r="102" />
      <path d="M40 452c0-104 92-186 206-186h20c114 0 206 82 206 186a14 14 0 0 1-14 14H54a14 14 0 0 1-14-14z" />
    </svg>
  );
}

// ---------------------------------------------------------------- team logo
const PALETTE = [
  ['#8a6a35', '#3a2b14'], ['#2f6f72', '#14302f'], ['#8f1f25', '#3d0c0f'], ['#4a4f66', '#1e2130'],
  ['#6b4f8a', '#2a1f3a'], ['#3f6b45', '#18301c'], ['#8a5a2e', '#3a240f'], ['#5b6f7a', '#1f2a30'],
];
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function TeamLogo({ team, size = 32 }) {
  if (team?.logo) {
    return <span className="tlogo" style={{ width: size, height: size }}><img src={team.logo} alt="" loading="lazy" /></span>;
  }
  const [a, b] = PALETTE[hash(team?.name || '?') % PALETTE.length];
  const txt = (team?.tag || team?.name || '?').slice(0, 3);
  return (
    <span className="tlogo tlogo-gen" style={{ width: size, height: size * 1.08, background: `linear-gradient(160deg, ${a}, ${b})` }} aria-hidden="true">
      <span style={{ fontSize: Math.max(8, size * (txt.length > 2 ? 0.3 : 0.38)) }}>{txt}</span>
    </span>
  );
}

// ---------------------------------------------------------------- player avatar
/** Operator portraits (public/brand/operators) shown for players who have no photo of their own. */
const OPERATORS = Array.from({ length: 14 }, (_, i) => asset(`brand/operators/op-${String(i + 1).padStart(2, '0')}.webp`));

/** Player id → operator portrait. Each team gets its own shuffled order, so teammates never share
 *  an operator, and a player keeps the same one on every page and every visit. */
const operatorCache = new WeakMap();
function operatorMap(teams) {
  let map = operatorCache.get(teams);
  if (map) return map;
  map = new Map();
  for (const tm of teams) {
    const order = OPERATORS.map((_, i) => i);
    let seed = hash(`${tm.id}:${tm.name}`) || 1;
    for (let i = order.length - 1; i > 0; i--) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const j = seed % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    (tm.roster || []).forEach((p, i) => map.set(p.id, OPERATORS[order[i % order.length]]));
  }
  operatorCache.set(teams, map);
  return map;
}

export function operatorFor(player, teams) {
  if (!player) return null;
  return (teams && operatorMap(teams).get(player.id)) || OPERATORS[hash(player.id ?? player.ign ?? '') % OPERATORS.length];
}

export function Avatar({ player, size = 32, square }) {
  const teams = useData()?.state?.teams;
  const src = player?.photo || operatorFor(player, teams);
  return (
    <span className={`avatar ${square ? 'square' : ''}`} style={{ width: size, height: size }}>
      {src ? <img src={src} alt="" loading="lazy" /> : (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path d="M50 20c-12 0-20 8-21 19l-1 6c0 3 1 5 3 6 2 9 9 16 19 16s17-7 19-16c2-1 3-3 3-6l-1-6c-1-11-9-19-21-19z" fill="rgba(255,240,210,0.16)" />
          <path d="M28 41c2-13 11-20 22-20s20 7 22 20H28z" fill="rgba(255,240,210,0.22)" />
          <path d="M14 100c3-17 16-27 36-27s33 10 36 27z" fill="rgba(255,240,210,0.13)" />
        </svg>
      )}
    </span>
  );
}

export function Flag({ code }) {
  const { lang } = useLang();
  if (!code) return null;
  return <span className="flag" title={countryName(code, lang)}>{code === 'INT' ? '🌐' : code}</span>;
}

const CLASS_ICON = { assault: Crosshair, support: Cross, engineer: Wrench, recon: Radar };
export const CLASS_LABEL = { assault: 'Assault', support: 'Support', engineer: 'Engineer', recon: 'Recon' };
export function ClassBadge({ cls, withLabel }) {
  const { t } = useLang();
  if (!cls) return null;
  const I = CLASS_ICON[cls];
  return (
    <span className="chip chip-outline" title={t(CLASS_LABEL[cls])} style={{ height: 22, padding: withLabel ? '0 8px' : '0 5px', background: 'rgba(0,0,0,.55)' }}>
      <I />{withLabel && t(CLASS_LABEL[cls])}
    </span>
  );
}

// ---------------------------------------------------------------- emblem
/** Built-in tournament art (public/brand). An admin-uploaded logo replaces BRAND_LOGO. */
export const BRAND_LOGO = asset('brand/logo.webp');
const BRAND_LOGO_SM = asset('brand/logo-sm.webp');
export const TICKET_IMG = asset('brand/ticket.webp');
export const TICKETS_PILE_IMG = asset('brand/tickets-pile.webp');
/** Built-in home page banner (Detonation key art) at 960, 1440 and 1920 px wide. An admin-uploaded hero image replaces it.
 *  index.html starts downloading the same set before the app loads: keep the two lists in step. */
export const HERO_IMG = asset('brand/key-art.webp');
export const HERO_SRCSET = `${asset('brand/key-art-sm.webp')} 960w, ${asset('brand/key-art-md.webp')} 1440w, ${HERO_IMG} 1920w`;
/** Artwork of the 91.000 prize figure. Shown only while the prize amount is 91,000; any other amount is typed out. */
export const PRIZE_ART = { digits: '91000', src: asset('brand/prize-91000.png'), width: 544, height: 282 };

export const logoOf = (settings) => settings?.logo || BRAND_LOGO;

export function Mark({ settings, size = 38 }) {
  const src = settings?.logo || (size <= 80 ? BRAND_LOGO_SM : BRAND_LOGO);
  return <span className="brand-mark" style={{ width: size, height: size }}><img src={src} alt="" /></span>;
}

// ---------------------------------------------------------------- header / footer
export function Header() {
  const { t, lang, setLang, L } = useLang();
  const { settings, matches, stages } = useData();
  const { path } = useRouter();
  const [open, setOpen] = useState(false);
  // The phone menu opens right under the header, which sits lower while the announcement bar is on screen.
  const [menuTop, setMenuTop] = useState(null);
  const headerRef = useRef(null);
  const toggleMenu = () => {
    if (!open) setMenuTop(headerRef.current?.getBoundingClientRect().bottom ?? null);
    setOpen((o) => !o);
  };
  useEffect(() => setOpen(false), [path]);
  const liveCount = matches.filter((x) => x.m.status === 'live').length;
  // The shared preview (SNAPSHOT) has no Players link and no preview note, and its Draw link is always shown and opens
  // the standalone draw page (see SharedDraw in App.jsx). These changes were made in the shared copy.
  const drawLive = !SNAPSHOT && stages.some((s) => s.draw && s.status === 'setup');
  const nav = [
    { to: '/', label: t('Overview'), icon: House },
    ...(SNAPSHOT ? [{ to: '/spotlight', label: t('Spotlight'), icon: Star }] : []),
    { to: '/bracket', label: t('Bracket'), icon: Network, live: liveCount > 0 },
    { to: '/schedule', label: t('Schedule'), icon: CalendarDays },
    { to: '/teams', label: t('Teams'), icon: Users },
    ...(SNAPSHOT ? [] : [{ to: '/players', label: t('Players'), icon: User }]),
    ...(SNAPSHOT ? [{ to: '/draw', label: t('Draw'), icon: Dices }]
      : drawLive ? [{ to: '/draw', label: t('Draw'), icon: Dices, live: stages.some((s) => s.draw?.status === 'running') }] : []),
    ...(SNAPSHOT ? [{ to: '/kols', label: t('KOLs'), icon: Video }] : []),
    { to: '/rules', label: t('Rules'), icon: BookOpen },
  ];
  const a = settings.announcement;
  const annText = lang === 'ar' ? a?.text_ar || a?.text_en : a?.text_en || a?.text_ar;
  return (
    <>
      {annText && (
        <div className="announce">
          <div className="wrap">
            <Megaphone />
            <span>{annText}</span>
            {a.link && <a href={a.link} target="_blank" rel="noreferrer">{t('More')}</a>}
          </div>
        </div>
      )}
      <header className="topbar" ref={headerRef}>
        <div className="wrap-wide topbar-in">
          <Link to="/" className="brand" aria-label={L(settings, 'name')}>
            <img className="esports-mark" src={asset('brand/esports-sm.webp')} alt="Delta Force Esports" width={46} height={46} />
            <span className="brand-sep" aria-hidden="true" />
            <Mark settings={settings} size={48} />
            <span className="brand-text">
              <span className="brand-name metal">{L(settings, 'name')}</span>
              <span className="brand-sub">{L(settings, 'subtitle')}</span>
            </span>
          </Link>
          <nav className="nav" aria-label={t('Main')}>
            {nav.map((n) => (
              <Link key={n.to} to={n.to} data-nav="1" data-exact={n.to === '/' ? '1' : undefined}>
                {n.live && <span className="live-dot" />}{n.label}
              </Link>
            ))}
          </nav>
          <div className="topbar-end">
            {settings.registrationOpen && (
              <Link to="/register" className="btn btn-gold btn-sm btn-register">{t('Register team')}<ArrowRight style={{ transform: lang === 'ar' ? 'scaleX(-1)' : undefined }} /></Link>
            )}
            <Link to={SNAPSHOT ? '/admin' : '/staff'} className="admin-btn" title={t('Admin sign in')} aria-label={t('Admin sign in')}>
              <AdminIcon size={16} /><span className="admin-btn-label">{t('Admin sign in')}</span>
            </Link>
            <button className="lang-btn" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={lang === 'ar' ? 'English' : 'العربية'}>
              {lang === 'ar' ? 'EN' : 'ع'}
            </button>
            <button className="btn btn-ghost btn-icon btn-sm menu-btn" onClick={toggleMenu} aria-expanded={open} aria-label={t('Menu')}>
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {open && (
        <nav className="mobile-nav" aria-label={t('Main')} style={menuTop != null ? { top: menuTop } : undefined}>
          {nav.map((n) => (
            <Link key={n.to} to={n.to} data-nav="1" data-exact={n.to === '/' ? '1' : undefined}>
              <n.icon />{n.label}{n.live && <span className="live-dot" style={{ marginInlineStart: 'auto' }} />}
            </Link>
          ))}
          {settings.registrationOpen && <Link to="/register" className="btn btn-gold btn-block" style={{ marginTop: 20 }}>{t('Register team')}</Link>}
        </nav>
      )}
    </>
  );
}

export function Ticker({ settings }) {
  const { L } = useLang();
  const items = ['Garena Delta Force', L(settings, 'name'), L(settings, 'modeLabel') || 'Detonation Mode'];
  const row = Array.from({ length: 6 }, () => items).flat();
  return (
    <div className="ticker" aria-hidden="true">
      <div className="ticker-track">
        {[0, 1].map((k) => (
          <div key={k} style={{ display: 'flex' }}>
            {row.map((x, i) => <span className="ticker-item" key={i}>{x}<i /></span>)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Footer() {
  const { t, L } = useLang();
  const { settings } = useData();
  return (
    <footer>
      <Ticker settings={settings} />
      <div className="footer">
        <div className="wrap footer-in">
          <div className="row" style={{ '--gap': '14px', alignItems: 'center' }}>
            <img src={asset('brand/esports-sm.webp')} alt="Delta Force Esports" width={52} height={52} style={{ flex: 'none' }} />
            <div>
            <div style={{ color: 'var(--text-2)', fontWeight: 600 }}>{L(settings, 'name')} · {L(settings, 'subtitle')}</div>
            <div style={{ marginTop: 4 }}>{t('Community tournament for Garena Delta Force. Delta Force is a trademark of its respective owners.')}</div>
            </div>
          </div>
          <div className="footer-links">
            <SocialLinks settings={settings} />
            {settings.streamUrl && <a href={settings.streamUrl} target="_blank" rel="noreferrer">{t('Live stream')}</a>}
            <Link to="/rules">{t('Rules')}</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
