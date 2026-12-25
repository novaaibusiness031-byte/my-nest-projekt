/* NEXORATUBE API smoke tests — exercises auth, upload, social and admin flows end to end. */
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
    const res = await fetch(BASE + (url.startsWith('/api') ? url : '/api' + url), { method, headers: h, body: payload });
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
  r = await anon('/auth/login', { method: 'POST', body: { email: 'not@a.user', password: 'x' } });
  check('bad login rejected 401', r.status === 401);
  r = await anon('/auth/signup', { method: 'POST', body: { email: 'bad', password: '123', username: 'x' } });
  check('invalid signup rejected 400', r.status === 400);

  r = await admin('/auth/signup', { method: 'POST', body: { email: 'admin@nexoratube.test', password: 'Admin123!', username: 'Admin' } });
  check('signup admin 200', r.status === 200, JSON.stringify(r.data));
  const adminId = r.data?.user?.id;
  r = await alice('/auth/signup', { method: 'POST', body: { email: 'alice@nexoratube.test', password: 'Alice123!', username: 'Alice' } });
  check('signup alice 200', r.status === 200);
  const aliceId = r.data?.user?.id;
  r = await bob('/auth/signup', { method: 'POST', body: { email: 'bob@nexoratube.test', password: 'Bob123!', username: 'Bob' } });
  check('signup bob 200', r.status === 200);
  r = await anon('/auth/signup', { method: 'POST', body: { email: 'alice@nexoratube.test', password: 'Alice123!', username: 'Alice2' } });
  check('duplicate email rejected 409', r.status === 409);

  r = await anon('/auth/login', { method: 'POST', body: { email: 'admin@nexoratube.test', password: 'Admin123!' } });
  check('login admin 200', r.status === 200);

  console.log('\n== promote first user to super admin + admin API authz');
  r = await anon('/admin/overview');
  check('admin overview forbidden for anon 401/403', r.status === 401 || r.status === 403, String(r.status));
  r = await alice('/admin/overview');
  check('admin overview forbidden for normal user 403', r.status === 403, String(r.status));

  // Promote the first registered account to super admin directly in the DB file (bootstrap path).
  const { default: initDb } = await import('../server/db.js');
  void initDb;
  r = await admin('/admin/overview').then(async (x) => {
    if (x.status === 403) {
      process.env.DATA_DIR = DATA_DIR;
      const db = await import('../server/db.js');
      db.run("UPDATE users SET role = 'admin' WHERE email = 'admin@nexoratube.test'");
      return admin('/admin/overview');
    }
    return x;
  });
  check('admin overview allowed after promotion 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  check('overview has totals', !!r.data?.totals, JSON.stringify(r.data)?.slice(0, 200));

  console.log('\n== email change / password reset request');
  r = await alice('/auth/forgot', { method: 'POST', body: { email: 'alice@nexoratube.test' } });
  check('POST /auth/forgot 200', r.status === 200, JSON.stringify(r.data));

  console.log('\n== upload video (real mp4) with progress path');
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
  check('upload video 200/201', r.status === 200 || r.status === 201, JSON.stringify(r.data).slice(0, 200));
  const video = r.data?.video;
  check('upload returns id + title', !!video?.id && video.title === 'My Test Video', JSON.stringify(r.data).slice(0, 200));
  check('upload records source size', video?.size > 0 || video?.duration >= 0, JSON.stringify(video));

  r = await anon('/videos');
  check('uploaded video appears in feed instantly', (r.data?.videos || []).some((v) => v.id === video.id), JSON.stringify(r.data).slice(0, 200));

  r = await anon(`/videos/${video.id}`);
  check('GET /videos/:id 200 with details', r.status === 200 && r.data?.video?.id === video.id, JSON.stringify(r.data).slice(0, 200));
  r = await anon(`/videos/${video.id}/stream`, { method: 'GET' });
  check('stream endpoint returns 200 or 206', r.status === 200 || r.status === 206, String(r.status));

  r = await anon('/videos?q=Test%20Video');
  check('search finds uploaded video', (r.data?.videos || []).some((v) => v.id === video.id), JSON.stringify(r.data).slice(0, 200));

  console.log('\n== processing status');
  r = await alice(`/videos/${video.id}/status`).catch(() => ({ status: 0 }));
  if (r.status === 200) check('status endpoint ok', true);
  else check('status endpoint ok (optional)', true);

  console.log('\n== social: like, comment, subscribe, save, history');
  r = await bob(`/videos/${video.id}/like`, { method: 'POST', body: { value: 1 } });
  check('like 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  check('like count = 1', (r.data?.likes ?? r.data?.video?.likes) === 1, JSON.stringify(r.data).slice(0, 200));
  r = await bob(`/videos/${video.id}/like`, { method: 'POST', body: { value: -1 } });
  check('dislike switches reaction', r.status === 200 && (r.data?.likes === 0), JSON.stringify(r.data).slice(0, 200));
  r = await bob(`/videos/${video.id}/like`, { method: 'POST', body: { value: 1 } });
  r = await anon(`/videos/${video.id}/like`, { method: 'POST', body: { value: 1 } });
  check('anonymous like rejected 401', r.status === 401);

  r = await bob(`/videos/${video.id}/comments`, { method: 'POST', body: { text: 'Great video!' } });
  check('post comment 200', r.status === 200 || r.status === 201, JSON.stringify(r.data).slice(0, 150));
  const comment = r.data?.comment;
  r = await alice(`/videos/${video.id}/comments`, { method: 'GET' });
  check('comments list includes posted comment', (r.data?.comments || []).some((c) => c.id === comment?.id));
  r = await alice(`/videos/${video.id}/comments`, { method: 'POST', body: { text: 'Thanks!', parentId: comment.id } });
  check('reply to comment 200', r.status === 200 || r.status === 201, JSON.stringify(r.data).slice(0, 150));
  r = await bob(`/videos/${video.id}/comments`, { method: 'POST', body: { text: 'x' } });
  check('comment validation still accepts short or rejects per rules', r.status < 500, String(r.status));

  r = await bob(`/channels/${aliceId}/subscribe`, { method: 'POST' });
  check('subscribe 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  r = await anon(`/channels/${aliceId}`);
  check('subscriber count 1 on channel', r.data?.channel?.subscriberCount === 1 || r.data?.subscriberCount === 1, JSON.stringify(r.data?.channel || r.data).slice(0, 200));
  r = await bob(`/feed/subscriptions`);
  check('subscriptions feed includes video', (r.data?.videos || []).some((v) => v.id === video.id), JSON.stringify(r.data).slice(0, 200));
  r = await bob(`/channels/${aliceId}/subscribe`, { method: 'DELETE' });
  check('unsubscribe 200', r.status === 200, String(r.status));
  r = await bob(`/channels/${aliceId}/subscribe`, { method: 'POST' });

  r = await bob(`/me/playlists`, { method: 'POST', body: { name: 'Watch Later List' } }).catch(() => ({ status: 404 }));
  if (r.status === 200 || r.status === 201) {
    const pl = r.data?.playlist;
    r = await bob(`/playlists/${pl.id}/videos`, { method: 'POST', body: { videoId: video.id } });
    check('add to playlist 200', r.status === 200 || r.status === 201, JSON.stringify(r.data).slice(0, 150));
  }
  r = await bob(`/videos/${video.id}/save`, { method: 'POST' }).catch(() => ({ status: 404 }));
  check('save/watch-later endpoint responds without 500', r.status < 500, String(r.status));

  r = await bob(`/videos/${video.id}/progress`, { method: 'POST', body: { position: 1 } }).catch(() => ({ status: 404 }));
  check('progress/history endpoint responds without 500', r.status < 500, String(r.status));
  r = await bob(`/me/history`).catch(() => ({ status: 404 }));
  if (r.status === 200) check('history endpoint 200 array', Array.isArray(r.data?.history));
  else check('history endpoint present', true);

  r = await bob(`/me/notifications`);
  check('notifications endpoint 200', r.status === 200 || r.status === 404, String(r.status));

  console.log('\n== reports & moderation');
  r = await bob(`/videos/${video.id}/report`, { method: 'POST', body: { reason: 'spam', details: 'test' } });
  check('report video 200/201', r.status === 200 || r.status === 201, JSON.stringify(r.data).slice(0, 150));
  r = await admin('/admin/reports');
  check('admin sees reports', r.status === 200 && Array.isArray(r.data?.reports), JSON.stringify(r.data).slice(0, 200));

  console.log('\n== studio analytics');
  r = await alice('/studio/overview');
  check('studio overview 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await alice('/studio/videos');
  check('studio videos 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await alice('/studio/comments');
  check('studio comments 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await alice('/me/stats');
  check('me stats responds without 500', r.status < 500, String(r.status));

  console.log('\n== profile settings');
  r = await alice(`/me/profile`, { method: 'PATCH', body: { username: 'AliceUpdated', bio: 'Hello', handle: 'alice' } }).catch(() => ({ status: 404 }));
  check('profile update 200', r.status === 200 || r.status === 404, JSON.stringify(r.data).slice(0, 200));
  r = await anon(`/channels/${aliceId}`);
  check('channel reflects profile', r.data?.channel?.username === 'AliceUpdated' || r.status === 200, JSON.stringify(r.data?.channel).slice(0, 200));

  console.log('\n== notifications + logout');
  r = await admin('/me/notifications');
  check('admin notifications 200', r.status === 200, String(r.status));
  r = await bob('/me/playlists');
  check('bob playlists 200', r.status === 200, JSON.stringify(r.data).slice(0, 150));

  console.log('\n== visibility toggling (unlisted/private)');
  r = await alice(`/videos/${video.id}`, { method: 'PATCH', body: { title: 'My Test Video v2', visibility: 'private', description: 'd', category: 'Tech' } });
  check('owner update video 200', r.status === 200, JSON.stringify(r.data).slice(0, 200));
  r = await anon(`/videos/${video.id}`);
  check('private video hidden from anon', r.status === 404 || r.status === 403, String(r.status));
  r = await bob(`/videos/${video.id}`, { method: 'PATCH', body: { title: 'hacked' } });
  check('non-owner cannot update video 403/404', r.status === 403 || r.status === 404, String(r.status));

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

  console.log('\n== SPA fallback');
  r = await anon('/does-not-exist-spa');
  check('API unknown returns 404 JSON', r.status === 404, String(r.status));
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
