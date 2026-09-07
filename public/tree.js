const TREE_ID = Number(location.pathname.split('/').pop());
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('canvas');
const scrollEl = document.querySelector('.canvas-scroll');
const panel = document.getElementById('panel');
const addRootBtn = document.getElementById('add-root');
const treeNameEl = document.getElementById('tree-name');
const levelBadgeEl = document.getElementById('level-badge');
const headerQuoteEl = document.getElementById('header-quote');

const ROW_H = 110;
const COL_W = 150;
const PAD = 60;

const state = {
  tasks: [],
  edges: [],
  subtasks: [],
  // Rebuilt by reindex() whenever the three arrays above change. Render reads
  // these instead of re-filtering the arrays once per task/edge.
  taskById: new Map(),
  prereqsOf: new Map(),
  subsByTask: new Map(),
  selectedId: null,
  completedIds: new Set(),
  burstQueue: [],
  wasFullyCleared: false,
};

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function setHeaderQuote() {
  if (headerQuoteEl && window.Quotes) {
    headerQuoteEl.textContent = `"${window.Quotes.random()}"`;
  }
}

function reindex() {
  state.taskById = new Map(state.tasks.map(t => [t.id, t]));
  state.prereqsOf = new Map();
  for (const e of state.edges) {
    if (!state.prereqsOf.has(e.to)) state.prereqsOf.set(e.to, []);
    state.prereqsOf.get(e.to).push(e.from);
  }
  state.subsByTask = new Map();
  for (const st of state.subtasks) {
    if (!state.subsByTask.has(st.task_id)) state.subsByTask.set(st.task_id, []);
    state.subsByTask.get(st.task_id).push(st);
  }
}

// Everything load() does once the data is in hand. Split out so a local
// mutation (a completion toggle) can reuse the burst/badge/banner logic
// without a network round trip.
function applyData() {
  reindex();
  const prevCompleted = state.completedIds;
  const prevFullyCleared = state.wasFullyCleared;

  const nowCompleted = new Set(state.tasks.filter(t => t.completed).map(t => t.id));
  state.burstQueue = [...nowCompleted].filter(id => !prevCompleted.has(id));
  state.completedIds = nowCompleted;

  const total = state.tasks.length;
  const done = nowCompleted.size;
  const nowFullyCleared = total > 0 && done === total;
  state.wasFullyCleared = nowFullyCleared;

  updateLevelBadge(done, total);
  render();

  if (nowFullyCleared && !prevFullyCleared && total > 0) {
    showClearedBanner();
  }
}

async function load() {
  const [treeList, data] = await Promise.all([
    fetch('/api/trees').then(r => r.json()),
    fetch(`/api/trees/${TREE_ID}/tasks`).then(r => r.json()),
  ]);
  const tree = treeList.find(t => t.id === TREE_ID);
  treeNameEl.textContent = tree ? tree.name : '(unknown tree)';
  state.tasks = data.tasks;
  state.edges = data.edges;
  state.subtasks = data.subtasks || [];
  applyData();
}

function updateLevelBadge(done, total) {
  if (!levelBadgeEl) return;
  levelBadgeEl.textContent = `LVL ${done} / ${total}`;
}

function showClearedBanner() {
  const banner = document.createElement('div');
  banner.className = 'cleared-banner';
  const headline = document.createElement('div');
  headline.className = 'headline';
  headline.textContent = '★ TREE CLEARED ★';
  const sub = document.createElement('div');
  sub.className = 'sub';
  sub.textContent = window.Quotes ? window.Quotes.cleared() : '';
  banner.append(headline, sub);
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 4400);
}

// Layout only depends on which nodes and edges exist and on the viewport size
// -- never on completion state. Memoizing on that key means toggling a checkbox
// re-renders without recomputing depths, sorting rows, or re-measuring the
// container (which forces a synchronous layout).
let layoutCache = { key: null, value: null };

function layoutKey(viewW, viewH) {
  return state.tasks.map(t => t.id).join(',') + '|' +
    state.edges.map(e => e.from + '>' + e.to).join(',') + '|' +
    viewW + 'x' + viewH;
}

