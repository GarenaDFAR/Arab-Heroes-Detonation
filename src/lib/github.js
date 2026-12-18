// GitHub as the back end of the GitHub Pages copy: admins sign in with a GitHub token, start the spreadsheet
// refresh (a GitHub Actions workflow) and save team logos as commits. Nothing secret lives in the site itself:
// the token stays in this browser tab, and GitHub decides what it may do (write access to the repository only).

/** owner/repo of the site: set at build time, else read from the github.io address. */
export function siteRepo() {
  const fromBuild = import.meta.env.VITE_GITHUB_REPO;
  if (fromBuild) return fromBuild;
  const m = /^([^.]+)\.github\.io$/i.exec(location.hostname);
  const first = location.pathname.split('/').filter(Boolean)[0];
  return m && first ? `${m[1]}/${first}` : '';
}

const KEY = 'ah_github_token';
export const tokenStore = {
  get: () => sessionStorage.getItem(KEY) || '',
  set: (v) => sessionStorage.setItem(KEY, v),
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
      const k = 'This token is not allowed to do that on the repository. Check that it has access to it with Contents and Actions set to “Read and write”. (GitHub: {m})';
      throw new GitHubError(k.replace('{m}', msg || res.status), res.status, k, { m: msg || res.status });
    }
    throw new GitHubError(`GitHub answered with an error (${res.status}). ${msg}`, res.status, 'GitHub answered with an error ({s}). {m}', { s: res.status, m: msg });
  }
  if (accept.includes('raw')) return text;
  return text ? JSON.parse(text) : null;
}

/** Check a token: it must belong to someone who can push to the site's repository. */
export async function signIn(token, repo) {
  const user = await gh('/user', { token });
  const r = await gh(`/repos/${repo}`, { token });
  if (!r.permissions?.push && !r.permissions?.admin) {
    const k = '@{u} does not have write access to {repo}. Only the site’s administrators can sign in.';
    throw new GitHubError(k.replace('{u}', user.login).replace('{repo}', repo), 403, k, { u: user.login, repo });
  }
  return { login: user.login, name: user.name || user.login, avatar: user.avatar_url };
}

/** Read a text file from the main branch, always fresh. */
export async function readFile(repo, path, token) {
  return gh(`/repos/${repo}/contents/${path}?ref=main&t=${Date.now()}`, { token, accept: 'application/vnd.github.raw+json' });
}

/** Commit one text file to main (Git Data API, so large files such as state.json work). */
export async function commitFile(repo, token, path, text, message) {
  const ref = await gh(`/repos/${repo}/git/ref/heads/main`, { token });
  const parent = await gh(`/repos/${repo}/git/commits/${ref.object.sha}`, { token });
  const blob = await gh(`/repos/${repo}/git/blobs`, { token, method: 'POST', body: { content: text, encoding: 'utf-8' } });
  const tree = await gh(`/repos/${repo}/git/trees`, { token, method: 'POST', body: { base_tree: parent.tree.sha, tree: [{ path, mode: '100644', type: 'blob', sha: blob.sha }] } });
  const commit = await gh(`/repos/${repo}/git/commits`, { token, method: 'POST', body: { message, tree: tree.sha, parents: [ref.object.sha] } });
  // Not forced: if main moved meanwhile, this fails and the caller tries again on the new version.
  await gh(`/repos/${repo}/git/refs/heads/main`, { token, method: 'PATCH', body: { sha: commit.sha, force: false } });
  return commit.sha;
}

/** Start the spreadsheet refresh. Returns the run id when GitHub gives it, else null (find it with findRun). */
export async function startRefresh(repo, token, { confirmRemovals = false, requestId }) {
  const r = await gh(`/repos/${repo}/actions/workflows/sheet-sync.yml/dispatches`, {
    token, method: 'POST',
    body: { ref: 'main', inputs: { confirm_removals: confirmRemovals, request_id: requestId }, return_run_details: true },
  });
  return r?.workflow_run_id || null;
}

export async function findRun(repo, token, requestId) {
  const r = await gh(`/repos/${repo}/actions/workflows/sheet-sync.yml/runs?event=workflow_dispatch&per_page=15`, { token });
  return (r.workflow_runs || []).find((x) => (x.display_title || x.name || '').includes(requestId)) || null;
}

export const getRun = (repo, token, id) => gh(`/repos/${repo}/actions/runs/${id}`, { token });

/** The newest site publish started at or after a time (the refresh starts one when it has saved its changes). */
export async function latestPublish(repo, token, sinceIso) {
  const r = await gh(`/repos/${repo}/actions/workflows/pages.yml/runs?per_page=5`, { token });
  const since = Date.parse(sinceIso) - 30_000;
  return (r.workflow_runs || []).find((x) => Date.parse(x.created_at) >= since) || null;
}

/** Any refresh still queued or running (to avoid saving logos at the same moment). */
export async function refreshRunning(repo, token) {
  const r = await gh(`/repos/${repo}/actions/workflows/sheet-sync.yml/runs?per_page=5`, { token });
  return (r.workflow_runs || []).some((x) => x.status !== 'completed');
}

export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
