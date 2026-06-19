const state = { daily: null, playlists: [] };

const dailyEl = document.getElementById('daily');
const dailyMetaEl = document.getElementById('daily-meta');
const playlistsEl = document.getElementById('playlists');
const reshuffleBtn = document.getElementById('reshuffle');
const form = document.getElementById('new-playlist');
const urlInput = document.getElementById('playlist-url');
const addBtn = document.getElementById('add-playlist');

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

let toastTimer;
function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

function emptyState(text) {
  const div = document.createElement('div');
  div.className = 'empty-state';
  div.textContent = text;
  return div;
}

async function load() {
  const [daily, playlists] = await Promise.all([
    fetch('/api/daily').then(r => r.json()),
    fetch('/api/playlists').then(r => r.json()),
  ]);
  state.daily = daily;
  state.playlists = playlists;
  render();
}

function render() {
  renderDaily();
  renderPlaylists();
}

function renderDaily() {
  const d = state.daily;
  if (!d) return;
  dailyMetaEl.textContent =
    `${d.watched_count}/${d.videos.length} watched · ` +
    `${fmtDuration(d.total_seconds)} of ${fmtDuration(d.target_seconds)}`;
  if (d.videos.length === 0) {
    dailyEl.replaceChildren(emptyState('NO VIDEOS YET — ADD A PLAYLIST BELOW'));
    return;
  }
  dailyEl.replaceChildren(...d.videos.map(renderVideoCard));
}

function renderVideoCard(v) {
  const card = document.createElement('div');
  card.className = 'video-card' + (v.watched ? ' watched' : '');

  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = !!v.watched;
  check.title = 'Mark watched';
  check.addEventListener('change', () => setWatched(v.id, check.checked));

  const body = document.createElement('div');
  body.className = 'video-body';
  const title = document.createElement('a');
  title.className = 'video-title';
  title.href = `https://youtu.be/${v.youtube_id}`;
  title.target = '_blank';
  title.rel = 'noopener';
  title.textContent = v.title || v.youtube_id;
  const sub = document.createElement('div');
  sub.className = 'video-sub';
  sub.textContent = v.playlist_name;
  body.append(title, sub);

  const dur = document.createElement('span');
  dur.className = 'video-dur';
  dur.textContent = v.duration_seconds ? fmtDuration(v.duration_seconds) : '—';

  card.append(check, body, dur);
  return card;
}

function renderPlaylists() {
  if (state.playlists.length === 0) {
    playlistsEl.replaceChildren(emptyState('NO PLAYLISTS — PASTE A LINK ABOVE'));
    return;
  }
  playlistsEl.replaceChildren(...state.playlists.map(renderPlaylistRow));
}

function renderPlaylistRow(p) {
  const row = document.createElement('div');
  row.className = 'playlist-row';

  const info = document.createElement('div');
  info.className = 'playlist-info';
  const name = document.createElement('div');
  name.className = 'playlist-name';
  name.textContent = p.name;
  const stats = document.createElement('div');
  stats.className = 'playlist-stats';
  stats.textContent =
    `${p.video_count} videos · avg ${fmtDuration(p.avg_duration_seconds)} · ` +
    `${p.watched_count} watched`;
  info.append(name, stats);

  const actions = document.createElement('div');
  actions.className = 'playlist-actions';
  const syncBtn = document.createElement('button');
  syncBtn.type = 'button';
  syncBtn.textContent = 'Sync';
  syncBtn.addEventListener('click', () => syncPlaylist(p.id, syncBtn));
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'danger';
  delBtn.textContent = 'Delete';
  delBtn.addEventListener('click', () => deletePlaylist(p));
  actions.append(syncBtn, delBtn);

  row.append(info, actions);
  return row;
}

async function setWatched(id, watched) {
  const res = await fetch(`/api/videos/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ watched }),
  });
  if (!res.ok) toast('Update failed.');
  await load();
}

async function syncPlaylist(id, btn) {
  btn.disabled = true;
  const prev = btn.textContent;
  btn.textContent = '…';
  const res = await fetch(`/api/playlists/${id}/sync`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error || 'Sync failed.');
  }
  btn.disabled = false;
  btn.textContent = prev;
  await load();
}

async function deletePlaylist(p) {
  const ok = await UI.confirm(`Delete "${p.name}" and its videos?`);
  if (!ok) return;
  await fetch(`/api/playlists/${p.id}`, { method: 'DELETE' });
  await load();
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const url = urlInput.value.trim();
  if (!url) return;
  addBtn.disabled = true;
  const prev = addBtn.textContent;
  addBtn.textContent = 'Fetching…';
  const res = await fetch('/api/playlists', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  addBtn.disabled = false;
  addBtn.textContent = prev;
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(addError(err.error));
    return;
  }
  urlInput.value = '';
  await load();
});

function addError(code) {
  const known = {
    playlist_exists: 'Playlist already added.',
    url_required: 'Enter a playlist URL.',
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