function computeLayout() {
  const viewW = scrollEl.clientWidth;
  const viewH = scrollEl.clientHeight;
  const key = layoutKey(viewW, viewH);
  if (layoutCache.key === key) return layoutCache.value;

  const prereqsOf = state.prereqsOf;
  const depths = new Map();
  function depthOf(id) {
    if (depths.has(id)) return depths.get(id);
    const ps = prereqsOf.get(id) || [];
    const d = ps.length === 0 ? 0 : 1 + Math.max(...ps.map(depthOf));
    depths.set(id, d);
    return d;
  }
  for (const t of state.tasks) depthOf(t.id);
  const rows = new Map();
  for (const t of state.tasks) {
    const d = depths.get(t.id);
    if (!rows.has(d)) rows.set(d, []);
    rows.get(d).push(t);
  }
  const maxDepth = rows.size === 0 ? 0 : Math.max(...rows.keys());
  const widestRow = rows.size === 0 ? 0 : Math.max(...[...rows.values()].map(r => r.length));
  const W = Math.max(viewW, widestRow * COL_W + 2 * PAD);
  const H = Math.max(viewH, (maxDepth + 1) * ROW_H + 2 * PAD);
  const positions = new Map();
  const sortedDepths = [...rows.keys()].sort((a, b) => a - b);
  for (const d of sortedDepths) {
    const tasks = rows.get(d);
    const y = H - PAD - d * ROW_H;
    if (d === 0) {
      tasks.sort((a, b) => a.id - b.id);
    } else {
      const target = new Map();
      for (const t of tasks) {
        const ps = prereqsOf.get(t.id) || [];
        const xs = ps.map(p => positions.get(p)?.x).filter(x => x != null);
        target.set(t.id, xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : W / 2);
      }
      tasks.sort((a, b) => {
        const ax = target.get(a.id), bx = target.get(b.id);
        return ax !== bx ? ax - bx : a.id - b.id;
      });
    }
    const step = W / (tasks.length + 1);
    tasks.forEach((t, i) => positions.set(t.id, { x: (i + 1) * step, y }));
  }
  layoutCache = { key, value: { positions, W, H } };
  return layoutCache.value;
}

function subtasksFor(taskId) {
  return state.subsByTask.get(taskId) || [];
}

