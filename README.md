# Arab Heroes · Detonation (أبطال العرب · التفجير)

Tournament website for the Delta Force **Detonation 5v5** community tournament, in Arabic and English.

- **Public site:** home, brackets, schedule, teams with stats, players, match pages, rules, team registration, and the live team draw.
- **Moderators:** set up the tournament format, run the live draw, seed and edit brackets, run matches and report scores, and manage teams and logos (including bulk logo import).
- **Admins:** everything moderators can do, plus staff accounts, site settings and branding, the activity log, and backups.

Everything updates live: when staff report a score, every open page refreshes on its own.

---

## 1. Run it on your computer

You need **Node.js 22.13 or newer** (<https://nodejs.org>, pick the LTS version).

Open a terminal in this folder, then:

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm start
```

Open <http://localhost:3000>.

While you change the code, use `npm run dev` instead of `npm run build` and `npm start`. It reloads the page as you edit.

### Create the first admin

The first time the server starts, the terminal prints a box with a **setup code**. Go to <http://localhost:3000/staff>, enter that code, and choose your username and password. That account is the first admin. The setup screen disappears once an account exists.

Then add your moderators in **Staff → Staff accounts**. Each one gets a temporary password, shown once, and chooses their own password at first sign-in.

### Try it with demo data (optional)

```powershell
npm run demo
```

This adds 22 sample teams, a format, and a group stage with some results. Run it **before** adding real teams. To replace existing teams and brackets (staff accounts are kept):

```powershell
npm run demo -- --force
```

To get 22 teams and a format ready for a practice live draw:

```powershell
npm run demo -- --force --draw
```

Before the real event, delete the demo teams in **Staff → Teams**, or start with an empty `data` folder.

---

## 2. Running the tournament, step by step

1. **Site settings** (admin): tournament name, dates, prize, maps, Discord and stream links. The Arab Heroes logo is built in; upload a logo only if you want to replace it.
2. **Format:** pick a preset (Groups → Double elimination is recommended for 22 teams) or build your own stages. The preview on the right shows the bracket and how long it will take.
3. **Teams:** approve registrations or add teams yourself. Use **Import logos** to drop in all 22 logos at once; each file name becomes the team name (for example `Desert Wolves.png`).
4. **Team draw:** see section 3.
5. **Brackets:** check the seeding, then press **Start stage**. Matches are created right away.
6. **Match desk:** go live with a match, then report the score map by map. Winners move forward automatically.
7. When the group stage ends, open the next stage, press **Pull qualified teams**, and start it.

Mistakes are fixable. **Edit match** changes any result, and the bracket after it is recalculated.

---

## 3. Live team draw on stream

The draw places one team at a time, picked at random by the server, into the first stage's groups or bracket.

1. In **Staff → Team draw**, copy the **broadcast link**. It looks like `https://your-site/draw?broadcast=1`.
2. In OBS, add a **Browser** source with that link and set the size to **1920 × 1080**.
3. Press **Start the draw**, then **Draw next team** (or the Space key) for each team. Each pick plays a short animation, about 5 seconds, before the next one is allowed.
4. **Undo last pick** takes back the last pick. **Reset draw** starts over.
5. When all teams are drawn, press **Start stage**.

Viewers can also watch at `/draw` on the website.

---

## 4. Put it online

Any host that runs Node.js works: a VPS, [Railway](https://railway.app) or [Render](https://render.com), for example.

- **Build command:** `npm install && npm run build`
- **Start command:** `npm start`

All data lives in one folder: the database plus uploaded images. **It must be on persistent storage** (a "volume" or "disk" on Railway/Render), or everything is lost when the server restarts.

| Setting | What it does |
| --- | --- |
| `DATA_DIR` | Folder for the database and uploads. Point it at your persistent volume, for example `/data`. Default: `./data`. |
| `PORT` | Port to listen on. Most hosts set this for you. Default: `3000`. |
| `TRUST_PROXY` | Set to `1` when the site sits behind a proxy or load balancer (Railway, Render, Nginx, Cloudflare). It keeps rate limits and secure cookies working. |
| `SETUP_CODE` | Optional. Fixes the first-admin setup code instead of reading it from the logs. Remove it after you create the admin. |

| `GOOGLE_SERVICE_ACCOUNT_JSON` | The Google service account key (the whole JSON file's contents) used to read the tournament spreadsheet. See section 4a. Or use `GOOGLE_SERVICE_ACCOUNT_FILE` with a path to the file. |
| `SHEET_ID` | The spreadsheet to read teams from: the long ID in its address, `docs.google.com/spreadsheets/d/<SHEET_ID>/edit`. Kept on the server, not in this public repository. |
| `SHEET_TAB` | Optional. The tab with the team blocks. Default: `Tournament Teams`. |
| `SEED_FROM_STATIC` | Optional. On the very first start, the server copies the teams, logos, map images, settings and bracket from `static-site/state.json` into the empty database. Set to `0` to start empty instead. |

Use HTTPS in production. Railway and Render provide it automatically.

### 4a. Step by step: Render + Google Sheets (full server, optional)

**1. Let the server read the spreadsheet (Google Cloud, free)**

1. Open <https://console.cloud.google.com>, create a project (any name), then open **APIs & Services → Library**, search **Google Sheets API** and press **Enable**.
2. Open **IAM & Admin → Service accounts → Create service account**. Any name, no roles needed. Press **Done**.
3. Open the new service account → **Keys → Add key → Create new key → JSON**. A `.json` file downloads. Keep it private: it is a password.
4. Copy the service account's email address (it ends in `iam.gserviceaccount.com`). In the spreadsheet, press **Share**, paste that address, choose **Viewer**, and share.

**2. Put the site online (Render, about 7 USD a month for the server plus disk)**

1. On <https://render.com>, sign in with GitHub and choose **New → Blueprint**, then this repository. Render reads `render.yaml`.
2. When it asks for the secret values:
   - `SETUP_CODE`: any code you make up, for example `HEROES-2026-X7`.
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: open the downloaded `.json` file in a text editor and paste everything in it.
   - `SHEET_ID`: the long ID in the spreadsheet's address, between `/d/` and `/edit`.
3. Press **Apply**. The first build takes a few minutes. On its first start the server copies everything the GitHub Pages site shows (teams, logos, maps, bracket) into its own database.

**3. Create the admins**

1. Open `https://<your-site>.onrender.com/staff`, enter the setup code, and choose your admin username and password.
2. In **Staff → Staff accounts**, add the other administrators (role **Admin**). Moderators can edit teams and logos but cannot refresh from the spreadsheet or change site settings.
3. Delete `SETUP_CODE` in Render (**Environment**) once the first admin exists.

**4. Refresh from the spreadsheet**

Open **Staff → Teams** and press **Refresh Data from tournament spreadsheet**. The result shows how many teams and players were updated, added or removed, plus anything in the spreadsheet that needs fixing (duplicate Game IDs, phone numbers in the Discord column, and so on). Every open public page updates by itself a moment later.

How a refresh works:
- Players are matched by **Game ID** first, then by name, so a player keeps their record (and photo) when they change name or team. Nothing is duplicated.
- Players no longer in the spreadsheet are removed from their team's roster. A team no longer in the spreadsheet is hidden from the site, unless it is in a stage that has started: then it is kept and a note says so. If a refresh would remove more than half of the teams, it asks for confirmation first.
- Team names on the site are kept (for example "SAO" for "GF(SAO)"). New teams are added with the name from the spreadsheet; add their logo on the Teams page.
- Game IDs and Discord usernames are shown to staff only, never on the public site.
- The refresh is refused while the live draw is running.

**The GitHub Pages copy** keeps working but does not change when you refresh: it only shows `static-site/state.json`. Once the Render site is live, share its address instead, and you can turn GitHub Pages off in **Settings → Pages**.

### GitHub Pages site with an Admin page (no server)

This is how the tournament site runs today: free, on GitHub Pages. It has no server, so GitHub does the admin work:

- **Visitors** see the whole site with no sign-in.
- **Moderators** press **Admin sign in** (header or footer) and sign in with the username and password the site owner gave them.
- **Refresh Data from tournament spreadsheet** starts the GitHub Actions job `.github/workflows/sheet-sync.yml`. It reads the `Tournament Teams` tab with the Google key kept in the repository's secrets, updates the teams in `static-site/state.json`, and republishes the site. The page shows each step and the result (teams updated, players added, updated and removed, who ran it, things to fix in the sheet). Visitors see the changes after about 2 minutes.
- **Team logos**: click a logo on the Admin page to replace it (job `team-logo.yml`). It appears after about 2 minutes.
- Players are matched by Game ID, but the repository is public, so Game IDs and Discord usernames are never saved in it: only a keyed fingerprint of each Game ID is kept (`sheet-sync/players.json`), which can't be turned back into the ID. Look them up in the spreadsheet itself.
- The refresh changes teams only. The bracket is left as it is; if teams were added or removed, the result says so and the draw should be redone.

**How the logins work.** There is no server to check passwords, so each login holds a copy of one GitHub token, encrypted with that login's password (`static-site/admin-logins.json`, made by `scripts/make-logins.js`; PBKDF2 with 1,000,000 rounds, then AES-256-GCM). Only the right password unlocks it, in the browser. The token has one permission, **Actions: Read and write**, so it can only start this repository's jobs (refresh, logo); it cannot change the site's files or code. Use random passwords of at least 8 characters (not names, words or dates), since the encrypted file is public. To take a login away, remove it from `ADMIN_LOGINS` and run "Set up admin logins" again; if you think a password leaked, also create a new token (step 4) and delete the old one on GitHub.

**One-time setup** (needs an admin of this repository)

1. **Google (free):** follow step 1 of section 4a below (enable the Google Sheets API, create a service account, download its JSON key, share the spreadsheet with the service account's email as Viewer).
2. **Workflow permissions:** **Settings → Actions → General → Workflow permissions**: choose **Read and write permissions** and save. (In an organization, the organization's own Actions settings may need to allow it too.)
3. **Site token:** on GitHub, **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Name: `site-admin`. Resource owner: the owner of this repository. Expiration: after the tournament. Repository access: **Only select repositories** → this repository. Permissions → Repository: **Actions: Read and write** (nothing else). Generate and copy it. If the organization requires approval for fine-grained tokens, an owner approves it under the organization's **Settings → Personal access tokens → Pending requests**.
4. **Repository secrets:** **Settings → Secrets and variables → Actions → New repository secret**, four times:
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: everything in the downloaded `.json` key file.
   - `SHEET_ID`: the long ID in the spreadsheet's address, between `/d/` and `/edit`.
   - `ADMIN_TOKEN`: the token from step 3.
   - `ADMIN_LOGINS`: the moderator logins, one per line, `username password` (for example `DFMENA1 k7Qm2xRp`).
5. **Create the logins:** **Actions → Set up admin logins → Run workflow**. After about 2 minutes, the logins work on the site. Run it again whenever you change `ADMIN_LOGINS` or `ADMIN_TOKEN`.
6. Sign in on the site and press **Refresh Data from tournament spreadsheet**.

You can also start a refresh without the site: **Actions → Refresh teams from the spreadsheet → Run workflow**.

### View-only copy on GitHub Pages

GitHub Pages can host the view-only version: brackets, schedule, teams, rules and the draw page, with no staff sign-in, live updates or registration.

1. Push this project to a public GitHub repository, with `main` as the branch.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Each push to `main` rebuilds the site and publishes it (see `.github/workflows/pages.yml`). It appears at `https://<user>.github.io/<repo>/`.

The data it shows is `static-site/state.json`. To change teams, results or text, edit that file and push. See `static-site/README.md`.
To let a friend push changes, add them in **Settings → Collaborators**.

### Backups

- **Staff → Backup & reset → Download backup** saves settings, rules, teams and brackets as one file. Restore it from the same page.
- That file does **not** include images (logos, player photos) or staff accounts. To keep everything, also copy the whole `DATA_DIR` folder, especially `uploads`.

---

## 5. Project layout

| Path | What's inside |
| --- | --- |
| `server/` | Express server: API, sign-in, live updates, draw, demo data |
| `server/sheets.js`, `server/sync-run.js` | Read the Tournament Teams tab and apply a refresh (server and GitHub). Tests: `npm run test:sheets` |
| `scripts/` | Jobs run by GitHub Actions for the GitHub Pages site: `sheet-sync.js` (refresh), `set-logo.js` (logo), `make-logins.js` (moderator logins) |
| `src/pages/GitHubAdmin.jsx`, `src/lib/github.js` | Admin page of the GitHub Pages site (username and password sign-in, refresh, logos) |
| `shared/engine.js` | Bracket engine: single and double elimination, groups, Swiss, standings, tiebreakers. Tests: `npm run test:engine` |
| `src/pages/` | Public pages |
| `src/staff/` | Staff area (moderators and admins) |
| `src/lib/ar.js` | Arabic translations. English text is the key. |
| `public/brand/` | Built-in tournament logo, key art and Delta ticket art |
| `static-site/` | Data and draw page for the view-only copy (GitHub Pages) |

---

## Credits

- Arabic headline font: **MT Nitro Display** by MTTypeFoundry (<https://t.me/MTtypefoundry>), free for personal and commercial use, via [arfonts.net](https://www.arfonts.net/mt-nitro-font).
- Latin font: **Chakra Petch** by Cadson Demak. Arabic body font: **Changa** by Eduardo Tunni. Both are under the SIL Open Font License.
- Delta Force is a trademark of its owners. This is a community tournament site and is not affiliated with them.
