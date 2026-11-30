# Koru Studio (test version)

A Windows app for making and submitting comics. It uses the Reader's styles and themes (`../web`) and the test server (`../koru-api`).

| What | How |
|---|---|
| Open the test apps (Studio and a test Reader, both local and signed in) | double-click `Open test app.cmd`, or `npm run test-app` |
| Build the app and installer | `npm run dist` (in this folder), result in `dist/` |
| Test the pages in a headless browser | `node test/ui.mjs` |
| Test the pages inside the Windows app, off-screen | `node test/ui.mjs --app` |
| Open in a browser while developing | `node serve.mjs` |

- **Test apps:** everything is on this computer. The data is in `%APPDATA%\Koru Studio Test Server` (server), `Koru Studio Test` and `Koru Test Reader` (windows). Delete those folders to start again. Your own Koru isn't touched.
- **What's published from Studio** shows in the test Reader as the first source, Koru. The normal Koru doesn't have that source switched on.
- **Linked account:** the same GitHub account is the same Koru account in both apps. Looks sync both ways. Library, history and streaks are saved by the Reader; Studio sees only that they're saved, never what's in them.
- **Formats:** eight named ones (`formats.js`) and your own (`own:Name` on the server). Each is read as pages or as a scroll.
- **Dashboard:** counted by `../koru-api/src/stats.js`. Totals only.
- **Discord:** `../electron/discord.js` for both apps. It needs Koru's application ids from discord.com/developers in `DISCORD_ID`; until then it stays off and says so.
