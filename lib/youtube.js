// Playlist metadata via yt-dlp. The parsing is split out as a pure function so
// it can be unit-tested without spawning yt-dlp or hitting the network.
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

// Which yt-dlp to run. Defaults to whatever is on PATH, but can point straight
// at a venv binary (e.g. YTDLP_BIN=/path/to/.venv/bin/yt-dlp) so the server
// finds it without the venv being activated.
const YTDLP_BIN = process.env.YTDLP_BIN || 'yt-dlp';

// Only real YouTube hosts are accepted. This both matches the feature's intent
// (YouTube playlists) and is a defense-in-depth guard against feeding arbitrary
// extractor targets to yt-dlp.
const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

// Validate/normalize a user-supplied playlist URL before it reaches yt-dlp.
// Rejecting non-http(s) schemes (and combined with the `--` end-of-options
// marker below) prevents argv flag smuggling — e.g. a value like `--exec=...`
// or a `file:`/`ytsearch:` target being parsed as a yt-dlp option.
function normalizePlaylistUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch (e) {
    throw Object.assign(new Error('invalid_url'), { status: 400 });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('invalid_url_scheme'), { status: 400 });
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw Object.assign(new Error('unsupported_host'), { status: 400 });
  }
  return parsed.toString();
}

// Parse the JSON produced by `yt-dlp --flat-playlist --dump-single-json <url>`
// into { name, entries: [{ youtube_id, title, duration_seconds, position }] }.
// Flat extraction may omit `duration` for some entries — kept as null.
function parsePlaylistJson(jsonString) {
  let data;
  try {
    data = JSON.parse(jsonString);
  } catch (e) {
    throw Object.assign(new Error('playlist_parse_failed'), { status: 502 });
  }
  const name = (data.title || data.id || 'Untitled playlist').toString();
  const rawEntries = Array.isArray(data.entries) ? data.entries : [];
  const entries = [];
  rawEntries.forEach((e, i) => {
    if (!e || !e.id) return; // skip deleted/private placeholders
    entries.push({
      youtube_id: String(e.id),
      title: e.title ? String(e.title) : '',
      duration_seconds: Number.isFinite(e.duration) ? Math.round(e.duration) : null,
      position: i + 1,
    });
  });
  return { name, entries };
}

// Run yt-dlp for a playlist URL and return parsed metadata.
async function fetchPlaylist(url, opts = {}) {
  const { timeout = 120000, maxBuffer = 64 * 1024 * 1024 } = opts;
  const safeUrl = normalizePlaylistUrl(url);
  let stdout;
  try {
    // `--` marks the end of options so safeUrl can never be read as a flag.
    ({ stdout } = await execFileAsync(
      YTDLP_BIN,
      ['--flat-playlist', '--dump-single-json', '--no-warnings', '--', safeUrl],
      { timeout, maxBuffer }
    ));
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw Object.assign(
        new Error('yt-dlp not found — install it (see README) or set YTDLP_BIN'),
        { status: 503 }
      );
    }
    const detail = (err.stderr || err.message || '').toString().split('\n')[0];
    throw Object.assign(new Error(`yt-dlp failed: ${detail}`), { status: 502 });
  }
  return parsePlaylistJson(stdout);
}

module.exports = { parsePlaylistJson, fetchPlaylist, normalizePlaylistUrl };