function autosize(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function stateOf(task) {
  if (task.completed) return 'completed';
  const prereqs = state.prereqsOf.get(task.id) || [];
  const allDone = prereqs.every(pid => state.taskById.get(pid)?.completed);
  return allDone ? 'available' : 'locked';
}

function spawnBurst(group) {
  const ring = document.createElementNS(SVG_NS, 'circle');
  ring.setAttribute('class', 'burst-ring');
  ring.setAttribute('cx', '0');
  ring.setAttribute('cy', '0');
  ring.setAttribute('r', '22');
  group.appendChild(ring);
  setTimeout(() => ring.remove(), 650);

  const N = 8;
  for (let i = 0; i < N; i++) {
    const angle = (i / N) * Math.PI * 2;
    const dist = 36 + Math.random() * 12;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    const spark = document.createElementNS(SVG_NS, 'circle');
    spark.setAttribute('class', 'spark');
    spark.setAttribute('cx', '0');
    spark.setAttribute('cy', '0');
    spark.setAttribute('r', '2.5');
    spark.style.setProperty('--dx', `${dx}px`);
    spark.style.setProperty('--dy', `${dy}px`);
    group.appendChild(spark);
    setTimeout(() => spark.remove(), 750);
  }
}

function render() {
  const { scrollLeft, scrollTop } = scrollEl;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const { positions: pos, W, H } = computeLayout();
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);

  for (const e of state.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${a.x} ${a.y} Q ${mx} ${(a.y + b.y) / 2} ${b.x} ${b.y}`);
    const sourceDone = state.taskById.get(e.from)?.completed;
    path.setAttribute('class', 'edge' + (sourceDone ? ' active' : ''));
    svg.appendChild(path);
  }

  const burstTargets = [];

  for (const t of state.tasks) {
    const p = pos.get(t.id);
    if (!p) continue;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'node ' + stateOf(t));
    g.setAttribute('transform', `translate(${p.x},${p.y})`);
    g.dataset.id = t.id;
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('r', '22');
    g.appendChild(circle);
    if (t.completed) {
      const check = document.createElementNS(SVG_NS, 'text');
      check.setAttribute('class', 'check');
      check.setAttribute('y', '2');
      check.textContent = '✓';
      g.appendChild(check);
    }
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('y', '46');
    text.textContent = t.title;
    g.appendChild(text);

    const subs = subtasksFor(t.id);
    if (subs.length) {
      const done = subs.filter(s => s.completed).length;
      const prog = document.createElementNS(SVG_NS, 'text');
      prog.setAttribute('class', 'subprogress');
      prog.setAttribute('y', '63');
      prog.textContent = `${done}/${subs.length}`;
      g.appendChild(prog);
    }
    svg.appendChild(g);

    if (state.burstQueue.includes(t.id)) burstTargets.push(g);
  }

  for (const g of burstTargets) spawnBurst(g);
  state.burstQueue = [];

  scrollEl.scrollLeft = scrollLeft;
  scrollEl.scrollTop = scrollTop;

  renderPanel();
}

function renderPanel() {
  panel.replaceChildren();

  if (state.selectedId == null) {
    panel.classList.add('empty');
    panel.textContent = 'Select a node to edit it.';
    return;
  }
  panel.classList.remove('empty');
  const task = state.tasks.find(t => t.id === state.selectedId);
  if (!task) {
    state.selectedId = null;
    renderPanel();
    return;
  }
  const locked = stateOf(task) === 'locked';

  const titleLabel = document.createElement('label');
  titleLabel.textContent = 'TITLE';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = task.title;
  titleInput.addEventListener('blur', e => patchTask(task.id, { title: e.target.value }));

  const descLabel = document.createElement('label');
  descLabel.textContent = 'DESCRIPTION';
  const descInput = document.createElement('textarea');
  descInput.value = task.description;
  descInput.addEventListener('blur', e => patchTask(task.id, { description: e.target.value }));

  const divider = document.createElement('hr');
  divider.className = 'divider';

  const doneLabel = document.createElement('label');
  doneLabel.className = 'completed-check';
  const doneCheck = document.createElement('input');
  doneCheck.type = 'checkbox';
  doneCheck.checked = !!task.completed;
  const subs = subtasksFor(task.id);
  const subtasksIncomplete = subs.some(s => !s.completed);
  doneCheck.disabled = locked || subtasksIncomplete;
  doneCheck.addEventListener('change', e => patchTask(task.id, { completed: e.target.checked }));
  doneLabel.append(doneCheck, document.createTextNode('COMPLETED'));
  const hintText = locked
    ? ' (locked — finish prereqs)'
    : subtasksIncomplete
      ? ' (finish subtasks)'
      : null;
  if (hintText) {
    const hint = document.createElement('span');
    hint.className = 'muted';
    hint.style.textTransform = 'none';
    hint.style.fontStyle = 'italic';
    hint.textContent = hintText;
    doneLabel.appendChild(hint);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';
  const addBtn = document.createElement('button');
  addBtn.textContent = '+ Child';
  addBtn.addEventListener('click', () => addChild(task.id));
  const delBtn = document.createElement('button');
  delBtn.className = 'danger';
  delBtn.textContent = 'Delete';
  delBtn.addEventListener('click', () => deleteTask(task.id));
  actions.append(addBtn, delBtn);

  const subtaskSection = buildSubtaskSection(task);
  const prereqSection = buildPrereqSection(task);

  panel.append(titleLabel, titleInput, descLabel, descInput, subtaskSection, prereqSection, divider, doneLabel, actions);
}

function buildSubtaskSection(task) {
  const wrap = document.createElement('div');
  wrap.className = 'subtasks';

  const label = document.createElement('label');
  label.textContent = 'SUBTASKS';
  wrap.appendChild(label);

  const list = document.createElement('div');
  list.className = 'subtask-list';
  for (const s of subtasksFor(task.id)) {
    const row = document.createElement('div');
    row.className = 'subtask-row' + (s.completed ? ' done' : '');

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = !!s.completed;
    check.addEventListener('change', e => patchSubtask(s.id, { completed: e.target.checked }));

    const titleInput = document.createElement('textarea');
    titleInput.rows = 1;
    titleInput.value = s.title;
    titleInput.addEventListener('input', () => autosize(titleInput));
    titleInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); titleInput.blur(); }
    });
    titleInput.addEventListener('blur', e => {
      const v = e.target.value.trim();
      if (v && v !== s.title) patchSubtask(s.id, { title: v });
    });
    requestAnimationFrame(() => autosize(titleInput));

    const del = document.createElement('button');
    del.className = 'subtask-del';
    del.textContent = '×';
    del.title = 'Delete subtask';
    del.addEventListener('click', () => deleteSubtask(s.id));

    row.append(check, titleInput, del);
    list.appendChild(row);
  }
  wrap.appendChild(list);

  const addInput = document.createElement('input');
  addInput.type = 'text';
  addInput.className = 'subtask-add';
  addInput.placeholder = '+ add subtask';
  addInput.addEventListener('keydown', e => {
    const v = e.target.value.trim();
    if (e.key === 'Enter' && v) addSubtask(task.id, v);
  });
  wrap.appendChild(addInput);

  return wrap;
}

// A <select> offering only valid new sources for taskId. Calls onPick(id) on change.
function buildPrereqPicker(taskId, onPick) {
  const select = document.createElement('select');
  select.className = 'prereq-picker';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.disabled = true;
  placeholder.selected = true;
  const candidates = validCandidates(taskId);
  placeholder.textContent = candidates.length ? 'select a prerequisite…' : 'no valid options';
  select.appendChild(placeholder);
  for (const c of candidates) {
    const opt = document.createElement('option');
    opt.value = String(c.id);
    opt.textContent = c.title;
    select.appendChild(opt);
  }
  select.addEventListener('change', () => {
    const id = Number(select.value);
    if (id) onPick(id);
  });
  return select;
}

function buildPrereqSection(task) {
  const wrap = document.createElement('div');
  wrap.className = 'prereqs';

  const label = document.createElement('label');
  label.textContent = 'PREREQUISITES';
  wrap.appendChild(label);

  const list = document.createElement('div');
  list.className = 'prereq-list';
  const prereqIds = prereqIdsOf(task.id);
  if (prereqIds.length === 0) {
    const none = document.createElement('div');
    none.className = 'prereq-empty muted';
    none.textContent = 'none yet';
    list.appendChild(none);
  } else {
    for (const pid of prereqIds) {
      const src = state.tasks.find(t => t.id === pid);
      if (!src) continue;
      const row = document.createElement('div');
      row.className = 'prereq-row';

      const name = document.createElement('span');
      name.className = 'prereq-name';
      name.textContent = src.title;

      const moveBtn = document.createElement('button');
      moveBtn.className = 'prereq-move';
      moveBtn.textContent = 'move';
      moveBtn.title = 'Re-point this link to a different prerequisite';
      moveBtn.addEventListener('click', () => {
        const picker = buildPrereqPicker(task.id, newId => movePrereq(task.id, pid, newId));
        row.replaceChildren(picker);
        picker.focus();
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'prereq-del';
      delBtn.textContent = '×';
      delBtn.title = 'Unlink this prerequisite';
      delBtn.addEventListener('click', () => removePrereq(task.id, pid));

      row.append(name, moveBtn, delBtn);
      list.appendChild(row);
    }
  }
  wrap.appendChild(list);

  const addWrap = document.createElement('div');
  addWrap.className = 'prereq-add';
  const addBtn = document.createElement('button');
  addBtn.className = 'prereq-add-btn';
  addBtn.textContent = '+ add prerequisite';
  addBtn.addEventListener('click', () => {
    const picker = buildPrereqPicker(task.id, newId => addPrereq(task.id, newId));
    addWrap.replaceChildren(picker);
    picker.focus();
  });
  addWrap.appendChild(addBtn);
  wrap.appendChild(addWrap);

  return wrap;
}

async function patchTask(id, body) {
  const res = await fetch(`/api/tasks/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(
      err.error === 'prereq_incomplete' ? 'FINISH PREREQS FIRST'
        : err.error === 'subtask_incomplete' ? 'FINISH SUBTASKS FIRST'
        : 'UPDATE FAILED'
    );
    return load();
  }
  // A completion toggle changes no structure, and the server tells us exactly
  // which ids the uncomplete cascade reset -- so patch those locally rather
  // than refetching and rebuilding the entire tree.
  if (typeof body.completed === 'boolean') {
    const { changed } = await res.json().catch(() => ({}));
    if (Array.isArray(changed)) {
      for (const cid of changed) {
        const t = state.taskById.get(cid);
        if (t) t.completed = body.completed ? 1 : 0;
      }
      return applyData();
    }
  }
  await load();
}

