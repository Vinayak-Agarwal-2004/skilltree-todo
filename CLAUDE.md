# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm start` — run the Express server (defaults to port 3000; override with `PORT`).
- `npm test` — run the full Node test suite (`node --test tests/*.test.js`).
- Single file: `node --test tests/tasks.test.js`. Single test: `node --test --test-name-pattern '<regex>' tests/tasks.test.js`.

There is no lint/format step and no build step — the frontend is plain HTML/CSS/JS served statically.

## Architecture

A small Express + better-sqlite3 app that models skill-tree-style todo lists where tasks have prerequisite DAGs.

**Data model (`db.js`)** — three SQLite tables: `trees`, `tasks` (FK → tree, `ON DELETE CASCADE`), and `prerequisites` (composite-PK edge table, both columns FK → tasks with cascade). WAL mode and `foreign_keys = ON` are enabled on every connection. Schema is created idempotently on `open()`, so passing `:memory:` gives a fresh DB — tests rely on this.

**Server composition (`server.js`)** — `createApp(db)` builds the app from an injected DB handle and is exported separately from the listen call. Tests build their own app over `:memory:`; production uses `open()` with the default file path. All routes mount under `/api/...`; there is a final error middleware that turns thrown errors with a `.status` into JSON responses.

**Route layout (`routes/`)**:
- `trees.js` — list/create/delete trees.
- `tasks.js` — list tasks+edges for a tree, create a task (optionally with `prereq_ids`), `PATCH` (title/description/completed), delete. PATCH wraps mutations in a single `db.transaction` and re-throws `setCompleted` failures as `{ status: 409 }`.
- `prereqs.js` — add/remove a single prerequisite edge between two tasks.

**Business-logic helpers (`lib/`)** — kept separate from routes so they can be unit-tested directly:
- `cycles.js#wouldCreateCycle(edges, taskId, prereqId)` — pure function over an edges array; walks dependents forward from `taskId` to see if `prereqId` is reachable. Routes load `edgesForTree` then call this before inserting.
- `completion.js#setCompleted(db, id, value)` — enforces two invariants: completing requires **all** prereqs already completed (returns `{ ok: false, reason: 'prereq_incomplete' }` otherwise); uncompleting **cascades** to every transitive dependent via BFS, all inside one transaction. Returns the list of changed ids.

**Cross-tree guard** — both task creation with `prereq_ids` and `POST /api/tasks/:id/prereqs` reject edges that cross trees (`409 cross_tree` / `prereq_wrong_tree`). Keep this when adding new edge-creating endpoints.

**Frontend (`public/`)** — two static pages served by Express: `index.html` (+ `list.js`) for the tree list, and `tree.html` (+ `tree.js`) for the per-tree canvas. `server.js` has a `GET /tree/:id` route that re-serves `tree.html` so deep links work. `tree.js` does its own layered DAG layout in `computeLayout()` (depth = longest prereq chain, x-position = average of parents) and renders to inline SVG; there is no framework or build step.

**Tests (`tests/`)** — `node:test`. The pattern is established in `tests/trees.test.js`: `makeApp()` opens an in-memory DB and constructs the app; `req(app, method, url, body)` spins up a real `app.listen(0)` per request and `fetch`es it. Other test files re-import these helpers from `trees.test.js` — keep them exported there.
