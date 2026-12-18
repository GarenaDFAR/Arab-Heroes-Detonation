// Saves the public tournament data next to a snapshot build, for the view-only copy (GitHub Pages, claude.ai preview).
//   node server/snapshot.js <outDir>
// If static-site/state.json exists, it is the copy's data, and everything in static-site/ (such as the draw page in
// draw/) is copied beside the build as it is. Otherwise the data is read from DATA_DIR (default: data-demo/):
// registration is switched off in the copy, and uploaded images are copied beside it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.DATA_DIR ||= path.join(root, 'data-demo');
const out = path.resolve(process.argv[2] || 'dist-artifact');
if (!fs.existsSync(path.join(out, 'index.html'))) {
  console.error(`No build in ${out}. Run "npm run build:artifact".`);
  process.exit(1);
}

const STATIC_DIR = path.join(root, 'static-site');
let summary;
if (fs.existsSync(path.join(STATIC_DIR, 'state.json'))) {
  fs.cpSync(STATIC_DIR, out, { recursive: true, filter: (src) => path.basename(src) !== 'README.md' });
  const state = JSON.parse(fs.readFileSync(path.join(out, 'state.json'), 'utf8'));
  summary = `${state.teams.length} teams, ${state.stages.length} stages from static-site/`;
} else {
  const { UPLOAD_DIR } = await import('./db.js');
  const { publicState } = await import('./tournament.js');
  const state = publicState(1);
  if (!state.teams.length) console.warn('Warning: no teams in this data folder.');
  state.settings.registrationOpen = false;

  // "/uploads/x.webp" → "uploads/x.webp", and copy each file that is used.
  let json = JSON.stringify(state);
  const used = new Set();
  json = json.replace(/"\/uploads\/([a-f0-9-]{36}\.(?:png|jpg|webp))"/g, (_m, f) => { used.add(f); return `"uploads/${f}"`; });
  if (used.size) fs.mkdirSync(path.join(out, 'uploads'), { recursive: true });
  for (const f of used) fs.copyFileSync(path.join(UPLOAD_DIR, f), path.join(out, 'uploads', f));

  fs.writeFileSync(path.join(out, 'state.json'), json);

  summary = `${state.teams.length} teams, ${state.stages.length} stages, ${used.size} images from ${process.env.DATA_DIR}`;
}

// Open pages of the copy poll this tiny file to notice a new publish (see src/lib/data.jsx).
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ built: Date.now() }));

// The staff area is not part of the view-only copy.
for (const f of fs.readdirSync(path.join(out, 'assets'))) if (/^StaffApp-.*\.js$/.test(f)) fs.rmSync(path.join(out, 'assets', f));
console.log(`Snapshot saved: ${summary} → ${out}`);
