# koru-api: how it fits together

Koru's own backend, running on Koru's own Cloudflare account (`a32ecee0…`).
It shares nothing with ClipPilot.

## Where each piece of data lives: the source of truth

| Data | Source of truth | Why there |
|---|---|---|
| **Messages** (text, replies, reactions, edits, deletes, pins), read receipts, last-seen | **The conversation's own Durable Object** (`Conversation`, one per crew or DM), in its built-in SQLite database. | Chat needs one place that orders messages and pushes them to live connections immediately. One object per conversation does both, and conversations never slow each other down. |
| People, sign-in sessions, crews and DMs, who's in them and their role, invites, blocks, reports, notifications, upload records, audit log | **D1** (`koru` / `koru-dev`): one SQL database shared by every part of Koru. | These are lists that many screens and future apps (Studio) query and join. That's what a SQL database is for. |
| Uploaded files (avatars, banners, chat pictures, GIFs, voice notes) | **R2** (`koru-media` / `koru-media-dev`), key `m/<id>`. D1 `media` keeps who uploaded what. | Cheap file storage with no download fees. Files are served through Cloudflare's edge cache. |
| Account sync (library, history, read marks, ratings, notes, shelves, stats, streaks, look) | **Durable Object `Vault`**, one per person, one file per device. | Per-person and written as a whole. Koru merges the device files. |
| Read-together positions, typing, who's online | **Memory only**, on the live connection. Never saved. | It changes several times a second and is worthless a minute later. Saving it is what made the old server write so much. |
| Offline chapter downloads, reading data before sign-in | **The device**, as before. | Unchanged. The backend never stores manga pages. |

**Durability of messages:**
- A message is written to the conversation's SQLite before it's broadcast. Durable Objects hold outgoing messages until earlier writes are confirmed on disk (the "output gate"), so nobody sees a message that could later disappear.
- The app retries a send with the same `nonce`, and the server stores a `(user, nonce)` pair only once, so retries can't duplicate a message.
- A reconnecting app asks for `since <last id>` and pages through `more`.

