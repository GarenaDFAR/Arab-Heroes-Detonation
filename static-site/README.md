# static-site/

Files for the view-only copy of the site: the GitHub Pages site and the claude.ai preview.
`npm run build:artifact` copies everything in this folder (except this README) next to the build.

| File | What it is |
| --- | --- |
| `state.json` | The tournament data the copy shows: settings, announcement, rules, teams with their logos, stages and brackets. Edit it and push; the site updates by itself. Keep it valid JSON. |
| `draw/` | The standalone draw page. The site's Draw tab shows `draw/index.html?site=1` in a frame. |

The full site (staff sign-in, live score updates, registration) needs the Node server; see the main README.

Teams and rosters in `state.json` are updated by the spreadsheet refresh (Admin page → **Refresh Data from tournament spreadsheet**, or the "Refresh teams from the spreadsheet" workflow). Edits to team rosters made by hand are overwritten by the next refresh: change the spreadsheet instead. `../sheet-sync/` holds the refresh's bookkeeping (Game ID fingerprints, last result).
