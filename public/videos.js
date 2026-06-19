const state = { daily: null, playlists: [], selectedId: null, detailVideos: [] };

const dailyEl = document.getElementById('daily');
const dailyMetaEl = document.getElementById('daily-meta');
const playlistsEl = document.getElementById('playlists');
const panelEl = document.getElementById('panel');
const reshuffleBtn = document.getElementById('reshuffle');

// --- small helpers -------------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// "1:02:03" when there are hours, otherwise "2:05".
function fmtDuration(total) {
  total = Math.max(0, Math.round(total || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isOverdue(p) {
  return p.due_date && p.due_date < todayStr() && p.watched_count < p.video_count;
}

let toastTimer;
function toast(msg) {
  let node = document.querySelector('.toast');
  if (!node) {
    node = el('div', 'toast');
    document.body.appendChild(node);
  }
  node.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), 3500);
}

function emptyState(text) {
  return el('div', 'empty-state', text);
}

// --- data ----------------------------------------------------------------

async function load() {
  const [daily, playlists] = await Promise.all([
    fetch('/api/daily').then(r => r.json()),
    fetch('/api/playlists').then(r => r.json()),
  ]);
  state.daily = daily;
  state.playlists = playlists;
  if (state.selectedId != null) {
    if (!playlists.some(p => p.id === state.selectedId)) {
      state.selectedId = null;
      state.detailVideos = [];
    } else {
      state.detailVideos = await fetch(`/api/playlists/${state.selectedId}/videos`).then(r => r.json());
    }
  }
  render();
}

function render() {
  renderDaily();
  renderPlaylists();
  renderPanel();
}

// --- today's set ---------------------------------------------------------

function renderDaily() {
  const d = state.daily;
  if (!d) return;
  dailyMetaEl.textContent =
    `${d.watched_count}/${d.videos.length} watched · ${fmtDuration(d.total_seconds)} of ${fmtDuration(d.target_seconds)}`;
  if (d.videos.length === 0) {
    dailyEl.replaceChildren(emptyState('NO VIDEOS YET — ADD A PLAYLIST →'));
    return;
  }
  dailyEl.replaceChildren(...d.videos.map(renderVideoCard));
}

function renderVideoCard(v) {
  const card = el('div', 'video-card' + (v.watched ? ' watched' : ''));
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = !!v.watched;
  check.title = 'Mark watched';
  check.addEventListener('change', () => setWatched(v.id, check.checked));

  const body = el('div', 'video-body');
  const title = el('a', 'video-title', v.title || v.youtube_id);
  title.href = `https://youtu.be/${v.youtube_id}`;
  title.target = '_blank';
  title.rel = 'noopener';
  body.append(title, el('div', 'video-sub', v.playlist_name));

  const dur = el('span', 'video-dur', v.duration_seconds ? fmtDuration(v.duration_seconds) : '—');
  card.append(check, body, dur);
  return card;
}

// --- playlists list ------------------------------------------------------

function renderPlaylists() {
  if (state.playlists.length === 0) {
    playlistsEl.replaceChildren(emptyState('NO PLAYLISTS — ADD ONE →'));
    return;
  }
  playlistsEl.replaceChildren(...state.playlists.map(renderPlaylistRow));
}

function renderPlaylistRow(p) {
  const row = el('div', 'playlist-row clickable' + (p.id === state.selectedId ? ' selected' : ''));
  row.addEventListener('click', () => selectPlaylist(p.id));

  const info = el('div', 'playlist-info');
  info.append(el('div', 'playlist-name', p.name));
  info.append(
    el('div', 'playlist-stats',
      `${p.video_count} videos · avg ${fmtDuration(p.avg_duration_seconds)} · ${p.watched_count} watched`)
  );

  const tags = el('div', 'playlist-meta');
  tags.append(el('span', `type-badge type-${p.type}`, p.type.toUpperCase()));
  if (p.due_date) {
    tags.append(el('span', 'due-tag' + (isOverdue(p) ? ' overdue' : ''),
      isOverdue(p) ? `OVERDUE ${p.due_date}` : `due ${p.due_date}`));
  }
  info.append(tags);

  row.append(info, el('span', 'row-chevron', '›'));
  return row;
}

async function selectPlaylist(id) {
  state.selectedId = id;
  state.detailVideos = await fetch(`/api/playlists/${id}/videos`).then(r => r.json());
  renderPlaylists();
  renderPanel();
}

function deselect() {
  state.selectedId = null;
  state.detailVideos = [];
  renderPlaylists();
  renderPanel();
}

// --- side panel ----------------------------------------------------------

function renderPanel() {
  if (state.selectedId == null) renderAddForm();
  else renderDetail();
}

function renderAddForm() {
  panelEl.replaceChildren();
  const form = document.createElement('form');
  form.className = 'panel-add';

  form.append(el('div', 'modal-heading', 'ADD PLAYLIST'));

  const url = document.createElement('input');
  url.type = 'text';
  url.placeholder = 'YouTube playlist URL';
  url.required = true;

  const typeSel = document.createElement('select');
  for (const t of ['random', 'courses']) {
    const o = el('option', null, t[0].toUpperCase() + t.slice(1));
    o.value = t;
    typeSel.append(o);
  }

  const due = document.createElement('input');
  due.type = 'date';

  const addBtn = el('button', 'primary panel-wide', 'Add');
  addBtn.type = 'submit';

  form.append(
    el('label', null, 'URL'), url,
    el('label', null, 'TYPE'), typeSel,
    el('label', null, 'DUE DATE'), due,
    addBtn
  );
  panelEl.append(form);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const value = url.value.trim();
    if (!value) return;
    addBtn.disabled = true;
    addBtn.textContent = 'Fetching…';
    const res = await fetch('/api/playlists', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: value, type: typeSel.value, due_date: due.value || null }),
    });
    addBtn.disabled = false;
    addBtn.textContent = 'Add';
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return toast(addError(err.error));
    }
    await load(); // selectedId stays null -> form re-renders empty
  });
}