**Point-in-time recovery** (from Cloudflare's docs):
- SQLite Durable Objects: any point in the last 30 days.
- D1 Time Travel: 7 days on the Free plan, 30 days on Paid.
- On top of that, `scripts/` contains a full export/restore that's checked field by field.

## How the pieces talk

```
app ──HTTPS /v1/... (Authorization: Bearer <session>)──► Worker
     Worker: checks the session in D1 → checks membership/role in D1 → answers from D1 / R2 / Vault,
             or calls the conversation object (forwarding a message, reporting a message, membership changes)

app ──POST /v1/ws-ticket {device}──► Worker → 60-second ticket signed with TICKET_SECRET (person + device)
app ──WebSocket, subprotocols ["koru.v1", "ticket.<ticket>"]──► Worker
     Worker: checks the ticket → loads the conversation + members from D1 → refuses non-members
             → hands the socket to that conversation's object, together with the member list
Conversation object: stores/broadcasts messages; only sends to current members; closes removed people
Worker ──(membership, role or name changes)──► Conversation.setMembers(...)  so live connections update at once
```

- The Worker is the only thing that reads D1. Conversation objects get the member list pushed to them, so the chat path never waits on D1 per message.
- R2 is reached only through the Worker. Uploads are checked for size, type and file signature (`sniff`), limited to 60 an hour per person, and recorded in D1.

## Sign-in and sessions

- **Identity:** a person's id is their **GitHub user id**, the same as on the old server. A person is one account across PC, phone, and later Studio.
- **Sign-in:** GitHub device flow. The GitHub token is used once to read the GitHub profile and then dropped. Koru issues its own 40-character token, and only its SHA-256 is stored.
- **Expiry:** after 30 days unused, and after 180 days whatever happens. `last` is refreshed at most hourly.
- **Rotation:** `POST /v1/auth/rotate` swaps the token, and the old one stops working at once.
- **Revocation:** sign out, sign out a single device (`DELETE /v1/me/sessions/<id>`), or sign out every other device.
- **WebSockets** never carry the session token. They use a 60-second ticket bound to the person and the device, sent as a subprotocol, so it isn't in any URL or log.
- **Old sessions are not migrated.** Everyone signs in once on the new server.
- **Secrets** (`TICKET_SECRET`, `TEST_LOGIN_KEY` on the test server only, `GIPHY_KEY`, later RealtimeKit keys) live only in Cloudflare secrets and in `%USERPROFILE%\.koru-secrets\` on this PC. Never in the repo, the app or chat.

## Koru Studio later, without a rewrite

- **Same sign-in, same person:** signing in to Studio with the same GitHub account gives the same `users.id`. Studio sees the Reader profile, crews and history with nothing to link.
- **Roles:** `users.roles` (space-separated) gets values such as `creator`, `editor`, `admin`. Checks are the same `isAdmin`-style helpers.
- **Routes:** Studio adds its own `/v1/studio/...` routes to the same Worker, or a second Worker bound to the same D1, R2 and Vault. New D1 tables (creators, series, episodes, submissions, reviews, contracts) arrive as new migration files (`0002_...sql`). Existing tables don't change.
- **Files:** Studio uploads use their own R2 prefix (e.g. `studio/…`) with their own size and type rules.
- **Messaging:** people who are friends can DM (`src/friends.js`, table `friends`, `/v1/people`, `/v1/friends/...`); each pair has one Conversation of kind `dm`. It closes (read only, no presence) when they stop being friends or one blocks the other. Crews are for groups; being in one doesn't make people friends, except crews moved from the old server (migration 0008 and `/v1/admin/import/friends`).
- **Money and admin** go in separate, staff-only route groups, never in the public app.

## Koru Studio, first part (test server only)

- **Routes:** `src/studio.js`, all under `/v1/studio/`. **Tables:** `migrations/0002_studio.sql`. **Pages:** `../studio/` (plain HTML and JavaScript).
- **Files:** R2 `studio/<id>`. Unlike `m/<id>`, they open only with a sign-in, for the owner and Koru staff.
- **Staff:** `users.roles` has `reviewer`, `rights`, `legal` or `admin`. No public route gives a role.
- **What it can't do, on purpose:** publish a work, sign a contract, handle money, or accept a creator under 18.
- **Accepting a work** needs a documented ownership, publishing, distribution, hosting and display right that hasn't expired or been disputed.
- **Not reachable from Studio:** a Reader's library, history, sync files or chats.

Presence (`Conversation.presenceSoon`) is gathered up and sent once for many joins and leaves, because sending the whole
member list for each one made Cloudflare cut connections in a crew of 200.

## Tests

| Command | What it does |
|---|---|
| `node test/run.mjs` | Chat, sync, sign-in and load, on this PC (`--remote <test url>` for Cloudflare) |
| `node test/studio.mjs` | Studio's routes and permissions (same `--remote`) |
| `node ../studio/test/ui.mjs` | Studio's pages in a headless browser with no window, on this PC |

## Environments

| | Test (`--env dev`) | Live |
|---|---|---|
| Worker | `koru-api-dev.koru-app.workers.dev` | `koru-api.koru-app.workers.dev` (not deployed yet) |
| D1 | `koru-dev` | `koru` (not created yet) |
| R2 | `koru-media-dev` | `koru-media` (not created yet) |
| Test sign-in `/v1/test/login` | on (`ENVIRONMENT=dev` plus the `TEST_LOGIN_KEY` secret) | **off**, always answers 404 |

## Added 30 November 2026 (local and tests only; not on the Cloudflare test server yet)

- **Counting** (`src/stats.js`, migration 0004): `POST /v1/catalogue/count` takes a chapter and nothing about the person. One network counts once per chapter per UTC day, using a one-way code made with a random text that lives for that day; codes and text are deleted when the next day starts. Only daily totals are kept. `GET /v1/studio/dashboard?days=` gives a creator their own works only. Known limits: one home or office counts as one reader, and someone with many addresses can add views.
- **Formats** (migration 0005): `series.layout` holds the named format or `own:Name`; the older `format` column keeps how it's read (manga = pages, manhwa = scroll).
- **Linked account:** `GET /v1/studio/account` says which devices save to the account and which kinds of things, never their contents.
- **Pages:** `/v1/studio/series/<id>/files/<id>/remove|move` and `/chapters/<id>/clear`. A page that was in an accepted submission is kept, so readers keep the approved version.
- Tests: `node test/stats.mjs`, `test/studio.mjs`, `test/publish.mjs`.

## Added 1 December 2026 (test server only)

- **Counting readers** (`src/stats.js`): the Reader sends a random code that changes every day, never an account. Only daily totals are kept.
- **Koru team pages** (`src/team.js`, `/v1/studio/staff/...`): overview, creators and their progress, dashboards, members. Never anyone's library, history or chats.
- **Team ID sign-in** (`src/ids.js`, migration 0006), for the Koru team only:
  - `POST /v1/auth/team` signs in with a Team ID alone. First use makes the account (numbers from 900,000,000,000 up, username `koru_xxxxxxxx`); later uses open the same one, in Reader and Studio.
  - `POST /v1/studio/team/join` adds a Team ID to an account that's already signed in; `POST /v1/studio/team/change` swaps your own.
  - A lead makes, replaces and takes back IDs (`/v1/studio/staff/team/ids`). Taking one back ends the sessions made with it (`sessions.via = 'team'`) and the roles; the account's data stays for if it's given back. IDs can't hold `lead` or `admin`, and a lead can't make a way in to a GitHub account or to another lead's.
  - Only a hash is kept. 78 random bits, 7 days to first use, 20 wrong tries per network per hour.
  - A lead has seen the IDs they make, and can replace a member's, so they could sign in as that member. The member can change theirs; replacing signs the member out, notifies them and is in the audit log.
- **Reader**: a Team ID signs in to this server (with chat tickets); everybody else stays on the old one. That's not the production move: it's opt-in and only for the team.
- **Own works**: a lead may review, check the rights of and publish their own work (the owner's choice). Others can't. It's in the audit log as `studio.own.*`.
- **Koru source in the released Reader** (Koru 1.7.0, Android, 1 December): the public app reads `/v1/catalogue` from this test server. Test works must be paused before readers see them.
- **Creator pages, likes, subscribers** (`src/fans.js`, `src/profile.js`, migration 0009): `GET /v1/catalogue/creators/<public id>`, `POST /v1/catalogue/like|subscribe|mine` with a random code kept on one device (only a hash of it is stored, no account, no address). One network can add 8 a day to one target, 80 in all. Series from other sources are liked under a hash of their name. A creator's bio, links and picture are shown only as the team last checked them (`/studio/profile/show`, `/staff/creators/:id/profile`).
- **Deleting for good** (`src/cleanup.js`): leads only; test accounts and the lead's own works, never something readers can see (`/staff/works/:id/delete`, `/staff/creators/:id/delete`, `/staff/test/clear`).
- Tests: `test/ids.mjs` (45). Running it with `--remote` locks this network out of Team ID sign-in for the rest of the hour (`DELETE FROM team_tries` on the test database clears it).
