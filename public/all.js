const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('canvas');
const scrollEl = document.querySelector('.canvas-scroll');
const panel = document.getElementById('panel');

const ROW_H = 110;
const COL_W = 150;
const PAD = 60;
const HEADER_H = 56;
const TREE_GAP = 80;
const MIN_TREE_W = 240;

const state = {
  trees: [],
  tasks: [],
  edges: [],
  tasksById: new Map(),
  // Prereq ids keyed by task id, rebuilt with tasksById. stateOf() used to
  // filter every edge in every tree once per node.
  prereqsOf: new Map(),
  selectedId: null,
  pickMode: false,
};

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function reindex() {
  state.tasks = state.trees.flatMap(t => t.tasks);
  state.edges = state.trees.flatMap(t => t.edges);
  state.tasksById = new Map(state.tasks.map(t => [t.id, t]));
  state.prereqsOf = new Map();
  for (const e of state.edges) {
    if (!state.prereqsOf.has(e.to)) state.prereqsOf.set(e.to, []);
    state.prereqsOf.get(e.to).push(e.from);
  }
}

async function load() {
  const trees = await fetch('/api/trees').then(r => r.json());
  const data = await Promise.all(
    trees.map(t => fetch(`/api/trees/${t.id}/tasks`).then(r => r.json()))
  );
  state.trees = trees.map((t, i) => ({
    id: t.id,
    name: t.name,
    tasks: data[i].tasks,
    edges: data[i].edges,
  }));
  reindex();
  render();
}

// Every mutation here is scoped to a single tree, so refetching all of them
// (one request each) just to redraw one edit is wasted work. Falls back to a
// full load() if the tree somehow isn't on the page yet.
async function reloadTree(treeId) {
  const tree = state.trees.find(t => t.id === treeId);
  if (!tree) return load();
  const data = await fetch(`/api/trees/${treeId}/tasks`).then(r => r.json());
  tree.tasks = data.tasks;
  tree.edges = data.edges;
  reindex();
  render();
}

function layoutOneTree(tree, totalH) {
  const { tasks, edges } = tree;
  const prereqsOf = new Map();
  for (const e of edges) {
    if (!prereqsOf.has(e.to)) prereqsOf.set(e.to, []);
    prereqsOf.get(e.to).push(e.from);
  }
  const depths = new Map();
  function depthOf(id) {
    if (depths.has(id)) return depths.get(id);
    const ps = prereqsOf.get(id) || [];
    const d = ps.length === 0 ? 0 : 1 + Math.max(...ps.map(depthOf));
    depths.set(id, d);
    return d;
  }
  for (const t of tasks) depthOf(t.id);
  const rows = new Map();
  for (const t of tasks) {
    const d = depths.get(t.id);
    if (!rows.has(d)) rows.set(d, []);
    rows.get(d).push(t);
  }
  const maxDepth = rows.size === 0 ? 0 : Math.max(...rows.keys());
  const widestRow = rows.size === 0 ? 1 : Math.max(...[...rows.values()].map(r => r.length));
  const w = Math.max(MIN_TREE_W, widestRow * COL_W + 2 * PAD);
  const h = (maxDepth + 1) * ROW_H + 2 * PAD;
  return { prereqsOf, rows, maxDepth, w, h };
}

// Layout depends only on structure and viewport size, never on completion.
// Without this, ticking one checkbox re-laid-out every tree on the page.
let layoutCache = { key: null, value: null };

function layoutKey(viewW, viewH) {
  return state.trees
    .map(t => t.id + ':' + t.tasks.map(x => x.id).join(',') +
      ':' + t.edges.map(e => e.from + '>' + e.to).join(','))
    .join('|') + '#' + viewW + 'x' + viewH;
}

function computeMegaLayout() {
  const viewW = scrollEl.clientWidth;
  const viewH = scrollEl.clientHeight;
  const key = layoutKey(viewW, viewH);
  if (layoutCache.key === key) return layoutCache.value;

  const perTree = state.trees.map(t => ({ tree: t, ...layoutOneTree(t) }));
  const tallest = perTree.reduce((m, p) => Math.max(m, p.h), 0);
  const H = Math.max(viewH, HEADER_H + tallest);
  const naturalW = perTree.reduce((s, p) => s + p.w, 0) + TREE_GAP * Math.max(0, perTree.length - 1) + 2 * PAD;
  const W = Math.max(viewW, naturalW);
  const positions = new Map();
  const boxes = [];
  let xOffset = PAD;
  for (const p of perTree) {
    const sortedDepths = [...p.rows.keys()].sort((a, b) => a - b);
    const localPos = new Map();
    for (const d of sortedDepths) {
      const tasks = p.rows.get(d);
      const y = H - PAD - d * ROW_H;
      if (d === 0) {
        tasks.sort((a, b) => a.id - b.id);
      } else {
        const target = new Map();
        for (const t of tasks) {
          const ps = p.prereqsOf.get(t.id) || [];
          const xs = ps.map(pp => localPos.get(pp)?.x).filter(x => x != null);
          target.set(t.id, xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : p.w / 2);
        }
        tasks.sort((a, b) => {
          const ax = target.get(a.id), bx = target.get(b.id);
          return ax !== bx ? ax - bx : a.id - b.id;
        });
      }
      const step = p.w / (tasks.length + 1);
      tasks.forEach((t, i) => {
        const xLocal = (i + 1) * step;
        localPos.set(t.id, { x: xLocal, y });
        positions.set(t.id, { x: xOffset + xLocal, y });
      });
    }
    boxes.push({ tree: p.tree, x: xOffset, w: p.w, h: p.h });
    xOffset += p.w + TREE_GAP;
  }
  layoutCache = { key, value: { positions, boxes, W, H } };
  return layoutCache.value;
}