async function addChild(parentId) {
  const r = await UI.nodeDialog({ heading: 'New child node' });
  if (!r) return;
  const res = await fetch(`/api/trees/${TREE_ID}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: r.title, description: r.description, prereq_ids: [parentId] }),
  });
  if (!res.ok) return toast('CREATE FAILED');
  const created = await res.json();
  state.selectedId = created.id;
  await load();
}

async function deleteTask(id) {
  if (!(await UI.confirm('Delete this task?'))) return;
  const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  if (!res.ok) return toast('DELETE FAILED');
  state.selectedId = null;
  await load();
}

async function addSubtask(taskId, title) {
  const res = await fetch(`/api/tasks/${taskId}/subtasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) return toast('CREATE FAILED');
  await load();
}

async function patchSubtask(id, body) {
  const res = await fetch(`/api/subtasks/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) return toast('UPDATE FAILED');
  await load();
}

async function deleteSubtask(id) {
  const res = await fetch(`/api/subtasks/${id}`, { method: 'DELETE' });
  if (!res.ok) return toast('DELETE FAILED');
  await load();
}

// All task ids that are direct prerequisites of taskId (edges S -> taskId).
function prereqIdsOf(taskId) {
  return state.edges.filter(e => e.to === taskId).map(e => e.from);
}

// All tasks reachable forward from taskId (its transitive dependents).
// Mirrors lib/cycles.js#wouldCreateCycle: a node here would create a cycle
// if added as a prerequisite of taskId.
function dependentsOf(taskId) {
  const out = new Set();
  const stack = [taskId];
  while (stack.length) {
    const cur = stack.pop();
    for (const e of state.edges) {
      if (e.from === cur && !out.has(e.to)) {
        out.add(e.to);
        stack.push(e.to);
      }
    }
  }
  return out;
}

// Tasks that may legally become a new prerequisite of taskId:
// not itself, not already a prerequisite, not a dependent (would cycle).
function validCandidates(taskId) {
  const current = new Set(prereqIdsOf(taskId));
  const deps = dependentsOf(taskId);
  return state.tasks
    .filter(t => t.id !== taskId && !current.has(t.id) && !deps.has(t.id))
    .sort((a, b) => a.title.localeCompare(b.title));
}

async function addPrereq(taskId, prereqId) {
  const res = await fetch(`/api/tasks/${taskId}/prereqs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prereq_id: prereqId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error === 'cycle' ? 'CYCLE DETECTED' : 'LINK FAILED');
  }
  await load();
}

