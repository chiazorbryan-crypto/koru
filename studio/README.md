# Koru Studio (test version)

A Windows app for making and submitting comics. It uses the Reader's styles and themes (`../web`) and the test server (`../koru-api`).

| What | How |
|---|---|
| Open the test apps (Studio and a test Reader, both local and signed in) | double-click `Open test app.cmd`, or `npm run test-app` |
| Build the app and installer | `npm run dist` (in this folder), result in `dist/` |
| Test the pages in a headless browser | `node test/ui.mjs` |
| Test the pages inside the Windows app, off-screen | `node test/ui.mjs --app` |
| Test the Reader with creator pages and likes | `node test/reader.mjs` |
| Test Forge (add `--full` for 500 pages) | `node test/forge.mjs` |
| Open in a browser while developing | `node serve.mjs` |

- **Test apps:** everything is on this computer. The data is in `%APPDATA%\Koru Studio Test Server` (server), `Koru Studio Test` and `Koru Test Reader` (windows). Delete those folders to start again. Your own Koru isn't touched.
- **What's published from Studio** shows in the test Reader as the first source, Koru. It is in the public Koru for Android since 1.7.0.
- **Linked account:** the same GitHub account is the same Koru account in both apps. Looks sync both ways. Library, history and streaks are saved by the Reader; Studio sees only that they're saved, never what's in them.
- **Formats:** eight named ones (`formats.js`) and your own (`own:Name` on the server). Each is read as pages or as a scroll.
- **Dashboard:** counted by `../koru-api/src/stats.js`. Totals only.
- **Discord:** `../electron/discord.js` for both apps. Each has its own application id on discord.com/developers (`DISCORD_ID`).
- **Forge** (`forge/`): `core.js` (pages, layers, tiles, drawing, undo), `brush.js` (brushes, fill), `objects.js` (bubbles, text, effects, figures, panels), `store.js` (saving on this computer: IndexedDB `koru-forge`, backups, ZIP), `editor.js` and `tools.js`, `ui.js`, `home.js` (list, import, export, send to a chapter), `lab.js` (Test Lab, `#/create/lab`). Projects stay on this computer; nothing is uploaded until Send. Tests: `node test/forge.mjs [--app] [--full]`. The workspace is `workspace.js` (menu bar, commands, keyboard, two views), `docks.js` (the panels) and `ui.js` (small parts, tool settings); neutral grey on purpose.
- **Live**: Studio uses `https://koru-api.koru-app.workers.dev` (`ST.LIVE`). Tests use `?api=http://127.0.0.1:...` or `--test-api`. Updates: GitHub releases tagged `studio-vX.Y.Z` with `Koru-Studio-Setup-X.Y.Z.exe`, published with `--latest=false` so Koru Reader's own updates and `releases/latest` links stay on the Reader (`electron/updater.js`, `update.js`).
- **Safety** (`koru-api/src/limits.js`, `reports.js`, `test/safety.mjs`): storage per creator and altogether, uploads an hour, reports from readers with the team's Reports tab.