function stateOf(task) {
  if (task.completed) return 'completed';
  const prereqs = state.prereqsOf.get(task.id) || [];
  const allDone = prereqs.every(pid => state.tasksById.get(pid)?.completed);
  return allDone ? 'available' : 'locked';
}

function render() {
  const { scrollLeft, scrollTop } = scrollEl;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const { positions: pos, boxes, W, H } = computeMegaLayout();
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);

  for (const b of boxes) {
    const sep = document.createElementNS(SVG_NS, 'line');
    sep.setAttribute('class', 'tree-sep');
    sep.setAttribute('x1', b.x - TREE_GAP / 2);
    sep.setAttribute('x2', b.x - TREE_GAP / 2);
    sep.setAttribute('y1', HEADER_H - 12);
    sep.setAttribute('y2', H - PAD / 2);
    if (b !== boxes[0]) svg.appendChild(sep);

    const nameLink = document.createElementNS(SVG_NS, 'a');
    nameLink.setAttribute('href', `/tree/${b.tree.id}`);
    const nameText = document.createElementNS(SVG_NS, 'text');
    nameText.setAttribute('class', 'tree-label');
    nameText.setAttribute('x', b.x + b.w / 2);
    nameText.setAttribute('y', 26);
    nameText.textContent = b.tree.name;
    nameLink.appendChild(nameText);
    svg.appendChild(nameLink);

    const addText = document.createElementNS(SVG_NS, 'text');
    addText.setAttribute('class', 'tree-add');
    addText.setAttribute('x', b.x + b.w / 2);
    addText.setAttribute('y', 46);
    addText.textContent = '+ add root';
    addText.dataset.treeId = b.tree.id;
    svg.appendChild(addText);
  }

  for (const e of state.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${a.x} ${a.y} Q ${mx} ${(a.y + b.y) / 2} ${b.x} ${b.y}`);
    const sourceDone = state.tasksById.get(e.from)?.completed;
    path.setAttribute('class', 'edge' + (sourceDone ? ' active' : ''));
    svg.appendChild(path);
  }

  for (const t of state.tasks) {
    const p = pos.get(t.id);
    if (!p) continue;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'node ' + stateOf(t));
    g.setAttribute('transform', `translate(${p.x},${p.y})`);
    g.dataset.id = t.id;
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('r', '22');
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('y', '42');
    text.textContent = t.title;
    g.append(circle, text);
    svg.appendChild(g);
  }

  scrollEl.scrollLeft = scrollLeft;
  scrollEl.scrollTop = scrollTop;

  renderPanel();
}

function renderPanel() {
  panel.classList.toggle('pick-mode', state.pickMode);
  panel.replaceChildren();

  if (state.selectedId == null) {
    panel.classList.add('empty');
    panel.textContent = state.pickMode
      ? 'Pick mode: click a node to set it as a prerequisite.'
      : 'Select a node to edit it.';
    return;
  }
  panel.classList.remove('empty');
  const task = state.tasksById.get(state.selectedId);
  if (!task) {
    state.selectedId = null;
    renderPanel();
    return;
  }
  const locked = stateOf(task) === 'locked';
  const tree = state.trees.find(t => t.id === task.tree_id);

  const treeBadge = document.createElement('div');
  treeBadge.className = 'muted';
  treeBadge.style.fontSize = '12px';
  treeBadge.textContent = tree ? `in “${tree.name}”` : '';

  const titleLabel = document.createElement('label');
  titleLabel.textContent = 'Title';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = task.title;
  titleInput.addEventListener('blur', e => patchTask(task.id, { title: e.target.value }));

  const descLabel = document.createElement('label');
  descLabel.textContent = 'Description';
  const descInput = document.createElement('textarea');
  descInput.value = task.description;
  descInput.addEventListener('blur', e => patchTask(task.id, { description: e.target.value }));

  const doneLabel = document.createElement('label');
  doneLabel.style.marginTop = '14px';
  const doneCheck = document.createElement('input');
  doneCheck.type = 'checkbox';
  doneCheck.checked = !!task.completed;
  doneCheck.disabled = locked;
  doneCheck.addEventListener('change', e => patchTask(task.id, { completed: e.target.checked }));
  doneLabel.append(doneCheck, document.createTextNode(' Completed'));
  if (locked) {
    const hint = document.createElement('span');
    hint.className = 'muted';
    hint.textContent = ' (prereqs not done)';
    doneLabel.appendChild(hint);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';
  const addBtn = document.createElement('button');
  addBtn.textContent = 'Add child';
  addBtn.addEventListener('click', () => addChild(task));
  const linkBtn = document.createElement('button');
  linkBtn.textContent = 'Link prerequisite';
  linkBtn.addEventListener('click', () => { state.pickMode = true; renderPanel(); });
  const delBtn = document.createElement('button');
  delBtn.className = 'danger';
  delBtn.textContent = 'Delete';
  delBtn.addEventListener('click', () => deleteTask(task.id));
  actions.append(addBtn, linkBtn, delBtn);

  panel.append(treeBadge, titleLabel, titleInput, descLabel, descInput, doneLabel, actions);
}

async function patchTask(id, body) {
  const res = await fetch(`/api/tasks/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const task = state.tasksById.get(id);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(
      err.error === 'prereq_incomplete' ? 'Finish prerequisites first.'
        : err.error === 'subtask_incomplete' ? 'Finish subtasks first.'
        : 'Update failed.'
    );
    return task ? reloadTree(task.tree_id) : load();
  }
  // The server returns every id its uncomplete cascade reset, and a completion
  // toggle changes no structure -- so no refetch is needed at all.
  if (typeof body.completed === 'boolean') {
    const { changed } = await res.json().catch(() => ({}));
    if (Array.isArray(changed)) {
      for (const cid of changed) {
        const t = state.tasksById.get(cid);
        if (t) t.completed = body.completed ? 1 : 0;
      }
      return render();
    }
  }
  if (task) return reloadTree(task.tree_id);
  await load();
}

