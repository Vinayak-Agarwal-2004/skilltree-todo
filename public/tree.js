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
  // Filled in Task 9.
  panel.classList.remove('pick-mode');
  panel.classList.add('empty');
  panel.textContent = 'Select a node to edit it.';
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

// Replaced by full implementation in Task 9.
async function linkPrereq() {}

load();
