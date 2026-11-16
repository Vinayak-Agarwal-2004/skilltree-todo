# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm start` — run the Express server (defaults to port 3000 on all interfaces; override with `PORT` / `HOST`).
- `npm test` — run the full Node test suite (`node --test tests/*.test.js`).
- Single file: `node --test tests/tasks.test.js`. Single test: `node --test --test-name-pattern '<regex>' tests/tasks.test.js`.
- `npm run backup` / `npm run restore -- <filename-or-date>` — snapshot or restore the SQLite file (see Backups).

There is no lint/format step and no build step — the frontend is plain HTML/CSS/JS served statically. Requires Node 22+.

**This checkout is the live deployment.** `/srv/media/apps/skilltree-todo` is the systemd unit's `WorkingDirectory`, so `public/` edits are served immediately (with a 1-hour browser cache in production), while `server.js` / `routes/` / `lib/` / `node_modules` changes only take effect after `sudo systemctl restart skilltree`. `npm start` and the scripts open the real `data/skilltree.db`; to exercise the entry point without touching it, run from a copy of the tree or use `createApp(open(':memory:'))`.

## Architecture

A small Express 5 + better-sqlite3 app that models skill-tree-style todo lists where tasks have prerequisite DAGs, plus a daily YouTube watch-list feature that shares the same server and database.

**Data model (`db.js`)** — SQLite tables in two groups. Skill trees: `trees`, `tasks` (FK → tree, `ON DELETE CASCADE`), `prerequisites` (composite-PK edge table, both columns FK → tasks with cascade) and `subtasks` (FK → task, cascade). Videos: `playlists`, `videos` (FK → playlist, `youtube_id` unique) and `daily_picks` (one row per video per local date). WAL mode, `foreign_keys = ON`, `busy_timeout` and `synchronous = NORMAL` are set on every connection. Schema is created idempotently on `open()`, so passing `:memory:` gives a fresh DB — tests rely on this. `CREATE TABLE IF NOT EXISTS` never alters an existing table, so a new column on an existing table must also be added to the `MIGRATIONS` list (additive `ALTER TABLE ... ADD COLUMN`, applied by `ensureColumn`).

**Server composition (`server.js`)** — `createApp(db)` builds the app from an injected DB handle and is exported separately from the listen call. Tests build their own app over `:memory:`; production uses `open()` with the default file path. All routes mount under `/api/...`; unmatched `/api` paths get a JSON 404, and a final error middleware turns thrown errors with a `.status` into JSON responses. The `require.main` block also traps `SIGTERM`/`SIGINT` to checkpoint the WAL and close the DB, and exits non-zero on unhandled errors so systemd restarts it.

**No auth, so keep the input surface small** — the service is reachable by anything on the LAN/tailnet. `express.json({ inflate: false })` deliberately refuses compressed request bodies (415); do not re-enable inflation. Ids taken from a request **body** must be checked with `Number.isInteger` before use: SQLite silently coerces `"5"` to `5`, but the JS-side graph helpers compare with `===`, so a string id once bypassed the cycle check. (Ids from the URL go through `Number(req.params.id)`.)

**Route layout (`routes/`)**:
- `trees.js` — list/create/delete trees.
- `tasks.js` — list tasks+edges+subtasks for a tree, create a task (optionally with `prereq_ids`), `PATCH` (title/description/completed), delete. PATCH wraps mutations in a single `db.transaction`, re-throws `setCompleted` failures as `{ status: 409 }`, and returns `changed` (every id whose completion flipped) so the client can patch nodes without refetching.
- `prereqs.js` — add/remove a single prerequisite edge between two tasks.
- `subtasks.js` — create/patch/delete checklist items under a task.
- `videos.js` — playlists (add by URL, patch name/type/due date, sync, delete), a playlist's videos, the daily set (`GET /api/daily`, `POST /api/daily/reshuffle`) and marking a video watched. `makeRouter(db, { fetchPlaylist, rng, targetSeconds })` takes injectable dependencies so tests never spawn yt-dlp and can pin the random draw.

