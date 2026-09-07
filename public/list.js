const listEl = document.getElementById('list');
const form = document.getElementById('new-tree');
const input = document.getElementById('new-tree-name');
const quoteEl = document.getElementById('quote');

function typeQuote(text) {
  if (!quoteEl) return;
  quoteEl.textContent = '';
  const cursor = document.createElement('span');
  cursor.className = 'cursor';
  cursor.textContent = '_';
  quoteEl.appendChild(cursor);
  let i = 0;
  const tick = () => {
    if (i >= text.length) return;
    cursor.before(text[i++]);
    setTimeout(tick, 18 + Math.random() * 24);
  };
  tick();
}

// Matches the toast in tree.js / all.js / videos.js; this page had no failure
// feedback of any kind.
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

async function load() {
  let trees;
  try {
    const res = await fetch('/api/trees');
    if (!res.ok) throw new Error('bad status');
    trees = await res.json();
  } catch {
    listEl.replaceChildren();
    return toast('COULD NOT REACH SERVER');
  }
  if (trees.length === 0) {
    listEl.replaceChildren(makeEmpty());
    return;
  }
  listEl.replaceChildren(...trees.map(renderRow));
}

function makeEmpty() {
  const div = document.createElement('div');
  div.className = 'empty-state';
  div.append('NO TREES — INSERT COIN');
  const cursor = document.createElement('span');
  cursor.className = 'cursor';
  div.appendChild(cursor);
  return div;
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
  try {
    const res = await fetch('/api/trees', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return toast('CREATE FAILED');
  } catch {
    return toast('COULD NOT REACH SERVER');
  }
  input.value = '';
  load();
});

listEl.addEventListener('click', async e => {
  const btn = e.target.closest('button.danger');
  if (!btn) return;
  if (!(await UI.confirm('Delete this tree and all its tasks?'))) return;
  try {
    const res = await fetch(`/api/trees/${btn.dataset.id}`, { method: 'DELETE' });
    if (!res.ok) return toast('DELETE FAILED');
  } catch {
    return toast('COULD NOT REACH SERVER');
  }
  load();
});

typeQuote(window.Quotes ? window.Quotes.random() : '');
load();
