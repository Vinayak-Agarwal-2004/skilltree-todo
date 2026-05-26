# Skilltree Todo

A todo app where tasks form prerequisite DAGs — like a video game skill tree. Tasks stay locked until their prerequisites are completed, and uncompleting a task cascades down to all dependents.

![Node.js](https://img.shields.io/badge/Node.js-20%2B-green) ![SQLite](https://img.shields.io/badge/SQLite-via%20better--sqlite3-blue) ![No build step](https://img.shields.io/badge/frontend-vanilla%20JS-orange)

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

Requires Node.js 20+. No build step — the frontend is plain HTML/CSS/JS.

## Features

- **Multiple trees** — organize tasks into separate skill trees
- **Prerequisite DAG** — link tasks so they lock until dependencies are done
- **Completion gating** — can't complete a task until all prereqs are finished
- **Cascade uncomplete** — unchecking a task resets all its dependents
- **Cycle detection** — prevents circular dependencies
- **SVG visualization** — layered graph layout with animated edges and node states
- **All-trees view** — see every tree on a single canvas at `/all`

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
