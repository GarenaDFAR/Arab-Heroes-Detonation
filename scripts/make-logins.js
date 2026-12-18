// Build static-site/admin-logins.json: the moderator logins of the GitHub Pages site.
// Run by .github/workflows/admin-logins.yml with two repository secrets:
//   ADMIN_TOKEN    a fine-grained GitHub token for this repository with only "Actions: Read and write"
//   ADMIN_LOGINS   one login per line: "username password" (also accepts "username: password")
//
// The site has no server, so each login holds a copy of ADMIN_TOKEN encrypted with that login's password
// (PBKDF2-SHA256 → AES-256-GCM). Signing in decrypts it in the browser; a wrong password can't. The token only
// lets the holder start this repository's workflows (refresh from the spreadsheet, change a logo). It can't
// change the site's files or code. Use random passwords (8+ characters, not words or dates): the file is public.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'static-site', 'admin-logins.json');
export const ITERATIONS = 1_000_000;

export function encryptToken(token, password, iterations = ITERATIONS) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(token, 'utf8'), c.final(), c.getAuthTag()]); // WebCrypto expects the tag appended
  return { salt: salt.toString('base64'), iv: iv.toString('base64'), data: data.toString('base64') };
}

export function parseLogins(text) {
  const users = new Map();
  const problems = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    const s = line.trim();
    if (!s || s.startsWith('#')) return;
    const m = /^([A-Za-z0-9_.-]{3,32})\s*[:\s]\s*(\S+)$/.exec(s);
    if (!m) { problems.push(`Line ${i + 1} is not "username password".`); return; }
    const [, user, pw] = m;
    if (pw.length < 8) problems.push(`The password of ${user} is shorter than 8 characters.`);
    if (users.has(user.toLowerCase())) problems.push(`${user} is listed twice.`);
    users.set(user.toLowerCase(), pw);
  });
  return { users, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const token = (process.env.ADMIN_TOKEN || '').trim();
  const { users, problems } = parseLogins(process.env.ADMIN_LOGINS);
  if (!token) problems.unshift('The ADMIN_TOKEN secret is missing.');
  if (!users.size) problems.unshift('The ADMIN_LOGINS secret is missing or has no logins.');
  if (problems.length) {
    for (const p of problems) console.log(`::error::${p}`);
    process.exit(1);
  }
  const out = { v: 1, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, cipher: 'AES-256-GCM', users: {} };
  for (const [user, pw] of [...users].sort()) out.users[user] = encryptToken(token, pw);
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`Saved ${users.size} logins: ${[...users.keys()].sort().join(', ')}`);
}
