// GitHub as the back end of the GitHub Pages copy. Moderators sign in with a username and password, which unlock the
// site's GitHub token (see passwordSignIn). The token can only start this repository's workflows: the spreadsheet
// refresh and the logo change. It can't change files directly. It stays in this browser tab.

/** owner/repo of the site: set at build time, else read from the github.io address. */
export function siteRepo() {
  const fromBuild = import.meta.env.VITE_GITHUB_REPO;
  if (fromBuild) return fromBuild;
  const m = /^([^.]+)\.github\.io$/i.exec(location.hostname);
  const first = location.pathname.split('/').filter(Boolean)[0];
  return m && first ? `${m[1]}/${first}` : '';
}

const KEY = 'ah_admin_session';
/** The signed-in moderator ({ user, token }) for this browser tab only. */
export const session = {
  get: () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } },
  set: (v) => sessionStorage.setItem(KEY, JSON.stringify(v)),
  clear: () => sessionStorage.removeItem(KEY),
};

/** key + vars let the page translate the message (t(key, vars)); message is the English text. */
export class GitHubError extends Error {
  constructor(message, status, key = message, vars = {}) { super(message); this.status = status; this.key = key; this.vars = vars; }
}

export async function gh(path, { token, method = 'GET', body, accept = 'application/vnd.github+json' } = {}) {
  let res;
  try {
    res = await fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new GitHubError('Could not reach GitHub. Check your internet connection and try again.', 0);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    let msg = '';
    try { msg = JSON.parse(text).message || ''; } catch { /* not JSON */ }
    if (res.status === 401) throw new GitHubError('GitHub did not accept this token. It may be mistyped, expired or deleted.', 401);
    if (res.status === 403 || res.status === 404) {
      const k = 'GitHub refused this action. The site’s token may be missing the “Actions: Read and write” permission. (GitHub: {m})';
      throw new GitHubError(k.replace('{m}', msg || res.status), res.status, k, { m: msg || res.status });
    }
    throw new GitHubError(`GitHub answered with an error (${res.status}). ${msg}`, res.status, 'GitHub answered with an error ({s}). {m}', { s: res.status, m: msg });
  }
  if (accept.includes('raw')) return text;
  return text ? JSON.parse(text) : null;
}

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/**
 * Username + password sign-in. admin-logins.json (made by scripts/make-logins.js) holds, per username, the
 * site's GitHub token encrypted with that user's password. Only the right password decrypts it.
 */
export async function passwordSignIn(username, password, repo) {
  let file;
  try {
    const r = await fetch(`admin-logins.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error();
    file = await r.json();
  } catch {
    throw new GitHubError('Admin logins are not set up yet.', 0);
  }
  const entry = file.users?.[String(username).trim().toLowerCase()];
  const wrong = new GitHubError('Wrong username or password.', 401);
  if (!entry || !password) throw wrong;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64(entry.salt), iterations: file.iterations || 600000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
  );
  let token;
  try {
    token = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(entry.iv) }, key, b64(entry.data)));
  } catch {
    throw wrong;
  }
  // The token must still work (it can expire or be revoked on GitHub).
  try {
    await gh(`/repos/${repo}/actions/workflows/sheet-sync.yml`, { token });
  } catch (e) {
    if (e.status === 401) throw new GitHubError('The site’s GitHub token has expired or was revoked. Ask the site owner to renew it.', 401);
    throw e;
  }
  return { user: String(username).trim().toLowerCase(), token };
}

/** Read a text file from the main branch, always fresh (the repository is public, so the token is optional). */
export async function readFile(repo, path, token) {
  const url = `/repos/${repo}/contents/${path}?ref=main&t=${Date.now()}`;
  const accept = 'application/vnd.github.raw+json';
  try { return await gh(url, { token, accept }); } catch (e) {
    if (e.status === 403) return gh(url, { accept });
    throw e;
  }
}

/** Start one of the site's workflows. Returns the run id (from GitHub, or found by the request id in its title). */
export async function startWorkflow(repo, token, file, inputs) {
  const requestId = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const r = await gh(`/repos/${repo}/actions/workflows/${file}/dispatches`, {
    token, method: 'POST', body: { ref: 'main', inputs: { ...inputs, request_id: requestId }, return_run_details: true },
  });
  let id = r?.workflow_run_id || null;
  for (let i = 0; !id && i < 30; i++) {
    await sleep(2000);
    const list = await gh(`/repos/${repo}/actions/workflows/${file}/runs?event=workflow_dispatch&per_page=15`, { token });
    id = (list.workflow_runs || []).find((x) => (x.display_title || x.name || '').includes(requestId))?.id || null;
  }
  if (!id) throw new GitHubError('GitHub did not start the job. Try again in a minute.', 0);
  return { id, requestId };
}

/** Wait for a run to finish; onUpdate gets each poll. */
export async function waitRun(repo, token, id, onUpdate, every = 4000) {
  for (;;) {
    const r = await getRun(repo, token, id);
    onUpdate?.(r);
    if (r.status === 'completed') return r;
    await sleep(every);
  }
}

export const getRun = (repo, token, id) => gh(`/repos/${repo}/actions/runs/${id}`, { token });

/** The newest site publish started at or after a time (the refresh starts one when it has saved its changes). */
export async function latestPublish(repo, token, sinceIso) {
  const r = await gh(`/repos/${repo}/actions/workflows/pages.yml/runs?per_page=5`, { token });
  const since = Date.parse(sinceIso) - 30_000;
  return (r.workflow_runs || []).find((x) => Date.parse(x.created_at) >= since) || null;
}

/** Any site job (refresh, logo, logins) still queued or running. */
export async function siteJobRunning(repo, token) {
  const files = ['sheet-sync.yml', 'team-logo.yml'];
  for (const f of files) {
    const r = await gh(`/repos/${repo}/actions/workflows/${f}/runs?per_page=5`, { token });
    if ((r.workflow_runs || []).some((x) => x.status !== 'completed')) return true;
  }
  return false;
}

export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