**Business-logic helpers (`lib/`)** — kept separate from routes so they can be unit-tested directly:
- `cycles.js#wouldCreateCycle(edges, taskId, prereqId)` — pure function over an edges array; walks dependents forward from `taskId` to see if `prereqId` is reachable. Routes load `edgesForTree` then call this before inserting.
- `completion.js#setCompleted(db, id, value)` — enforces the completion invariants: completing requires **all** prereqs already completed (`{ ok: false, reason: 'prereq_incomplete' }` otherwise) and **all** of the task's subtasks completed (`'subtask_incomplete'`); uncompleting **cascades** to every transitive dependent via BFS, all inside one transaction. Returns the list of changed ids.
- `daily-plan.js` — pure, rng-injectable selection of the day's videos: `videoWeight` (due-date urgency) and `selectDailyVideos` (weighted-random order, fill up to the ~2h target, allow one overshooting video only if it lands closer).
- `youtube.js` — `fetchPlaylist` shells out to yt-dlp (`YTDLP_BIN`, default `yt-dlp` on `PATH`) via `execFile` with a `--` end-of-options marker; `normalizePlaylistUrl` allows only http(s) YouTube hosts; `parsePlaylistJson` is the pure parsing half. Keep both guards if this is extended — the URL is user input passed to a subprocess.
- `backup-rotation.js#filesToPrune(names, keepN)` — pure helper deciding which snapshots to delete.

**Backups (`scripts/`)** — `backup.js` uses better-sqlite3's online backup API (safe while the server is running) to write `skilltree-YYYY-MM-DD-HHMM.db` into `BACKUP_DIR` and prunes to the newest `BACKUP_KEEP` (14). `restore.js` copies a snapshot over the live file and removes the `-wal`/`-shm` sidecars; it refuses to run while something is listening on `PORT` unless `--force`.

**Deployment (`deploy/`)** — canonical copies of the systemd units installed in `/etc/systemd/system/`: `skilltree.service` (the server, sandboxed, `RequiresMountsFor=/srv/media`), and `skilltree-backup.service` + `.timer` (daily snapshot to `/home/devi/backups/skilltree` on the SSD). Edit them here, copy them over, `systemctl daemon-reload`.

**Cross-tree guard** — both task creation with `prereq_ids` and `POST /api/tasks/:id/prereqs` reject edges that cross trees (`409 cross_tree` / `prereq_wrong_tree`). Keep this when adding new edge-creating endpoints.

**Frontend (`public/`)** — four static pages served by Express, one script each: `index.html` + `list.js` (tree list), `tree.html` + `tree.js` (per-tree canvas), `all.html` + `all.js` (every tree on one canvas) and `videos.html` + `videos.js` (daily videos). `server.js` has `GET /tree/:id`, `/all` and `/videos` routes that serve the matching HTML so deep links work. Shared across pages: `app.css`, `quotes.js`, and `ui.js` (`window.UI` modal dialogs replacing `prompt`/`confirm`, animation pausing in background tabs, and a toast on network failure). `tree.js` does its own layered DAG layout in `computeLayout()` (depth = longest prereq chain, x-position = average of parents) and renders to inline SVG; there is no framework or build step. The DOM is built with `createElement`/`textContent` throughout — there is no `innerHTML`, which is what keeps user-entered titles from being an XSS vector; keep it that way.

**Tests (`tests/`)** — `node:test`. The pattern is established in `tests/trees.test.js`: `makeApp()` opens an in-memory DB and constructs the app; `req(app, method, url, body)` spins up a real `app.listen(0)` per request and `fetch`es it. Other test files re-import these helpers from `trees.test.js` — keep them exported there. `req` always sends plain JSON; `tests/server.test.js` has a `raw()` helper for requests that need custom headers or bodies (compressed bodies, malformed JSON). `tests/videos.test.js` builds its own app around `routes/videos.js` with a stubbed `fetchPlaylist`.
