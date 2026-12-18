// Change one team's logo in static-site/state.json. Run by .github/workflows/team-logo.yml, started from the site's
// Admin page. Inputs come in as environment variables (never pasted into the shell): TEAM_ID, LOGO (a data URL).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'static-site', 'state.json');
const fail = (msg) => { console.log(`::error::${msg}`); process.exit(1); };

const id = Number(process.env.TEAM_ID);
const logo = String(process.env.LOGO || '');
const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(logo);
if (!m) fail('The logo is not a PNG, JPG or WEBP image.');
const buf = Buffer.from(m[2], 'base64');
const ok = {
  png: () => buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpeg: () => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  webp: () => buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP',
}[m[1]]();
if (!ok || buf.length > 200_000) fail('The logo file is not a valid image or is too large.');

const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const team = state.teams.find((t) => t.id === id);
if (!team) fail(`There is no team with id ${process.env.TEAM_ID}.`);
team.logo = logo;
fs.writeFileSync(STATE, JSON.stringify(state));
console.log(`Logo of ${team.name} changed${process.env.BY ? ` by ${process.env.BY}` : ''}.`);
