import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { setDisplayZone } from './time.js';
import { SNAPSHOT } from './env.js';
import { BYE, maxRound, eliminations, stageWinner, qualifiers, placements } from '../../shared/engine.js';

// ---------------------------------------------------------------- tournament data
const DataCtx = createContext(null);

export function DataProvider({ children }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [online, setOnline] = useState(true);
  const ver = useRef(null);
  const loading = useRef(false);

  const reload = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const s = await api('/state');
      if (SNAPSHOT) setDisplayZone(s.settings?.timezone);
      ver.current = s.version;
      setState(s);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    reload();
    if (SNAPSHOT) {
      // The published copy has no live connection. Each publish writes a new version.json (tiny), so open pages
      // check it every minute and reload the data when the site was republished (new draw, teams, logos).
      let built = null;
      const check = async () => {
        try {
          const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
          if (!r.ok) return;
          const { built: b } = await r.json();
          if (built && b !== built) {
            const s = await fetch(`state.json?t=${Date.now()}`, { cache: 'no-store' }).then((x) => x.json());
            setDisplayZone(s.settings?.timezone);
            setState(s);
          }
          built = b;
        } catch { /* offline: try again next time */ }
      };
      check();
      const id = setInterval(check, 60_000);
      return () => clearInterval(id);
    }
    let es;
    let retry;
    const connect = () => {
      es = new EventSource('/api/events');
      es.onopen = () => setOnline(true);
      es.onmessage = (ev) => {
        try {
          const { v } = JSON.parse(ev.data);
          if (v !== ver.current) reload();
        } catch { /* ignore */ }
      };
      es.onerror = () => {
        setOnline(false);
        es.close();
        retry = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => { es?.close(); clearTimeout(retry); };
  }, [reload]);

  const value = useMemo(() => {
    if (!state) return { state: null, error, reload, online };
    const teamById = new Map(state.teams.map((t) => [t.id, t]));
    const matches = [];
    for (const st of state.stages) {
      for (const m of st.matches) {
        if (m.ghost || m.status === 'skipped') continue;
        matches.push({ m, st, key: `${st.id}/${m.id}` });
      }
    }
    return { state, error, reload, online, teamById, matches, stages: state.stages, settings: state.settings };
  }, [state, error, reload, online]);

  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}

export const useData = () => useContext(DataCtx);

