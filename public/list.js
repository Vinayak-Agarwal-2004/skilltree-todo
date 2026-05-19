const listEl = document.getElementById('list');
const form = document.getElementById('new-tree');
const input = document.getElementById('new-tree-name');

async function load() {
  const res = await fetch('/api/trees');
  const trees = await res.json();
  if (trees.length === 0) {
    listEl.replaceChildren(makeMutedP('No trees yet. Create one above.'));
    return;
  }
  listEl.replaceChildren(...trees.map(renderRow));
}

function makeMutedP(text) {
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = text;
  return p;
}

function renderRow(t) {
  const row = document.createElement('div');
  row.className = 'tree-row';
  const link = document.createElement('a');
  link.href = `/tree/${t.id}`;
  link.textContent = t.name;
  const btn = document.createElement('button');
  btn.className = 'danger';
  btn.dataset.id = t.id;
  btn.textContent = 'Delete';
  row.append(link, btn);
  return row;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const name = input.value.trim();
  if (!name) return;
  await fetch('/api/trees', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  input.value = '';
  load();
});

listEl.addEventListener('click', async e => {
  const btn = e.target.closest('button.danger');
  if (!btn) return;
  if (!confirm('Delete this tree and all its tasks?')) return;
  await fetch(`/api/trees/${btn.dataset.id}`, { method: 'DELETE' });
  load();
});

load();
