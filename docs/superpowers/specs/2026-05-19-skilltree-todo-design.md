# Skill-Tree Todo App — Design

A todo web app where tasks form a directed acyclic prerequisite graph ("skill tree"). A task cannot be completed until all of its prerequisites are completed. Users maintain multiple independent trees and navigate from a list view into a single tree view.

## Goals

- Capture tasks that depend on other tasks finishing first.
- Allow multiple independent trees (each tree is its own DAG).
- Visualize a tree clearly enough to see at a glance what is locked, available, and done.
- Persist data on a local server with a simple database.

## Non-goals

- Multi-user accounts, sharing, or auth.
- Mobile-first design (desktop browser is the target).
- Drag-to-rearrange or manual layout.
- Game-style visual theming (stone textures, gold glow). Functional dark mode only.

## Stack

- **Server:** Node.js + Express.
- **Database:** SQLite via `better-sqlite3` (synchronous, file-backed, zero-config).
- **Frontend:** Vanilla JS, no framework. SVG for the tree canvas so nodes and edges share one coordinate space.
- **Static serving:** Express serves `public/` directly.

## Project layout

```
skilltree-todo/
  server.js              Express app, route wiring
  db.js                  SQLite connection + prepared statements
  package.json
  data/
    skilltree.db         created on first run
  public/
    index.html           tree list page
    tree.html            single-tree view
    app.css              shared styles
    list.js              tree list page logic
    tree.js              tree view: fetch, layout, render, interactions
```

## Data model

Three tables in SQLite:

```sql
CREATE TABLE trees (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE tasks (
  id          INTEGER PRIMARY KEY,
  tree_id     INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  completed   INTEGER NOT NULL DEFAULT 0,   -- 0 or 1
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE prerequisites (
  task_id        INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  prereq_task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, prereq_task_id)
);
```

A task is a **root** if it has no rows where `task_id = its id` in `prerequisites`. A tree may have multiple roots. Foreign keys are enabled with `PRAGMA foreign_keys = ON` so cascades work.

## Server rules

These invariants are enforced server-side; the UI mirrors them but is not the source of truth.

1. **Completion gate.** `PATCH /api/tasks/:id` with `completed: true` returns 409 if any prerequisite of the task is not completed.
2. **Uncomplete cascade.** Setting `completed: false` on a task also sets `completed = false` on every transitive dependent (any task that has this task in its prerequisite ancestry). Done in a single transaction.
3. **Cycle prevention.** When adding a prerequisite edge `task -> prereq`, reject (409) if `prereq` is reachable from `task` through existing prerequisite edges. Implemented as a BFS from `prereq` up through `prerequisites` looking for `task`.
4. **Delete unlinks, never cascades into siblings.** Deleting a task removes its rows from `tasks` and `prerequisites` (both directions, via FK cascade). Dependent tasks survive minus that one prerequisite link. If a dependent thereby ends up with zero prerequisites, it becomes a root — that is acceptable.

## HTTP API

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/trees` | — | `[{id, name, created_at}]` |
| POST | `/api/trees` | `{name}` | `{id, name, created_at}` |
| DELETE | `/api/trees/:id` | — | `204` |
| GET | `/api/trees/:id/tasks` | — | `{tasks: [...], edges: [{from, to}]}` where `edges[i].from` is the prerequisite and `to` is the dependent |
| POST | `/api/trees/:id/tasks` | `{title, description?, prereq_ids?: number[]}` | created task object |
| PATCH | `/api/tasks/:id` | `{title?, description?, completed?}` | updated task object |
| DELETE | `/api/tasks/:id` | — | `204` |
| POST | `/api/tasks/:id/prereqs` | `{prereq_id}` | `204`, or `409` on cycle / cross-tree link |
| DELETE | `/api/tasks/:id/prereqs/:prereqId` | — | `204` |

Cross-tree prerequisite links are rejected (`prereq_id` must belong to the same tree as the task).

## Page routes

- `GET /` → serves `public/index.html` (tree list).
- `GET /tree/:id` → serves `public/tree.html`. The page reads the id from the URL and fetches `/api/trees/:id/tasks`.

## Tree list page

A vertical list of tree names. Top of page: a single text input + "Create tree" button. Each list row links to `/tree/:id` and has a small delete button (with `confirm()`). Empty state: "No trees yet. Create one above."

## Tree view page

### Initial render

1. Fetch tasks and edges.
2. Compute layout (see below).
3. Render SVG with edges drawn first, then nodes on top.
4. Right side: a collapsed detail panel that opens when a node is selected.

### Layout algorithm

Layered, bottom-up (roots at the bottom — matches the reference image's progression metaphor).

- For each task, compute `depth = 0` if it has no prerequisites, else `1 + max(depth of prereqs)`. Longest-path depth, computed by topological iteration.
- Group tasks by `depth` into rows.
- Within a row, sort by ascending `id` (insertion order) for deterministic layout.
- Y position: `canvas_height - (depth + 1) * row_spacing`.
- X position: spread the row evenly across canvas width.
- Edges drawn as quadratic Bezier curves between node centers (from prereq node up to dependent node).

No crossing minimization. For todo-sized graphs (tens of nodes) the simple ordering is acceptable.

### Node states (visual)

- **Completed:** filled accent color (e.g., `#4f9eff`).
- **Available:** outlined accent (all prereqs complete, this one not done yet).
- **Locked:** gray outline, reduced opacity. Some prereq is not done.

Edges are accent-colored when their source (prereq) is completed, gray otherwise.

### Interactions

- **"+ Add root" button** (top-left corner of canvas): prompts for title → POST a new task with no prereqs (a new root).
- **Click empty canvas:** closes the detail panel. Does not create a new task (creation is only via the button or "Add child").
- **Click node:** opens right-side detail panel for that task. Panel contents:
  - Title (editable, saves on blur)
  - Description (editable textarea, saves on blur)
  - Completed checkbox (disabled with tooltip "Prerequisites not complete" when locked)
  - "Add child" button → prompts for title, POSTs new task with this node as its sole prereq, re-renders, opens panel on the new node.
  - "Link prerequisite" button → puts the view into pick mode (cursor change, status bar message). Next node click in pick mode POSTs a new prereq edge from picked node to current node. Server may reject with 409 (cycle), which surfaces as an inline error in the panel.
  - "Delete" button (with `confirm()`).

## Error handling

- Server errors return JSON `{error: "message"}` with an appropriate status.
- Frontend surfaces errors in a small toast at the bottom-right that auto-dismisses after 4s.
- Locked-completion attempts and cycle attempts are the two expected 409 cases; both produce a clear toast.

## Out of scope (explicit)

- Search/filter inside a tree.
- Tags, due dates, priorities.
- Undo/redo.
- Importing/exporting trees.
- Drag-to-position.
- Multi-prerequisite creation in a single step (use "Link prerequisite" after creation instead).