async function removePrereq(taskId, prereqId) {
  const res = await fetch(`/api/tasks/${taskId}/prereqs/${prereqId}`, { method: 'DELETE' });
  if (!res.ok) toast('UNLINK FAILED');
  await load();
}

// Re-point a link: add the new source first so a failure can never drop the
// existing constraint, then remove the old source.
async function movePrereq(taskId, oldPrereqId, newPrereqId) {
  const addRes = await fetch(`/api/tasks/${taskId}/prereqs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prereq_id: newPrereqId }),
  });
  if (!addRes.ok) {
    const err = await addRes.json().catch(() => ({}));
    toast(err.error === 'cycle' ? 'CYCLE DETECTED' : 'LINK FAILED');
    await load();
    return;
  }
  await fetch(`/api/tasks/${taskId}/prereqs/${oldPrereqId}`, { method: 'DELETE' });
  await load();
}

svg.addEventListener('click', e => {
  const g = e.target.closest('g.node');
  if (!g) {
    state.selectedId = null;
    renderPanel();
    return;
  }
  state.selectedId = Number(g.dataset.id);
  renderPanel();
});

addRootBtn.addEventListener('click', async () => {
  const r = await UI.nodeDialog({ heading: 'New node' });
  if (!r) return;
  const res = await fetch(`/api/trees/${TREE_ID}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: r.title, description: r.description }),
  });
  if (!res.ok) return toast('CREATE FAILED');
  await load();
});

// Keyboard shortcuts: Esc commits/deselects, Delete removes the selected node.
window.addEventListener('keydown', e => {
  if (UI.isOpen()) return;
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if (e.key === 'Escape') {
    if (typing) return e.target.blur();
    if (state.selectedId != null) { state.selectedId = null; renderPanel(); }
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && state.selectedId != null) {
    e.preventDefault();
    deleteTask(state.selectedId);
  }
});

// render() tears down and rebuilds every SVG element, so binding it straight to
// resize meant a full rebuild dozens of times a second while dragging an edge.
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 150);
});

setHeaderQuote();
load();
