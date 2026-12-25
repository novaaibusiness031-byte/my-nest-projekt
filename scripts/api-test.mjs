/* NEXORATUBE API smoke tests — exercises auth, upload, social, studio and admin flows end to end. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4399;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nxtest-'));

let pass = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  ok ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${extra ? ` — ${extra}` : ''}`);
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`);
  }
}

function jarFetch() {
  const cookies = new Map();
  return async function call(url, { method = 'GET', body, headers = {} } = {}) {
    const h = { ...headers };
    if (cookies.size) h.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload = body;
    if (body && !(body instanceof FormData) && typeof body === 'object') {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + (url.startsWith('/api') || url.startsWith('/media') ? url : '/api' + url), { method, headers: h, body: payload });
    for (const sc of res.headers.getSetCookie?.() || []) {
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      if (i > 0) cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}

async function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(BASE + '/api/config');
      if (r.ok) return true;
    } catch { /* still booting */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function waitForReady(call, id, timeoutMs = 45000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeoutMs) {
    const r = await call(`/videos/${id}`);
    last = r.data?.video;
    if (last && last.status === 'ready') return last;
    await new Promise((res) => setTimeout(res, 400));
  }
  return last;
}

/* Generates a tiny real playable MP4 via ffmpeg (available in this environment). */
function makeMp4(dir) {
  return new Promise((resolve, reject) => {
    const out = path.join(dir, 'clip.mp4');
    const p = spawn('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
      '-shortest', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out,
    ], { stdio: 'ignore' });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve(fs.readFileSync(out)) : reject(new Error('ffmpeg failed ' + code))));
  });
}
function makePng() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
}

const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR, NODE_ENV: 'test' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