async function addChild(parent) {
  const r = await UI.nodeDialog({ heading: 'New child node' });
  if (!r) return;
  const res = await fetch(`/api/trees/${parent.tree_id}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: r.title, description: r.description, prereq_ids: [parent.id] }),
  });
  if (!res.ok) return toast('Failed to create');
  const created = await res.json();
  state.selectedId = created.id;
  await reloadTree(parent.tree_id);
}

async function addRoot(treeId) {
  const r = await UI.nodeDialog({ heading: 'New node' });
  if (!r) return;
  const res = await fetch(`/api/trees/${treeId}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: r.title, description: r.description }),
  });
  if (!res.ok) return toast('Failed to create');
  await reloadTree(treeId);
}

async function deleteTask(id) {
  if (!(await UI.confirm('Delete this task?'))) return;
  const treeId = state.tasksById.get(id)?.tree_id;
  const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  if (!res.ok) return toast('Delete failed');
  state.selectedId = null;
  await (treeId ? reloadTree(treeId) : load());
}

async function linkPrereq(taskId, prereqId) {
  state.pickMode = false;
  const res = await fetch(`/api/tasks/${taskId}/prereqs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prereq_id: prereqId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = err.error === 'cycle' ? 'That would create a cycle.'
      : err.error === 'prereq_wrong_tree' ? 'Prerequisites must be in the same tree.'
      : 'Link failed.';
    toast(msg);
  }
  const treeId = state.tasksById.get(taskId)?.tree_id;
  await (treeId ? reloadTree(treeId) : load());
}

svg.addEventListener('click', e => {
  const add = e.target.closest('text.tree-add');
  if (add) {
    e.preventDefault();
    addRoot(Number(add.dataset.treeId));
    return;
  }
  const g = e.target.closest('g.node');
  if (!g) {
    if (!state.pickMode) {
      state.selectedId = null;
      renderPanel();
    }
    return;
  }
  const id = Number(g.dataset.id);
  if (state.pickMode && state.selectedId && id !== state.selectedId) {
    linkPrereq(state.selectedId, id);
    return;
  }
  state.selectedId = id;
  state.pickMode = false;
  renderPanel();
});

// Keyboard shortcuts: Esc exits pick mode / deselects; Delete removes the node.
window.addEventListener('keydown', e => {
  if (UI.isOpen()) return;
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if (e.key === 'Escape') {
    if (typing) return e.target.blur();
    if (state.pickMode) { state.pickMode = false; renderPanel(); return; }
    if (state.selectedId != null) { state.selectedId = null; renderPanel(); }
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && state.selectedId != null) {
    e.preventDefault();
    deleteTask(state.selectedId);
  }
});

// Same reason as tree.js: render() rebuilds every node of every tree.
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 150);
});

load();