// ---------------------------------------------------------------- staff session
const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState({ loading: true, user: null, setupRequired: false });
  const refresh = useCallback(async () => {
    try {
      const r = await api('/auth/me');
      setMe({ loading: false, user: r.user, setupRequired: r.setupRequired });
    } catch {
      setMe({ loading: false, user: null, setupRequired: false });
    }
  }, []);
  useEffect(() => { if (SNAPSHOT) setMe({ loading: false, user: null, setupRequired: false }); else refresh(); }, [refresh]);
  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    setMe({ loading: false, user: null, setupRequired: false });
  }, []);
  return <AuthCtx.Provider value={{ ...me, refresh, logout }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

// ---------------------------------------------------------------- labels
export function roundName(st, bracket, round, t) {
  const custom = st.config?.roundNames?.[`${bracket}${round}`];
  if (custom) return custom;
  if (bracket === 'G') return t('Matchday {n}', { n: round });
  if (bracket === 'S') return t('Round {n}', { n: round });
  if (bracket === 'GF') return round === 1 ? t('Grand final') : t('Grand final reset');
  if (bracket === '3P') return t('Third place');
  const fromEnd = maxRound(st, bracket) - round;
  if (bracket === 'L') return fromEnd === 0 ? t('Lower final') : t('Lower round {n}', { n: round });
  const de = st.type === 'double_elim';
  if (fromEnd === 0) return de ? t('Upper final') : t('Final');
  if (fromEnd === 1) return de ? t('Upper semifinals') : t('Semifinals');
  if (fromEnd === 2) return de ? t('Upper quarterfinals') : t('Quarterfinals');
  return de ? t('Upper round {n}', { n: round }) : t('Round {n}', { n: round });
}

export function matchContext(st, m, t) {
  const parts = [roundName(st, m.bracket, m.round, t)];
  if (m.group != null && st.groups?.[m.group]) parts.unshift(t('Group {g}', { g: st.groups[m.group].name }));
  return parts.join(' · ');
}

export function seedLabelText(label, t) {
  if (!label) return null;
  const g = /^([A-Z])(\d+)$/.exec(label);
  if (g) return t('Group {g} #{n}', { g: g[1], n: g[2] });
  const q = /^#(\d+)$/.exec(label);
  if (q) return t('Qualifier #{n}', { n: q[1] });
  return label;
}

/** What to show in a slot: { team } or { label } for TBD slots. */
export function slotInfo(st, m, i, teamById, t, depth = 0) {
  const slot = m.slots[i];
  if (slot.team === BYE) return { label: t('Bye'), bye: true };
  if (slot.team != null) return { team: teamById.get(slot.team) || { id: slot.team, name: t('Unknown team'), tag: '?' } };
  const s = slot.src;
  if (s.t === 'seed') return { label: seedLabelText(st.seedLabels?.[s.s - 1], t) || t('Seed {n}', { n: s.s }) };
  if (s.t === 'win' || s.t === 'lose') {
    const f = st.matches.find((x) => x.id === s.m);
    if (f && f.ghost && depth < 6) {
      const real = f.slots.findIndex((x) => x.team !== BYE);
      if (real > -1) return slotInfo(st, f, real, teamById, t, depth + 1);
    }
    return { label: s.t === 'win' ? t('Winner of M{n}', { n: f?.num ?? '?' }) : t('Loser of M{n}', { n: f?.num ?? '?' }) };
  }
  if (s.t === 'slot') return { label: t('Grand finalist') };
  return { label: t('TBD') };
}

// ---------------------------------------------------------------- team stats & fate
export function teamStats(stages, teamId) {
  const s = { mp: 0, mw: 0, ml: 0, gw: 0, gl: 0, rw: 0, rl: 0, ff: 0, atkW: 0, atkL: 0, defW: 0, defL: 0, maps: {}, history: [], upcoming: [] };
  stages.forEach((st) => {
    st.matches.forEach((m, order) => {
      if (m.ghost || m.status === 'skipped') return;
      const i = m.slots.findIndex((x) => x.team === teamId);
      if (i < 0) return;
      if (m.status !== 'done') {
        if (m.status === 'ready' || m.status === 'live') s.upcoming.push({ m, st, order });
        return;
      }
      const won = m.winner === i;
      s.mp++;
      if (won) s.mw++; else s.ml++;
      s.gw += m.result.score[i];
      s.gl += m.result.score[1 - i];
      if (m.result.forfeit != null) s.ff++;
      for (const g of m.result.games || []) {
        const gw = g.r[i] > g.r[1 - i];
        s.rw += g.r[i];
        s.rl += g.r[1 - i];
        if (g.atk === i) { if (gw) s.atkW++; else s.atkL++; }
        else if (g.atk === 1 - i) { if (gw) s.defW++; else s.defL++; }
        if (g.map) {
          const e = (s.maps[g.map] ||= { w: 0, l: 0, rw: 0, rl: 0 });
          if (gw) e.w++; else e.l++;
          e.rw += g.r[i];
          e.rl += g.r[1 - i];
        }
      }
      s.history.push({ m, st, won, order });
    });
  });
  const when = (x) => (x.m.scheduledAt ? Date.parse(x.m.scheduledAt) : 0) + x.st.idx * 1e13 + x.order;
  s.history.sort((a, b) => when(a) - when(b));
  s.upcoming.sort((a, b) => when(a) - when(b));
  s.form = s.history.slice(-5).map((h) => (h.won ? 'W' : 'L'));
  s.winRate = s.mp ? Math.round((s.mw / s.mp) * 100) : null;
  s.rd = s.rw - s.rl;
  return s;
}

/** {kind: 'champion'|'alive'|'out'|'dq'|'waiting', stage?, match?} */
export function teamFate(stages, team) {
  if (!team) return { kind: 'waiting' };
  if (team.status === 'disqualified') return { kind: 'dq' };
  const last = stages[stages.length - 1];
  if (last && last.status !== 'setup' && stageWinner(last) === team.id) return { kind: 'champion' };
  let latest = null;
  for (const st of stages) if (st.status !== 'setup' && st.seeding.includes(team.id)) latest = st;
  if (!latest) return { kind: 'waiting' };
  if (latest.type === 'single_elim' || latest.type === 'double_elim') {
    // once the final is played, the top four have a place, not "still in the race"
    if (latest === last && stageWinner(latest) != null) {
      const top = placements(latest).slice(0, latest.matches.some((m) => m.id === '3P' && m.status === 'done') ? 4 : 2).map((p) => p.team);
      const i = top.indexOf(team.id);
      if (i > 0) return { kind: 'placed', place: i + 1 };
    }
    const e = eliminations(latest).get(team.id);
    if (e) return { kind: 'out', stage: latest, match: latest.matches.find((m) => m.id === e.matchId) };
    return { kind: 'alive', stage: latest };
  }
  if (latest.complete) {
    const next = stages.find((s) => s.idx === latest.idx + 1);
    const q = qualifiers(latest).some((x) => x.team === team.id);
    if (next && q) return { kind: 'alive', stage: next };
    if (!next && latest.standings?.[0]?.rows?.[0]?.team === team.id) return { kind: 'champion' };
    return { kind: 'out', stage: latest };
  }
  return { kind: 'alive', stage: latest };
}

export function mapName(settings, id) {
  return settings?.maps?.find((m) => m.id === id)?.name || id || '';
}
