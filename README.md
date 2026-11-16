# Skilltree Todo

A todo app where tasks form prerequisite DAGs — like a video game skill tree. Tasks stay locked until their prerequisites are completed, and uncompleting a task cascades down to all dependents.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-green) ![SQLite](https://img.shields.io/badge/SQLite-via%20better--sqlite3-blue) ![No build step](https://img.shields.io/badge/frontend-vanilla%20JS-orange)

## Quick Start

```bash
./setup.sh
```

This installs dependencies and starts the server. Open **http://localhost:3000** in your browser.

## Manual Setup

```bash
npm install
npm start
```

Requires Node.js 22+. No build step — the frontend is plain HTML/CSS/JS.

## Features

- **Multiple trees** — organize tasks into separate skill trees
- **Prerequisite DAG** — link tasks so they lock until dependencies are done
- **Completion gating** — can't complete a task until all prereqs and all of its subtasks are finished
- **Subtasks** — break a task into a checklist
- **Cascade uncomplete** — unchecking a task resets all its dependents
- **Cycle detection** — prevents circular dependencies
- **SVG visualization** — layered graph layout with animated edges and node states
- **All-trees view** — see every tree on a single canvas at `/all`
- **Daily videos** — paste YouTube playlist links and get a ~2-hour watch set each day at `/videos`, marking videos watched as you go

## Daily Videos (yt-dlp)

The `/videos` page auto-parses playlist details (name, video count, average length) by shelling out to [`yt-dlp`](https://github.com/yt-dlp/yt-dlp). Install it once. A virtualenv keeps it isolated from system Python (and avoids Debian/Raspberry Pi's PEP 668 block):

```bash
python3 -m venv .venv
./.venv/bin/pip install -U yt-dlp
# Update later with:  ./.venv/bin/pip install -U yt-dlp
```

The server runs `yt-dlp` from your `PATH` by default. Since a venv binary isn't on `PATH` unless activated, either set **`YTDLP_BIN`** to the venv binary or symlink it onto your `PATH`:

```bash
# Option A — point the server straight at the venv (works for systemd too):
YTDLP_BIN="$(pwd)/.venv/bin/yt-dlp" npm start

# Option B — put it on PATH once:
ln -sf "$(pwd)/.venv/bin/yt-dlp" ~/.local/bin/yt-dlp
```

(A system/`pipx` install, or the standalone binary, work just as well — set `YTDLP_BIN` to wherever it lives.) If `yt-dlp` can't be found, adding a playlist returns a clear error.

Each day a fresh set is assembled to land as close to **2 hours** as possible. Each playlist has a **type**: **Random** (any unwatched video may be picked) or **Courses** (videos are followed strictly in order — only the next unwatched one is eligible). An optional **due date** pulls a playlist's videos in sooner as the deadline nears or passes. Videos are marked watched only when you check them off (in today's set *or* from a playlist's video list in the side panel), and watched videos drop out of future sets; use **Reshuffle** to regenerate the day. Add playlists from the side panel; per-playlist **Settings** (type, due date, sync, delete) live behind a popup.

## Running as a service

The app is deployed on the Ubuntu box at `/srv/media/apps/skilltree-todo` and runs under
systemd, so it starts at boot with no login required.

```bash
sudo systemctl status skilltree          # is it up
sudo systemctl restart skilltree         # after a code change
journalctl -u skilltree -f               # live logs
```

Reachable on the LAN at `http://192.168.29.221:3000`. Note there is **no
authentication** and `ufw` is inactive, so the router is the only boundary —
anything that can reach the port can read and change everything. Two things
narrow that:

- Compressed request bodies are refused with `415` (`express.json({ inflate: false })`),
  so unauthenticated input never reaches Node's zlib/Brotli decoders. The UI never
  compresses its requests, so nothing is lost.
- `HOST` restricts the listener, e.g. `Environment=HOST=127.0.0.1` in the unit if
  the app is only ever reached through a reverse proxy or tunnel on the same box.

`deploy/` holds the canonical copies of the three unit files; edit them there and copy
into `/etc/systemd/system/` followed by `systemctl daemon-reload`.

| Unit | Role |
|---|---|
| `skilltree.service` | The server. `Restart=always`, `RequiresMountsFor=/srv/media` so it never starts without the HDD. |
| `skilltree-backup.service` | Oneshot DB snapshot + rotation. |
| `skilltree-backup.timer` | Runs the above daily, `Persistent=true` so a missed run catches up. |

**Backups live on the SSD** at `/home/devi/backups/skilltree` (via `BACKUP_DIR`), not
beside the database, so losing the HDD does not take the backups with it. The newest 14
are kept — override with `BACKUP_KEEP`. Restore with `npm run restore` (no argument lists
what is available); it refuses to overwrite a live database unless you stop the service
first.

The server traps `SIGTERM` to checkpoint the WAL and close SQLite cleanly, so
`systemctl restart` is safe and the `-wal` file does not grow without bound.

## Configuration

Everything is optional; set these in the environment (or as `Environment=` lines in
the unit file).

| Variable | Default | Used by | Meaning |
|---|---|---|---|
| `PORT` | `3000` | server, restore | Listen port. `restore` probes it to detect a running server. |
| `HOST` | all interfaces | server | Address to bind, e.g. `127.0.0.1`. |
| `NODE_ENV` | — | server | `production` turns on 1-hour caching of static files. |
| `YTDLP_BIN` | `yt-dlp` on `PATH` | server | Path to the `yt-dlp` binary. |
| `BACKUP_DIR` | `data/backups` | backup, restore | Where snapshots are written and read. |
| `BACKUP_KEEP` | `14` | backup | How many snapshots to keep. |

## Node States

| State | Meaning |
|-------|---------|
| Pulsing cyan outline | **Available** — all prereqs done, ready to complete |
| Gold filled | **Completed** |
| Dim gray | **Locked** — waiting on prerequisites |

## API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/trees` | List all trees |
| POST | `/api/trees` | Create a tree |
| DELETE | `/api/trees/:id` | Delete a tree and all its tasks |
| GET | `/api/trees/:id/tasks` | Get tasks and edges for a tree |
| POST | `/api/trees/:id/tasks` | Create a task (optionally with `prereq_ids`) |
| PATCH | `/api/tasks/:id` | Update title, description, or completed |
| DELETE | `/api/tasks/:id` | Delete a task |
| POST | `/api/tasks/:id/prereqs` | Add a prerequisite edge |
| DELETE | `/api/tasks/:id/prereqs/:prereqId` | Remove a prerequisite edge |
| POST | `/api/tasks/:id/subtasks` | Add a subtask to a task |
| PATCH | `/api/subtasks/:id` | Update a subtask's `title` or `completed` |
| DELETE | `/api/subtasks/:id` | Delete a subtask |
| GET | `/api/playlists` | List playlists with derived counts and average length |
| POST | `/api/playlists` | Add a playlist by `url` (optional `type`, `due_date`) |
| PATCH | `/api/playlists/:id` | Edit `name` / `type` / `due_date` |
| POST | `/api/playlists/:id/sync` | Re-fetch a playlist, preserving watched flags |
| GET | `/api/playlists/:id/videos` | List a playlist's videos |
| DELETE | `/api/playlists/:id` | Delete a playlist and its videos |
| GET | `/api/daily` | Today's locked ~2-hour set (generated on first load) |
| POST | `/api/daily/reshuffle` | Regenerate today's set |
| PATCH | `/api/videos/:id` | Mark a video `watched` true/false |

Errors are JSON: `{ "error": "<code>" }` with a 4xx/5xx status, including for
unknown `/api` paths. Ids in request bodies (`prereq_id`, `prereq_ids`) must be
JSON integers.

## Tests

```bash
npm test
```

Uses `node:test` with in-memory SQLite — no external services needed.

## Tech Stack

- **Server:** Express 5
- **Database:** SQLite (file-backed via better-sqlite3, WAL mode)
- **Frontend:** Vanilla JS + inline SVG, no framework or bundler
- **Font:** Press Start 2P (loaded from Google Fonts)