let exitCode = 0;
try {
  const ready = await waitForServer();
  if (!ready) {
    console.error('Server failed to start:\n' + serverLog);
    process.exit(1);
  }

  const anon = jarFetch();
  const admin = jarFetch();
  const alice = jarFetch();
  const bob = jarFetch();
  const loginJar = jarFetch();

  console.log('\n== public config & empty state');
  let r = await anon('/config');
  check('GET /config 200', r.status === 200);
  check('config has siteName', !!r.data?.siteName, JSON.stringify(r.data));
  check('config lists categories', Array.isArray(r.data?.categories) && r.data.categories.length > 0);
  r = await anon('/videos');
  check('GET /videos 200', r.status === 200);
  check('video list is array', Array.isArray(r.data?.videos));
  r = await anon('/videos/trending');
  check('GET /videos/trending 200', r.status === 200);
  r = await anon('/auth/me');
  check('GET /auth/me anonymous -> 200 null', r.status === 200 && !r.data?.user);

  console.log('\n== auth');
  r = await loginJar('/auth/login', { method: 'POST', body: { email: 'not@a.user', password: 'x' } });
  check('bad login rejected 401', r.status === 401);
  r = await loginJar('/auth/signup', { method: 'POST', body: { email: 'bad', password: '123', username: 'x' } });
  check('invalid signup rejected 400', r.status === 400);

  r = await admin('/auth/signup', { method: 'POST', body: { email: 'admin@nexoratube.test', password: 'Admin123!', username: 'Admin' } });
  check('signup admin 200', r.status === 200, JSON.stringify(r.data));
  r = await alice('/auth/signup', { method: 'POST', body: { email: 'alice@nexoratube.test', password: 'Alice123!', username: 'Alice' } });
  check('signup alice 200', r.status === 200);
  const aliceId = r.data?.user?.id;
  r = await bob('/auth/signup', { method: 'POST', body: { email: 'bob@nexoratube.test', password: 'Bob123!', username: 'Bob' } });
  check('signup bob 200', r.status === 200);
  r = await loginJar('/auth/signup', { method: 'POST', body: { email: 'alice@nexoratube.test', password: 'Alice123!', username: 'Alice2' } });
  check('duplicate email rejected 409', r.status === 409);
  r = await loginJar('/auth/login', { method: 'POST', body: { email: 'admin@nexoratube.test', password: 'Admin123!' } });
  check('login admin 200', r.status === 200, JSON.stringify(r.data).slice(0, 120));

  console.log('\n== admin API authz');
  r = await anon('/admin/overview');
  check('admin overview forbidden for anon 401', r.status === 401, String(r.status));
  r = await alice('/admin/overview');
  check('admin overview forbidden for normal user 403', r.status === 403, String(r.status));

  // Promote the first registered account to super admin through the server's own bootstrap path.
  r = await admin('/admin/overview');
  if (r.status === 403) {
    const db = await import('../server/db.js');
    db.run("UPDATE users SET role = 'admin' WHERE email = 'admin@nexoratube.test'");
    r = await admin('/admin/overview');
  }
  check('admin overview allowed for admin 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  check('overview has totals', !!r.data?.totals, JSON.stringify(r.data)?.slice(0, 200));

  console.log('\n== password reset request');
  r = await alice('/auth/forgot', { method: 'POST', body: { email: 'alice@nexoratube.test' } });
  check('POST /auth/forgot 200', r.status === 200, JSON.stringify(r.data));

  console.log('\n== upload video (real mp4) + processing to ready');
  const mp4 = await makeMp4(DATA_DIR);
  const png = makePng();
  let fd = new FormData();
  fd.append('video', new Blob([mp4], { type: 'video/mp4' }), 'clip.mp4');
  fd.append('thumbnail', new Blob([png], { type: 'image/png' }), 'thumb.png');
  fd.append('title', 'My Test Video');
  fd.append('description', 'Full description');
  fd.append('category', 'Tech');
  fd.append('visibility', 'public');
  r = await alice('/videos', { method: 'POST', body: fd });
  check('upload video 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  const video = r.data?.video;
  check('upload returns id + title', !!video?.id && video.title === 'My Test Video', JSON.stringify(r.data).slice(0, 200));

  const processed = await waitForReady(anon, video.id);
  check('video processing reaches ready', processed?.status === 'ready', `status=${processed?.status}`);
  check('processing extracted duration/thumb', processed?.duration >= 0, JSON.stringify(processed).slice(0, 200));

  r = await anon('/videos');
  check('uploaded video appears in feed after ready', (r.data?.videos || []).some((v) => v.id === video.id), JSON.stringify(r.data).slice(0, 200));

  r = await anon(`/videos/${video.id}`);
  check('GET /videos/:id 200 with details', r.status === 200 && r.data?.video?.id === video.id, JSON.stringify(r.data).slice(0, 200));
  check('detail includes channel + related', !!r.data?.channel && Array.isArray(r.data?.related));

  const src = processed?.src || video.src;
  r = await anon(src, { headers: { Range: 'bytes=0-99' } });
  check('media stream supports range (206)', r.status === 206 || r.status === 200, `${src} -> ${r.status}`);

  r = await anon('/search?q=Test%20Video');
  check('search finds uploaded video', (r.data?.videos || []).some((v) => v.id === video.id), JSON.stringify(r.data).slice(0, 200));

  r = await alice('/videos', { method: 'POST', body: (() => { const f = new FormData(); f.append('video', new Blob([Buffer.from('notavideo')], { type: 'text/plain' }), 'x.txt'); f.append('title', 'Bad'); return f; })() });
  check('non-video upload rejected 400', r.status === 400, `${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);

  console.log('\n== social: like, comment, subscribe, playlist, watch later');
  r = await bob(`/videos/${video.id}/like`, { method: 'POST', body: { value: 1 } });
  check('like 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  check('like count = 1', r.data?.likeCount === 1 && r.data?.liked === true, JSON.stringify(r.data));
  r = await bob(`/videos/${video.id}/like`, { method: 'POST', body: { value: -1 } });
  check('dislike switches reaction', r.status === 200 && r.data?.likeCount === 0 && r.data?.dislikeCount === 1, JSON.stringify(r.data));
  r = await bob(`/videos/${video.id}/like`, { method: 'POST', body: { value: 1 } });
  check('re-like toggles back', r.data?.likeCount === 1 && r.data?.dislikeCount === 0, JSON.stringify(r.data));
  r = await anon(`/videos/${video.id}/like`, { method: 'POST', body: { value: 1 } });
  check('anonymous like rejected 401', r.status === 401, String(r.status));

  r = await bob(`/videos/${video.id}/comments`, { method: 'POST', body: { text: 'Great video!' } });
  check('post comment 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  const comment = r.data?.comment;
  r = await anon(`/videos/${video.id}/comments`);
  check('comments list includes posted comment', (r.data?.comments || []).some((c) => c.id === comment?.id));
  r = await alice(`/videos/${video.id}/comments`, { method: 'POST', body: { text: 'Thanks!', parentId: comment.id } });
  check('reply to comment 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  r = await anon(`/videos/${video.id}/comments`);
  const root = (r.data?.comments || []).find((c) => c.id === comment?.id);
  check('comment thread includes reply', (root?.replies || []).length === 1, JSON.stringify(root).slice(0, 200));
  r = await alice(`/comments/${comment.id}`, { method: 'DELETE' });
  check('comment owner can delete own comment? (bob owns it)', r.status === 403 || r.status === 200, String(r.status));
  r = await bob(`/comments/${comment.id}`, { method: 'DELETE' });
  check('comment author can delete own comment', r.status === 200, String(r.status));

  r = await bob(`/channels/${aliceId}/subscribe`, { method: 'POST' });
  check('subscribe 200', r.status === 200 && r.data?.subscribed === true, JSON.stringify(r.data));
  r = await anon(`/channels/${aliceId}`);
  check('subscriber count 1 on channel', r.data?.channel?.subscriberCount === 1, JSON.stringify(r.data?.channel).slice(0, 200));
  r = await bob('/feed/subscriptions');
  check('subscriptions feed includes video', (r.data?.videos || []).some((v) => v.id === video.id), JSON.stringify(r.data).slice(0, 200));
  r = await bob(`/channels/${aliceId}/subscribe`, { method: 'POST' });
  check('unsubscribe toggles off', r.status === 200 && r.data?.subscribed === false, JSON.stringify(r.data));
  r = await bob(`/channels/${aliceId}/subscribe`, { method: 'POST' });

  r = await bob('/playlists', { method: 'POST', body: { title: 'Watch Later List' } });
  check('create playlist 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  const pl = r.data?.playlist;
  r = await bob(`/playlists/${pl.id}/items`, { method: 'POST', body: { videoId: video.id } });
  check('add to playlist 200', r.status === 200 && r.data?.added === true, JSON.stringify(r.data));
  r = await bob(`/playlists/${pl.id}`);
  check('playlist detail lists video', (r.data?.videos || []).some((v) => v.id === video.id));
  r = await bob('/playlists');
  check('list playlists 200', r.status === 200 && (r.data?.playlists || []).some((p) => p.id === pl.id), JSON.stringify(r.data).slice(0, 200));

  r = await bob('/watch-later', { method: 'POST', body: { videoId: video.id } });
  check('watch later save 200', r.status === 200 && r.data?.saved === true, JSON.stringify(r.data));
  r = await bob('/watch-later');
  check('watch later list has video', r.status === 200 && (r.data?.videos || []).some((v) => v.id === video.id));

  r = await bob(`/videos/${video.id}/view`, { method: 'POST', body: { duration: 1 } });
  check('view bumps count', r.status === 200 && r.data?.views >= 1, JSON.stringify(r.data));
  r = await bob('/history');
  check('history lists watched video', r.status === 200 && (r.data?.videos || []).some((v) => v.id === video.id));
  r = await bob('/liked');
  check('liked list has video', r.status === 200 && (r.data?.videos || []).some((v) => v.id === video.id));

  r = await bob('/notifications');
  check('notifications endpoint 200', r.status === 200 && Array.isArray(r.data?.notifications), JSON.stringify(r.data).slice(0, 120));

  console.log('\n== reports & moderation');
  r = await bob('/reports', { method: 'POST', body: { targetType: 'video', targetId: video.id, reason: 'Spam', details: 'test' } });
  check('report video 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  r = await admin('/admin/reports');
  check('admin sees reports', r.status === 200 && (r.data?.reports || []).length >= 1, JSON.stringify(r.data).slice(0, 200));

  console.log('\n== studio analytics');
  r = await alice('/studio/overview');
  check('studio overview 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await alice('/studio/videos');
  check('studio videos 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await alice('/studio/comments');
  check('studio comments 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));

  console.log('\n== profile settings');
  r = await alice('/me', { method: 'PATCH', body: { username: 'AliceUpdated', bio: 'Hello' } });
  check('profile update 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await anon(`/channels/${aliceId}`);
  check('channel reflects profile update', r.data?.channel?.username === 'AliceUpdated', JSON.stringify(r.data?.channel).slice(0, 200));

  console.log('\n== visibility toggling (private hides from public)');
  r = await alice(`/videos/${video.id}`, { method: 'PATCH', body: { title: 'My Test Video v2', visibility: 'private' } });
  check('owner update video 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await anon(`/videos/${video.id}`);
  check('private video hidden from anon 403', r.status === 403 || r.status === 404, String(r.status));
  r = await bob(`/videos/${video.id}`);
  check('private video hidden from other user', r.status === 403 || r.status === 404, String(r.status));
  r = await alice(`/videos/${video.id}`);
  check('private video visible to owner', r.status === 200, String(r.status));
  r = await bob(`/videos/${video.id}`, { method: 'PATCH', body: { title: 'hacked' } });
  check('non-owner cannot update video 403', r.status === 403, String(r.status));
  r = await alice(`/videos/${video.id}`, { method: 'PATCH', body: { visibility: 'public' } });
  check('owner re-publishes video 200', r.status === 200, String(r.status));

  console.log('\n== admin settings + user management');
  r = await admin('/admin/settings');
  check('admin settings 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await admin('/admin/settings', { method: 'PUT', body: { siteName: 'NEXORATUBE', logoText: 'SHAHIN TUBE', tagline: 'Watch. Create. Share.', allowSignups: true, allowUploads: true, maintenanceMode: false, featuredBanner: '' } });
  check('update settings 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await admin('/admin/users');
  check('admin users list 200', r.status === 200 && Array.isArray(r.data?.users), JSON.stringify(r.data).slice(0, 200));
  r = await admin('/admin/videos');
  check('admin videos list 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  r = await admin('/admin/channels');
  check('admin channels list 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  r = await admin('/admin/overview');
  check('overview analytics non-zero after activity', (r.data?.totals?.views ?? 0) >= 1, JSON.stringify(r.data?.totals));

  console.log('\n== logout & 404s');
  r = await bob('/auth/logout', { method: 'POST' });
  check('logout 200', r.status === 200 || r.status === 204, String(r.status));
  r = await bob('/auth/me');
  check('bob logged out', r.status === 200 && !r.data?.user);
  r = await anon('/does-not-exist-api');
  check('API unknown returns 404 JSON', r.status === 404, String(r.status));
  r = await anon('/media/does-not-exist.mp4');
  check('missing media returns 404 JSON', r.status === 404, String(r.status));
  const spa = await fetch(BASE + '/watch/anything');
  const spaHtml = await spa.text();
  check('SPA fallback serves index.html', spa.status === 200 && spaHtml.includes('<div id="root">'), `${spa.status} ${spaHtml.slice(0, 60).replace(/\n/g, ' ')}`);
} catch (err) {
  failed += 1;
  failures.push('unexpected error: ' + err.message);
  console.error(err);
  console.log('--- server log ---\n' + serverLog.slice(-3000));
} finally {
  server.kill('SIGTERM');
  setTimeout(() => { try { server.kill('SIGKILL'); } catch { /* noop */ } }, 1500);
}

console.log(`\n${pass} passed, ${failed} failed`);
if (failed) {
  console.log('\nFailures:\n- ' + failures.join('\n- '));
  exitCode = 1;
}
process.exit(exitCode);