function renderDetail() {
  const p = state.playlists.find(x => x.id === state.selectedId);
  if (!p) return deselect();
  panelEl.replaceChildren();

  const back = el('button', 'panel-back', '← All playlists');
  back.type = 'button';
  back.addEventListener('click', deselect);

  const head = el('div', 'modal-heading', p.name);
  const stats = el('div', 'playlist-stats',
    `${p.video_count} videos · ${p.watched_count} watched · ${p.type}` +
    (p.due_date ? ` · due ${p.due_date}` : ''));

  const settings = el('button', 'panel-wide', '⚙ Settings');
  settings.type = 'button';
  settings.addEventListener('click', () => openSettings(p));

  const listHead = el('label', null, 'VIDEOS — click to mark watched');
  const list = el('div', 'panel-video-list');
  list.replaceChildren(...state.detailVideos.map(renderPanelVideo));

  panelEl.append(back, head, stats, settings, listHead, list);
}

function renderPanelVideo(v) {
  const row = el('div', 'panel-video' + (v.watched ? ' watched' : ''));
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = !!v.watched;
  check.addEventListener('change', () => setWatched(v.id, check.checked));

  const link = el('a', 'panel-video-title', v.title || v.youtube_id);
  link.href = `https://youtu.be/${v.youtube_id}`;
  link.target = '_blank';
  link.rel = 'noopener';

  row.append(check, link, el('span', 'panel-video-dur', v.duration_seconds ? fmtDuration(v.duration_seconds) : '—'));
  return row;
}

// --- settings popup ------------------------------------------------------

function openSettings(p) {
  const overlay = el('div', 'modal-overlay');
  const modal = el('div', 'modal');

  const typeSel = document.createElement('select');
  for (const t of ['random', 'courses']) {
    const o = el('option', null, t[0].toUpperCase() + t.slice(1));
    o.value = t;
    if (t === p.type) o.selected = true;
    typeSel.append(o);
  }
  const due = document.createElement('input');
  due.type = 'date';
  due.value = p.due_date || '';

  const syncBtn = el('button', null, 'Sync from YouTube');
  syncBtn.type = 'button';
  const delBtn = el('button', 'danger', 'Delete playlist');
  delBtn.type = 'button';
  const opsRow = el('div', 'modal-ops');
  opsRow.append(syncBtn, delBtn);

  const cancel = el('button', null, 'Cancel');
  cancel.type = 'button';
  const save = el('button', 'primary', 'Save');
  save.type = 'button';
  const actions = el('div', 'modal-actions');
  actions.append(cancel, save);

  modal.append(
    el('div', 'modal-heading', 'SETTINGS'),
    el('label', null, 'TYPE'), typeSel,
    el('label', null, 'DUE DATE'), due,
    el('hr', 'divider'),
    opsRow,
    actions
  );
  overlay.append(modal);
  document.body.appendChild(overlay);

  function close() {
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });

  cancel.addEventListener('click', close);
  save.addEventListener('click', async () => {
    close();
    await patchPlaylist(p.id, { type: typeSel.value, due_date: due.value || null });
  });
  syncBtn.addEventListener('click', async () => {
    close();
    await syncPlaylist(p.id);
  });
  delBtn.addEventListener('click', async () => {
    const ok = await UI.confirm(`Delete "${p.name}" and its videos?`);
    if (!ok) return;
    close();
    await fetch(`/api/playlists/${p.id}`, { method: 'DELETE' });
    deselect();
    await load();
  });
}

// --- actions -------------------------------------------------------------

async function setWatched(id, watched) {
  const res = await fetch(`/api/videos/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ watched }),
  });
  if (!res.ok) toast('Update failed.');
  await load();
}

async function patchPlaylist(id, body) {
  const res = await fetch(`/api/playlists/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error || 'Update failed.');
  }
  await load();
}

async function syncPlaylist(id) {
  toast('Syncing…');
  const res = await fetch(`/api/playlists/${id}/sync`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error || 'Sync failed.');
  }
  await load();
}

function addError(code) {
  const known = {
    playlist_exists: 'Playlist already added.',
    url_required: 'Enter a playlist URL.',
    type_invalid: 'Pick a valid type.',
    due_date_invalid: 'Enter a valid date.',
    invalid_url: 'That doesn’t look like a valid URL.',
    invalid_url_scheme: 'Use an http(s) YouTube link.',
    unsupported_host: 'Only YouTube playlist links are supported.',
  };
  return known[code] || code || 'Could not add playlist.';
}

reshuffleBtn.addEventListener('click', async () => {
  const res = await fetch('/api/daily/reshuffle', { method: 'POST' });
  if (!res.ok) return toast('Reshuffle failed.');
  state.daily = await res.json();
  renderDaily();
});

load();
