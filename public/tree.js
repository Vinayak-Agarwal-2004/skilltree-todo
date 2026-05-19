const TREE_ID = Number(location.pathname.split('/').pop());
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('canvas');
const panel = document.getElementById('panel');
const addRootBtn = document.getElementById('add-root');
const treeNameEl = document.getElementById('tree-name');

const state = {
  tasks: [],
  edges: [],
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

async function load() {
  const [treeList, data] = await Promise.all([
    fetch('/api/trees').then(r => r.json()),
    fetch(`/api/trees/${TREE_ID}/tasks`).then(r => r.json()),
  ]);
  const tree = treeList.find(t => t.id === TREE_ID);
  treeNameEl.textContent = tree ? tree.name : '(unknown tree)';
  state.tasks = data.tasks;
  state.edges = data.edges;
  render();
}

function computeLayout() {
  const prereqsOf = new Map();
  for (const e of state.edges) {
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
  for (const t of state.tasks) depthOf(t.id);
  const rows = new Map();
  for (const t of state.tasks) {
    const d = depths.get(t.id);
    if (!rows.has(d)) rows.set(d, []);
    rows.get(d).push(t);
  }
  const maxDepth = rows.size === 0 ? 0 : Math.max(...rows.keys());
  const positions = new Map();
  const { clientWidth: W, clientHeight: H } = svg.parentElement;
  const rowH = Math.max(80, H / (maxDepth + 2));
  for (const [d, tasks] of rows.entries()) {
    tasks.sort((a, b) => a.id - b.id);
    const y = H - (d + 1) * rowH;
    const step = W / (tasks.length + 1);
    tasks.forEach((t, i) => positions.set(t.id, { x: (i + 1) * step, y }));
  }
  return positions;
}

function stateOf(task) {
  if (task.completed) return 'completed';
  const prereqs = state.edges.filter(e => e.to === task.id).map(e => e.from);
  const allDone = prereqs.every(pid => state.tasks.find(t => t.id === pid)?.completed);
  return allDone ? 'available' : 'locked';
}

function render() {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const { clientWidth: W, clientHeight: H } = svg.parentElement;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  const pos = computeLayout();

  for (const e of state.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${a.x} ${a.y} Q ${mx} ${(a.y + b.y) / 2} ${b.x} ${b.y}`);
    const sourceDone = state.tasks.find(t => t.id === e.from)?.completed;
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
  const task = state.tasks.find(t => t.id === state.selectedId);
  if (!task) {
    state.selectedId = null;
    renderPanel();
    return;
  }
  const locked = stateOf(task) === 'locked';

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
  addBtn.addEventListener('click', () => addChild(task.id));
  const linkBtn = document.createElement('button');
  linkBtn.textContent = 'Link prerequisite';
  linkBtn.addEventListener('click', () => { state.pickMode = true; renderPanel(); });
  const delBtn = document.createElement('button');
  delBtn.className = 'danger';
  delBtn.textContent = 'Delete';
  delBtn.addEventListener('click', () => deleteTask(task.id));
  actions.append(addBtn, linkBtn, delBtn);

  panel.append(titleLabel, titleInput, descLabel, descInput, doneLabel, actions);
}

async function patchTask(id, body) {
  const res = await fetch(`/api/tasks/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error === 'prereq_incomplete' ? 'Finish prerequisites first.' : 'Update failed.');
  }
  await load();
}

async function addChild(parentId) {
  const title = prompt('Child task title?');
  if (!title) return;
  const res = await fetch(`/api/trees/${TREE_ID}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, prereq_ids: [parentId] }),
  });
  if (!res.ok) return toast('Failed to create');
  const created = await res.json();
  state.selectedId = created.id;
  await load();
}

async function deleteTask(id) {
  if (!confirm('Delete this task?')) return;
  const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  if (!res.ok) return toast('Delete failed');
  state.selectedId = null;
  await load();
}

svg.addEventListener('click', e => {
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

addRootBtn.addEventListener('click', async () => {
  const title = prompt('Task title?');
  if (!title) return;
  const res = await fetch(`/api/trees/${TREE_ID}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) return toast('Failed to create');
  await load();
});

window.addEventListener('resize', render);

async function linkPrereq(taskId, prereqId) {
  state.pickMode = false;
  const res = await fetch(`/api/tasks/${taskId}/prereqs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prereq_id: prereqId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error === 'cycle' ? 'That would create a cycle.' : 'Link failed.');
  }
  await load();
}

load();
