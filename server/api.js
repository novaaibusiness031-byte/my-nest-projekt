import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  db, run, get, all, uid, now, getSetting, setSetting, notify, DEFAULT_SETTINGS,
} from './db.js';
import {
  attachUser, requireAuth, requireAdmin, createUser, hashPassword, verifyPassword,
  publicUser, channelPublic, setAuthCookie, clearAuthCookie, googleConfigured, resendConfigured,
  slugHandle, COOKIE, readToken, signToken,
} from './auth.js';
import {
  storeFile, storeBuffer, deleteStored, localPathFor, keyFromLocalUrl, isLocalUrl, cloudinaryConfigured,
} from './storage.js';
import { processVideo, hasFfmpeg } from './processing.js';

const router = express.Router();
router.use(attachUser);

const TMP = path.join(os.tmpdir(), 'nx-uploads');
fs.mkdirSync(TMP, { recursive: true });
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_MB || 512) * 1024 * 1024;
const upload = multer({ dest: TMP, limits: { fileSize: MAX_UPLOAD, files: 3 } });

export const CATEGORIES = [
  'Music', 'Gaming', 'Technology', 'Education', 'Sports', 'News', 'Comedy',
  'Film & Animation', 'Science', 'Travel', 'Food', 'Fashion', 'Autos',
  'Howto & Style', 'Pets', 'Entertainment',
];

const ok = (res, data) => res.json(data);
const fail = (res, status, error) => res.status(status).json({ error });

function mapVideo(v) {
  if (!v) return null;
  let sizes = [];
  try {
    sizes = JSON.parse(v.sizes || '[]');
  } catch {
    sizes = [];
  }
  return {
    id: v.id,
    title: v.title,
    description: v.description || '',
    category: v.category,
    visibility: v.visibility,
    kind: v.kind,
    status: v.status,
    duration: v.duration || 0,
    width: v.width || 0,
    height: v.height || 0,
    src: v.src_url,
    thumbnail: v.thumb_url || null,
    sizes,
    views: v.views || 0,
    blocked: !!v.blocked,
    likeCount: v.like_count || 0,
    dislikeCount: v.dislike_count || 0,
    commentCount: v.comment_count || 0,
    createdAt: v.created_at,
    updatedAt: v.updated_at,
    channel: {
      id: v.user_id,
      username: v.channel_name || v.username || 'Channel',
      handle: v.channel_handle || '',
      avatar: v.channel_avatar || null,
    },
  };
}

const VIDEO_SELECT = `
SELECT v.*, u.username AS channel_name, u.handle AS channel_handle, u.avatar AS channel_avatar,
 (SELECT COUNT(*) FROM likes l WHERE l.video_id = v.id AND l.value = 1) AS like_count,
 (SELECT COUNT(*) FROM likes l WHERE l.video_id = v.id AND l.value = -1) AS dislike_count,
 (SELECT COUNT(*) FROM comments c WHERE c.video_id = v.id AND c.deleted = 0) AS comment_count
FROM videos v JOIN users u ON u.id = v.user_id`;

function getVideoRow(id) {
  return get(`${VIDEO_SELECT} WHERE v.id = ?`, [id]);
}

function canView(video, user) {
  if (!video) return false;
  if (user && (user.role === 'admin' || user.id === video.user_id)) return true;
  if (video.blocked) return false;
  if (video.visibility === 'private') return false;
  return true;
}

function bumpViews(videoId) {
  const day = new Date().toISOString().slice(0, 10);
  run('UPDATE videos SET views = views + 1 WHERE id = ?', [videoId]);
  run(
    'INSERT INTO view_daily(video_id, day, count) VALUES(?,?,1) ON CONFLICT(video_id, day) DO UPDATE SET count = count + 1',
    [videoId, day],
  );
}

/* ------------------------------------------------------------------ config */
router.get('/config', (req, res) => {
  ok(res, {
    siteName: getSetting('siteName', DEFAULT_SETTINGS.siteName),
    logoText: getSetting('logoText', DEFAULT_SETTINGS.logoText),
    tagline: getSetting('tagline', DEFAULT_SETTINGS.tagline),
    allowSignups: getSetting('allowSignups', true),
    allowUploads: getSetting('allowUploads', true),
    maintenanceMode: getSetting('maintenanceMode', false),
    featuredBanner: getSetting('featuredBanner', ''),
    categories: CATEGORIES,
    googleAuth: googleConfigured(),
    cloudStorage: cloudinaryConfigured() ? 'cloudinary' : 'local',
    emailReset: resendConfigured(),
  });
});

/* -------------------------------------------------------------------- auth */
function validateSignup({ email, password, username }) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address';
  if (!password || password.length < 6) return 'Password must be at least 6 characters';
  if (!username || username.trim().length < 2) return 'Username must be at least 2 characters';
  return null;
}

router.post('/auth/signup', (req, res) => {
  const { email, password, username } = req.body || {};
  if (getSetting('allowSignups', true) === false) return fail(res, 403, 'Signups are currently disabled');
  const err = validateSignup({ email, password, username });
  if (err) return fail(res, 400, err);
  const existing = get('SELECT id FROM users WHERE lower(email) = lower(?)', [email]);
  if (existing) return fail(res, 409, 'An account with this email already exists');
  const user = createUser({ email: email.toLowerCase(), password, username: username.trim() });
  setAuthCookie(req, res, user);
  ok(res, { user: publicUser(user) });
});

router.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return fail(res, 400, 'Email and password are required');
  const user = get('SELECT * FROM users WHERE lower(email) = lower(?)', [email]);
  if (!user || !user.password_hash) return fail(res, 401, 'Invalid email or password');
  if (!verifyPassword(password, user.password_hash)) return fail(res, 401, 'Invalid email or password');
  if (user.banned) return fail(res, 403, 'This account has been suspended');
  run('UPDATE users SET last_login_at = ? WHERE id = ?', [now(), user.id]);
  setAuthCookie(req, res, user);
  ok(res, { user: publicUser(user) });
});

router.post('/auth/logout', (req, res) => {
  clearAuthCookie(res);
  ok(res, { ok: true });
});

router.get('/auth/me', (req, res) => {
  ok(res, { user: publicUser(req.user) });
});

router.post('/auth/forgot', async (req, res) => {
  const { email } = req.body || {};
  if (!email) return fail(res, 400, 'Email is required');
  const user = get('SELECT * FROM users WHERE lower(email) = lower(?)', [email]);
  if (!user) return fail(res, 404, 'No account found with that email');
  const token = crypto.randomBytes(24).toString('base64url');
  run('INSERT INTO password_resets(token, user_id, expires_at, used) VALUES(?,?,?,0)', [
    token, user.id, now() + 3600 * 1000,
  ]);
  const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers.host}`;
  const resetUrl = `${origin}/reset-password?token=${token}`;
  let emailed = false;
  if (resendConfigured()) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.MAIL_FROM || 'NEXORATUBE <onboarding@resend.dev>',
          to: [user.email],
          subject: 'Reset your NEXORATUBE password',
          html: `<p>Reset your password using the link below (valid for 1 hour):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
        }),
      });
      emailed = r.ok;
    } catch {
      emailed = false;
    }
  }
  ok(res, { ok: true, emailed, resetUrl: emailed ? undefined : resetUrl });
});

router.post('/auth/reset', (req, res) => {
  const { token, password } = req.body || {};
  if (!token || !password) return fail(res, 400, 'Token and new password are required');
  if (password.length < 6) return fail(res, 400, 'Password must be at least 6 characters');
  const row = get('SELECT * FROM password_resets WHERE token = ?', [token]);
  if (!row || row.used || row.expires_at < now()) return fail(res, 400, 'This reset link is invalid or has expired');
  run('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(password), row.user_id]);
  run('UPDATE password_resets SET used = 1 WHERE token = ?', [token]);
  ok(res, { ok: true });
});

/* ------------------------------------------------------------ Google OAuth */
router.get('/auth/google', (req, res) => {
  if (!googleConfigured()) {
    return res.redirect('/login?error=' + encodeURIComponent('Google sign-in is not configured on this server'));
  }
  const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers.host}`;
  const redirectUri = `${origin}/api/auth/google/callback`;
  const state = crypto.randomBytes(16).toString('hex');
  res.cookie('nx_oauth_state', state, { httpOnly: true, sameSite: 'lax', maxAge: 600000, path: '/' });
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get('/auth/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state || state !== req.cookies?.nx_oauth_state) {
      return res.redirect('/login?error=' + encodeURIComponent('Google sign-in failed (invalid state)'));
    }
    res.clearCookie('nx_oauth_state', { path: '/' });
    const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers.host}`;
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    const tok = await tokenResp.json();
    if (!tok.access_token) return res.redirect('/login?error=' + encodeURIComponent('Google token exchange failed'));
    const info = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    })).json();
    if (!info.email) return res.redirect('/login?error=' + encodeURIComponent('Google account has no email'));
    let user = get('SELECT * FROM users WHERE google_id = ? OR lower(email) = lower(?)', [info.sub, info.email]);
    if (!user) {
      user = createUser({
        email: String(info.email).toLowerCase(),
        username: info.name || String(info.email).split('@')[0],
        googleId: info.sub,
        avatar: info.picture || null,
      });
    } else if (!user.google_id) {
      run('UPDATE users SET google_id = ?, avatar = COALESCE(avatar, ?) WHERE id = ?', [info.sub, info.picture || null, user.id]);
      user = get('SELECT * FROM users WHERE id = ?', [user.id]);
    }
    if (user.banned) return res.redirect('/login?error=' + encodeURIComponent('This account has been suspended'));
    run('UPDATE users SET last_login_at = ? WHERE id = ?', [now(), user.id]);
    setAuthCookie(req, res, user);
    res.redirect('/');
  } catch (e) {
    res.redirect('/login?error=' + encodeURIComponent('Google sign-in failed'));
  }
});

/* ------------------------------------------------------------------ profile */
router.patch('/me', requireAuth, (req, res) => {
  const { username, bio, handle } = req.body || {};
  const updates = [];
  const params = [];
  if (username !== undefined) {
    if (String(username).trim().length < 2) return fail(res, 400, 'Username must be at least 2 characters');
    updates.push('username = ?');
    params.push(String(username).trim().slice(0, 60));
  }
  if (bio !== undefined) {
    updates.push('bio = ?');
    params.push(String(bio).slice(0, 600));
  }
  if (handle !== undefined) {
    const clean = String(handle).toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 24);
    if (clean.length < 3) return fail(res, 400, 'Handle must be at least 3 characters');
    const taken = get('SELECT id FROM users WHERE handle = ? AND id != ?', [clean, req.user.id]);
    if (taken) return fail(res, 409, 'That handle is already taken');
    updates.push('handle = ?');
    params.push(clean);
  }
  if (!updates.length) return fail(res, 400, 'Nothing to update');
  params.push(req.user.id);
  run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
  ok(res, { user: publicUser(get('SELECT * FROM users WHERE id = ?', [req.user.id])) });
});

router.post('/me/avatar', requireAuth, upload.single('image'), async (req, res) => {
  if (!req.file) return fail(res, 400, 'Image file required');
  if (!/^image\//.test(req.file.mimetype)) return fail(res, 400, 'File must be an image');
  const stored = await storeFile(req.file.path, req.file.originalname || 'avatar.jpg', {
    resourceType: 'image', folder: 'nexoratube/avatars',
  });
  run('UPDATE users SET avatar = ? WHERE id = ?', [stored.url, req.user.id]);
  ok(res, { user: publicUser(get('SELECT * FROM users WHERE id = ?', [req.user.id])), avatar: stored.url });
});

router.post('/me/banner', requireAuth, upload.single('image'), async (req, res) => {
  if (!req.file) return fail(res, 400, 'Image file required');
  if (!/^image\//.test(req.file.mimetype)) return fail(res, 400, 'File must be an image');
  const stored = await storeFile(req.file.path, req.file.originalname || 'banner.jpg', {
    resourceType: 'image', folder: 'nexoratube/banners',
  });
  run('UPDATE users SET banner = ? WHERE id = ?', [stored.url, req.user.id]);
  ok(res, { banner: stored.url });
});

/* ----------------------------------------------------------------- channels */
router.get('/channels/:id', (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ? OR handle = ?', [req.params.id, req.params.id]);
  if (!u) return fail(res, 404, 'Channel not found');
  const isOwner = req.user && req.user.id === u.id;
  const videos = all(
    `${VIDEO_SELECT} WHERE v.user_id = ? AND v.blocked = 0 ${isOwner ? '' : "AND v.visibility = 'public'"} AND v.kind = 'video' AND v.status = 'ready' ORDER BY v.created_at DESC LIMIT 60`,
    [u.id],
  ).map(mapVideo);
  const shorts = all(
    `${VIDEO_SELECT} WHERE v.user_id = ? AND v.blocked = 0 ${isOwner ? '' : "AND v.visibility = 'public'"} AND v.kind = 'short' AND v.status = 'ready' ORDER BY v.created_at DESC LIMIT 30`,
    [u.id],
  ).map(mapVideo);
  const subCount = get('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?', [u.id]).c;
  const subscribed = req.user
    ? !!get('SELECT 1 AS x FROM subscriptions WHERE channel_id = ? AND subscriber_id = ?', [u.id, req.user.id])
    : false;
  ok(res, {
    channel: { ...channelPublic(u) },
    videos,
    shorts,
    subscriberCount: subCount,
    subscribed,
    isOwner: !!isOwner,
  });
});

router.post('/channels/:id/subscribe', requireAuth, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ? OR handle = ?', [req.params.id, req.params.id]);
  if (!u) return fail(res, 404, 'Channel not found');
  if (u.id === req.user.id) return fail(res, 400, 'You cannot subscribe to your own channel');
  const existing = get('SELECT 1 AS x FROM subscriptions WHERE channel_id = ? AND subscriber_id = ?', [u.id, req.user.id]);
  if (existing) {
    run('DELETE FROM subscriptions WHERE channel_id = ? AND subscriber_id = ?', [u.id, req.user.id]);
  } else {
    run('INSERT INTO subscriptions(channel_id, subscriber_id, created_at) VALUES(?,?,?)', [u.id, req.user.id, now()]);
    notify(u.id, {
      actorId: req.user.id,
      type: 'subscription',
      title: `${req.user.username} subscribed to your channel`,
      link: `/channel/${u.handle}`,
    });
  }
  const count = get('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?', [u.id]).c;
  ok(res, { subscribed: !existing, subscriberCount: count });
});

router.get('/me/subscriptions', requireAuth, (req, res) => {
  const rows = all(
    `SELECT u.*, (SELECT COUNT(*) FROM subscriptions s2 WHERE s2.channel_id = u.id) AS subs
     FROM subscriptions s JOIN users u ON u.id = s.channel_id
     WHERE s.subscriber_id = ? ORDER BY s.created_at DESC`,
    [req.user.id],
  );
  ok(res, { channels: rows.map((u) => ({ ...publicUser(u), subscriberCount: u.subs })) });
});

router.get('/feed/subscriptions', requireAuth, (req, res) => {
  const rows = all(
    `${VIDEO_SELECT} WHERE v.user_id IN (SELECT channel_id FROM subscriptions WHERE subscriber_id = ?)
     AND v.visibility = 'public' AND v.blocked = 0 AND v.status = 'ready' AND v.kind = 'video'
     ORDER BY v.created_at DESC LIMIT 60`,
    [req.user.id],
  ).map(mapVideo);
  ok(res, { videos: rows });
});

/* ------------------------------------------------------------------- videos */
router.get('/videos', (req, res) => {
  const { category, sort = 'recent', kind = 'video', channel, limit = 24, offset = 0, visibility } = req.query;
  const where = ["v.visibility = 'public'", 'v.blocked = 0', "v.status = 'ready'"];
  const params = [];
  if (kind === 'short') where.push("v.kind = 'short'");
  else where.push("v.kind = 'video'");
  if (category && category !== 'All') {
    where.push('v.category = ?');
    params.push(String(category));
  }
  if (channel) {
    where.push('v.user_id = ?');
    params.push(String(channel));
  }
  if (visibility && req.user) {
    where.length = 0;
    where.push('v.user_id = ?');
    params.push(req.user.id);
    if (visibility !== 'all') {
      where.push('v.visibility = ?');
      params.push(String(visibility));
    }
  }
  const order =
    sort === 'trending' ? 'v.views DESC, v.created_at DESC'
      : sort === 'popular' ? 'like_count DESC, v.views DESC'
        : sort === 'oldest' ? 'v.created_at ASC'
          : 'v.created_at DESC';
  const lim = Math.min(Number(limit) || 24, 60);
  const off = Math.max(Number(offset) || 0, 0);
  const rows = all(`${VIDEO_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`, [
    ...params, lim, off,
  ]).map(mapVideo);
  const total = get(`SELECT COUNT(*) AS c FROM videos v WHERE ${where.join(' AND ')}`, params).c;
  ok(res, { videos: rows, total });
});

router.get('/videos/trending', (req, res) => {
  const rows = all(
    `${VIDEO_SELECT} WHERE v.visibility = 'public' AND v.blocked = 0 AND v.status = 'ready' AND v.kind = 'video'
     ORDER BY (v.views * 1.0 + like_count * 3.0) DESC, v.created_at DESC LIMIT ?`,
    [Math.min(Number(req.query.limit) || 12, 30)],
  ).map(mapVideo);
  ok(res, { videos: rows });
});

router.get('/videos/shorts', (req, res) => {
  const rows = all(
    `${VIDEO_SELECT} WHERE v.visibility = 'public' AND v.blocked = 0 AND v.status = 'ready' AND v.kind = 'short'
     ORDER BY v.created_at DESC, v.views DESC LIMIT ?`,
    [Math.min(Number(req.query.limit) || 20, 50)],
  ).map(mapVideo);
  ok(res, { videos: rows });
});

router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return ok(res, { videos: [], channels: [], total: 0 });
  const like = `%${q.toLowerCase()}%`;
  const rows = all(
    `${VIDEO_SELECT} WHERE v.visibility = 'public' AND v.blocked = 0 AND v.status = 'ready'
     AND (lower(v.title) LIKE ? OR lower(v.description) LIKE ? OR lower(v.category) LIKE ? OR lower(u.username) LIKE ? OR lower(u.handle) LIKE ?)
     ORDER BY v.views DESC, v.created_at DESC LIMIT 40`,
    [like, like, like, like, like],
  ).map(mapVideo);
  const channels = all(
    `SELECT * FROM users WHERE banned = 0 AND (lower(username) LIKE ? OR lower(handle) LIKE ?) LIMIT 6`,
    [like, like],
  ).map(channelPublic);
  ok(res, { videos: rows, channels, total: rows.length });
});

router.get('/videos/:id', (req, res) => {
  const v = getVideoRow(req.params.id);
  if (!v) return fail(res, 404, 'Video not found');
  if (!canView(v, req.user)) {
    if (v.visibility === 'private' && (!req.user || req.user.id !== v.user_id)) {
      return fail(res, 403, 'This video is private');
    }
    return fail(res, 404, 'Video not found');
  }
  const video = mapVideo(v);
  const related = all(
    `${VIDEO_SELECT} WHERE v.visibility = 'public' AND v.blocked = 0 AND v.status = 'ready' AND v.id != ?
     ${v.kind === 'short' ? "AND v.kind = 'short'" : "AND v.kind = 'video'"}
     ORDER BY (CASE WHEN v.category = ? THEN 0 ELSE 1 END), v.views DESC, v.created_at DESC LIMIT 20`,
    [v.id, v.category],
  ).map(mapVideo);

  let viewer = null;
  if (req.user) {
    const like = get('SELECT value FROM likes WHERE user_id = ? AND video_id = ?', [req.user.id, v.id]);
    const sub = get('SELECT 1 AS x FROM subscriptions WHERE channel_id = ? AND subscriber_id = ?', [v.user_id, req.user.id]);
    const wl = get('SELECT 1 AS x FROM watch_later WHERE user_id = ? AND video_id = ?', [req.user.id, v.id]);
    viewer = {
      liked: like?.value === 1,
      disliked: like?.value === -1,
      subscribed: !!sub,
      watchLater: !!wl,
      isOwner: req.user.id === v.user_id,
      isAdmin: req.user.role === 'admin',
    };
  }
  ok(res, {
    video,
    channel: channelPublic(get('SELECT * FROM users WHERE id = ?', [v.user_id])),
    subscriberCount: get('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?', [v.user_id]).c,
    related,
    viewer,
  });
});

router.post('/videos/:id/view', (req, res) => {
  const v = getVideoRow(req.params.id);
  if (!v || !canView(v, req.user)) return fail(res, 404, 'Video not found');
  bumpViews(v.id);
  if (req.user) {
    const duration = Number(req.body?.duration) || v.duration || 0;
    run(
      `INSERT INTO history(user_id, video_id, position, duration, watched_at) VALUES(?,?,0,?,?)
       ON CONFLICT(user_id, video_id) DO UPDATE SET watched_at = excluded.watched_at, duration = excluded.duration`,
      [req.user.id, v.id, duration, now()],
    );
  }
  ok(res, { ok: true, views: v.views + 1 });
});

router.post('/videos', requireAuth, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]), async (req, res) => {
  if (getSetting('allowUploads', true) === false && req.user.role !== 'admin') {
    return fail(res, 403, 'Uploads are currently disabled by the administrator');
  }
  const videoFile = req.files?.video?.[0];
  const thumbFile = req.files?.thumbnail?.[0];
  try {
    if (!videoFile) return fail(res, 400, 'A video file is required');
    const isVideo = /^video\//.test(videoFile.mimetype) || /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(videoFile.originalname || '');
    if (!isVideo) {
      await fsp.rm(videoFile.path, { force: true });
      return fail(res, 400, 'Uploaded file must be a video (mp4, webm, mov, mkv)');
    }
    const title = String(req.body.title || '').trim().slice(0, 140) || (videoFile.originalname || 'Untitled video').replace(/\.[a-z0-9]+$/i, '');
    const description = String(req.body.description || '').slice(0, 5000);
    const category = CATEGORIES.includes(req.body.category) ? req.body.category : 'Entertainment';
    const visibility = ['public', 'private', 'unlisted'].includes(req.body.visibility) ? req.body.visibility : 'public';
    const kind = req.body.kind === 'short' ? 'short' : 'video';

    let stored;
    try {
      stored = await storeFile(videoFile.path, videoFile.originalname || 'video.mp4', {
        resourceType: 'video', folder: 'nexoratube/videos',
      });
    } catch (e) {
      await fsp.rm(videoFile.path, { force: true }).catch(() => {});
      return fail(res, 502, `Video storage failed: ${e.message}`);
    }

    let thumbUrl = null;
    if (thumbFile) {
      if (!/^image\//.test(thumbFile.mimetype)) {
        await fsp.rm(thumbFile.path, { force: true }).catch(() => {});
        return fail(res, 400, 'Thumbnail must be an image');
      }
      const t = await storeFile(thumbFile.path, thumbFile.originalname || 'thumb.jpg', {
        resourceType: 'image', folder: 'nexoratube/thumbs',
      });
      thumbUrl = t.url;
    } else if (req.body.thumbnailData) {
      // Client-captured frame (data URL) when the server has no ffmpeg.
      try {
        const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/.exec(req.body.thumbnailData);
        if (m) {
          const buf = Buffer.from(m[2], 'base64');
          if (buf.length < 4 * 1024 * 1024) {
            const t = await storeBuffer(buf, `thumb.${m[1]}`, { resourceType: 'image', folder: 'nexoratube/thumbs' });
            thumbUrl = t.url;
          }
        }
      } catch { /* ignore */ }
    }

    const id = uid('v_');
    const duration = Number(req.body.duration) || 0;
    const width = Number(req.body.width) || 0;
    const height = Number(req.body.height) || 0;
    const sizes = [{ label: height ? `${Math.min(height, 2160)}p` : 'Source', height: height || 0, url: stored.url, source: true }];
    const ts = now();
    run(
      `INSERT INTO videos(id, user_id, title, description, category, visibility, kind, status, duration, width, height, src_url, thumb_url, sizes, views, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
      [id, req.user.id, title, description, category, visibility, kind, 'ready', duration, width, height, stored.url, thumbUrl, JSON.stringify(sizes), ts, ts],
    );

    const localFile = stored.provider === 'local' ? localPathFor(stored.key) : null;
    ok(res, { video: mapVideo(getVideoRow(id)), processing: !!localFile && (await hasFfmpeg()) });

    if (localFile && (await hasFfmpeg())) {
      run('UPDATE videos SET status = ? WHERE id = ?', ['processing', id]);
      setImmediate(() => processVideo(id, localFile, { needsThumb: !thumbUrl }));
    }
  } catch (e) {
    console.error('upload failed', e);
    fail(res, 500, e.message || 'Upload failed');
  }
});

router.patch('/videos/:id', requireAuth, upload.single('thumbnail'), async (req, res) => {
  const v = get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
  if (!v) return fail(res, 404, 'Video not found');
  if (v.user_id !== req.user.id && req.user.role !== 'admin') return fail(res, 403, 'Not your video');
  const updates = [];
  const params = [];
  if (req.body.title !== undefined) {
    const t = String(req.body.title).trim();
    if (!t) return fail(res, 400, 'Title cannot be empty');
    updates.push('title = ?');
    params.push(t.slice(0, 140));
  }
  if (req.body.description !== undefined) {
    updates.push('description = ?');
    params.push(String(req.body.description).slice(0, 5000));
  }
  if (req.body.category !== undefined && CATEGORIES.includes(req.body.category)) {
    updates.push('category = ?');
    params.push(req.body.category);
  }
  if (req.body.visibility !== undefined && ['public', 'private', 'unlisted'].includes(req.body.visibility)) {
    updates.push('visibility = ?');
    params.push(req.body.visibility);
  }
  if (req.file) {
    if (!/^image\//.test(req.file.mimetype)) return fail(res, 400, 'Thumbnail must be an image');
    const stored = await storeFile(req.file.path, req.file.originalname || 'thumb.jpg', {
      resourceType: 'image', folder: 'nexoratube/thumbs',
    });
    updates.push('thumb_url = ?');
    params.push(stored.url);
  }
  if (!updates.length) return fail(res, 400, 'Nothing to update');
  updates.push('updated_at = ?');
  params.push(now(), v.id);
  run(`UPDATE videos SET ${updates.join(', ')} WHERE id = ?`, params);
  ok(res, { video: mapVideo(getVideoRow(v.id)) });
});

router.delete('/videos/:id', requireAuth, async (req, res) => {
  const v = get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
  if (!v) return fail(res, 404, 'Video not found');
  if (v.user_id !== req.user.id && req.user.role !== 'admin') return fail(res, 403, 'Not your video');
  run('DELETE FROM likes WHERE video_id = ?', [v.id]);
  run('DELETE FROM comments WHERE video_id = ?', [v.id]);
  run('DELETE FROM playlist_items WHERE video_id = ?', [v.id]);
  run('DELETE FROM watch_later WHERE video_id = ?', [v.id]);
  run('DELETE FROM history WHERE video_id = ?', [v.id]);
  run('DELETE FROM view_daily WHERE video_id = ?', [v.id]);
  run('DELETE FROM videos WHERE id = ?', [v.id]);
  if (isLocalUrl(v.src_url)) await deleteStored(keyFromLocalUrl(v.src_url));
  if (isLocalUrl(v.thumb_url)) await deleteStored(keyFromLocalUrl(v.thumb_url));
  let sizes = [];
  try { sizes = JSON.parse(v.sizes || '[]'); } catch { sizes = []; }
  for (const s of sizes) {
    if (s.url !== v.src_url && isLocalUrl(s.url)) await deleteStored(keyFromLocalUrl(s.url));
  }
  ok(res, { ok: true });
});

/* --------------------------------------------------------------- social ops */
router.post('/videos/:id/like', requireAuth, (req, res) => {
  const v = get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
  if (!v) return fail(res, 404, 'Video not found');
  const value = Number(req.body?.value);
  if (![-1, 0, 1].includes(value)) return fail(res, 400, 'value must be 1, -1 or 0');
  const existing = get('SELECT value FROM likes WHERE user_id = ? AND video_id = ?', [req.user.id, v.id]);
  if (value === 0 || (existing && existing.value === value)) {
    run('DELETE FROM likes WHERE user_id = ? AND video_id = ?', [req.user.id, v.id]);
  } else {
    run(
      'INSERT INTO likes(user_id, video_id, value, created_at) VALUES(?,?,?,?) ON CONFLICT(user_id, video_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at',
      [req.user.id, v.id, value, now()],
    );
    if (value === 1 && v.user_id !== req.user.id) {
      notify(v.user_id, {
        actorId: req.user.id, type: 'like',
        title: `${req.user.username} liked "${v.title}"`,
        link: `/watch/${v.id}`,
      });
    }
  }
  const likes = get('SELECT COUNT(*) AS c FROM likes WHERE video_id = ? AND value = 1', [v.id]).c;
  const dislikes = get('SELECT COUNT(*) AS c FROM likes WHERE video_id = ? AND value = -1', [v.id]).c;
  const nowRow = get('SELECT value FROM likes WHERE user_id = ? AND video_id = ?', [req.user.id, v.id]);
  ok(res, { likeCount: likes, dislikeCount: dislikes, liked: nowRow?.value === 1, disliked: nowRow?.value === -1 });
});

function mapComment(c) {
  return {
    id: c.id,
    videoId: c.video_id,
    parentId: c.parent_id || null,
    text: c.deleted ? 'This comment was removed' : c.text,
    deleted: !!c.deleted,
    createdAt: c.created_at,
    author: { id: c.user_id, username: c.username, handle: c.handle, avatar: c.avatar },
  };
}

router.get('/videos/:id/comments', (req, res) => {
  const v = get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
  if (!v) return fail(res, 404, 'Video not found');
  const rows = all(
    `SELECT c.*, u.username, u.handle, u.avatar FROM comments c JOIN users u ON u.id = c.user_id
     WHERE c.video_id = ? ORDER BY c.created_at DESC`,
    [v.id],
  );
  const flat = rows.map(mapComment);
  const byParent = new Map();
  for (const c of flat) {
    if (!byParent.has(c.parentId)) byParent.set(c.parentId, []);
    byParent.get(c.parentId).push(c);
  }
  const roots = flat
    .filter((c) => !c.parentId)
    .map((c) => ({ ...c, replies: (byParent.get(c.id) || []).sort((a, b) => a.createdAt - b.createdAt) }));
  ok(res, { comments: roots, total: flat.filter((c) => !c.deleted).length });
});

router.post('/videos/:id/comments', requireAuth, (req, res) => {
  const v = get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
  if (!v) return fail(res, 404, 'Video not found');
  const text = String(req.body?.text || '').trim();
  if (!text) return fail(res, 400, 'Comment cannot be empty');
  let parentId = req.body?.parentId || null;
  if (parentId) {
    const p = get('SELECT * FROM comments WHERE id = ?', [parentId]);
    if (!p || p.video_id !== v.id) return fail(res, 400, 'Invalid parent comment');
    if (p.user_id !== req.user.id) {
      notify(p.user_id, {
        actorId: req.user.id, type: 'reply',
        title: `${req.user.username} replied to your comment`,
        body: text.slice(0, 120), link: `/watch/${v.id}`,
      });
    }
  }
  const id = uid('c_');
  run('INSERT INTO comments(id, video_id, user_id, parent_id, text, created_at) VALUES(?,?,?,?,?,?)', [
    id, v.id, req.user.id, parentId, text.slice(0, 2000), now(),
  ]);
  if (v.user_id !== req.user.id) {
    notify(v.user_id, {
      actorId: req.user.id, type: 'comment',
      title: `${req.user.username} commented on "${v.title}"`,
      body: text.slice(0, 120), link: `/watch/${v.id}`,
    });
  }
  const row = get(
    `SELECT c.*, u.username, u.handle, u.avatar FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    [id],
  );
  ok(res, { comment: mapComment(row) });
});

router.delete('/comments/:id', requireAuth, (req, res) => {
  const c = get('SELECT * FROM comments WHERE id = ?', [req.params.id]);
  if (!c) return fail(res, 404, 'Comment not found');
  if (c.user_id !== req.user.id && req.user.role !== 'admin') return fail(res, 403, 'Not allowed');
  run('DELETE FROM comments WHERE id = ? OR parent_id = ?', [c.id, c.id]);
  ok(res, { ok: true });
});

/* --------------------------------------------------------------- playlists */
router.get('/playlists', requireAuth, (req, res) => {
  const rows = all(
    `SELECT p.*, (SELECT COUNT(*) FROM playlist_items i WHERE i.playlist_id = p.id) AS item_count,
      (SELECT thumb_url FROM videos v JOIN playlist_items i ON i.video_id = v.id WHERE i.playlist_id = p.id ORDER BY i.added_at DESC LIMIT 1) AS cover
     FROM playlists p WHERE p.user_id = ? ORDER BY p.created_at DESC`,
    [req.user.id],
  );
  ok(res, {
    playlists: rows.map((p) => ({
      id: p.id, title: p.title, description: p.description || '', visibility: p.visibility,
      itemCount: p.item_count, cover: p.cover || null, createdAt: p.created_at,
    })),
  });
});

router.post('/playlists', requireAuth, (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return fail(res, 400, 'Playlist title is required');
  const id = uid('pl_');
  run('INSERT INTO playlists(id, user_id, title, description, visibility, created_at) VALUES(?,?,?,?,?,?)', [
    id, req.user.id, title.slice(0, 100), String(req.body?.description || '').slice(0, 500),
    req.body?.visibility === 'public' ? 'public' : 'private', now(),
  ]);
  ok(res, { playlist: { id, title, description: req.body?.description || '', visibility: 'private', itemCount: 0 } });
});

router.patch('/playlists/:id', requireAuth, (req, res) => {
  const p = get('SELECT * FROM playlists WHERE id = ?', [req.params.id]);
  if (!p) return fail(res, 404, 'Playlist not found');
  if (p.user_id !== req.user.id) return fail(res, 403, 'Not your playlist');
  const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 100) : p.title;
  const description = req.body?.description !== undefined ? String(req.body.description).slice(0, 500) : p.description;
  const visibility = ['public', 'private'].includes(req.body?.visibility) ? req.body.visibility : p.visibility;
  run('UPDATE playlists SET title = ?, description = ?, visibility = ? WHERE id = ?', [title, description, visibility, p.id]);
  ok(res, { ok: true });
});

router.delete('/playlists/:id', requireAuth, (req, res) => {
  const p = get('SELECT * FROM playlists WHERE id = ?', [req.params.id]);
  if (!p) return fail(res, 404, 'Playlist not found');
  if (p.user_id !== req.user.id) return fail(res, 403, 'Not your playlist');
  run('DELETE FROM playlist_items WHERE playlist_id = ?', [p.id]);
  run('DELETE FROM playlists WHERE id = ?', [p.id]);
  ok(res, { ok: true });
});

router.get('/playlists/:id', (req, res) => {
  const p = get('SELECT * FROM playlists WHERE id = ?', [req.params.id]);
  if (!p) return fail(res, 404, 'Playlist not found');
  if (p.visibility === 'private' && (!req.user || req.user.id !== p.user_id)) return fail(res, 403, 'Private playlist');
  const items = all(
    `${VIDEO_SELECT} JOIN playlist_items i ON i.video_id = v.id WHERE i.playlist_id = ? ORDER BY i.position ASC, i.added_at DESC`,
    [p.id],
  ).map(mapVideo);
  const owner = get('SELECT * FROM users WHERE id = ?', [p.user_id]);
  ok(res, {
    playlist: {
      id: p.id, title: p.title, description: p.description || '', visibility: p.visibility,
      createdAt: p.created_at, owner: { id: owner.id, username: owner.username, handle: owner.handle, avatar: owner.avatar },
      isOwner: !!req.user && req.user.id === p.user_id,
    },
    videos: items,
  });
});

router.post('/playlists/:id/items', requireAuth, (req, res) => {
  const p = get('SELECT * FROM playlists WHERE id = ?', [req.params.id]);
  if (!p) return fail(res, 404, 'Playlist not found');
  if (p.user_id !== req.user.id) return fail(res, 403, 'Not your playlist');
  const videoId = String(req.body?.videoId || '');
  if (!get('SELECT id FROM videos WHERE id = ?', [videoId])) return fail(res, 404, 'Video not found');
  const existing = get('SELECT 1 AS x FROM playlist_items WHERE playlist_id = ? AND video_id = ?', [p.id, videoId]);
  if (existing) return ok(res, { added: false, message: 'Already in playlist' });
  const pos = get('SELECT COALESCE(MAX(position), 0) AS m FROM playlist_items WHERE playlist_id = ?', [p.id]).m + 1;
  run('INSERT INTO playlist_items(playlist_id, video_id, position, added_at) VALUES(?,?,?,?)', [p.id, videoId, pos, now()]);
  ok(res, { added: true });
});

router.delete('/playlists/:id/items/:videoId', requireAuth, (req, res) => {
  const p = get('SELECT * FROM playlists WHERE id = ?', [req.params.id]);
  if (!p) return fail(res, 404, 'Playlist not found');
  if (p.user_id !== req.user.id) return fail(res, 403, 'Not your playlist');
  run('DELETE FROM playlist_items WHERE playlist_id = ? AND video_id = ?', [p.id, req.params.videoId]);
  ok(res, { ok: true });
});

/* ----------------------------------------------------- watch later / history */
router.get('/watch-later', requireAuth, (req, res) => {
  const rows = all(
    `${VIDEO_SELECT} JOIN watch_later w ON w.video_id = v.id WHERE w.user_id = ? ORDER BY w.added_at DESC`,
    [req.user.id],
  ).map(mapVideo);
  ok(res, { videos: rows });
});

router.post('/watch-later', requireAuth, (req, res) => {
  const videoId = String(req.body?.videoId || '');
  if (!get('SELECT id FROM videos WHERE id = ?', [videoId])) return fail(res, 404, 'Video not found');
  const existing = get('SELECT 1 AS x FROM watch_later WHERE user_id = ? AND video_id = ?', [req.user.id, videoId]);
  if (existing) run('DELETE FROM watch_later WHERE user_id = ? AND video_id = ?', [req.user.id, videoId]);
  else run('INSERT INTO watch_later(user_id, video_id, added_at) VALUES(?,?,?)', [req.user.id, videoId, now()]);
  ok(res, { saved: !existing });
});

router.get('/history', requireAuth, (req, res) => {
  const rows = all(
    `SELECT v.*, u.username AS channel_name, u.handle AS channel_handle, u.avatar AS channel_avatar,
       h.position AS watch_position, h.watched_at,
       (SELECT COUNT(*) FROM likes l WHERE l.video_id = v.id AND l.value = 1) AS like_count,
       (SELECT COUNT(*) FROM likes l WHERE l.video_id = v.id AND l.value = -1) AS dislike_count,
       (SELECT COUNT(*) FROM comments c WHERE c.video_id = v.id AND c.deleted = 0) AS comment_count
     FROM history h JOIN videos v ON v.id = h.video_id JOIN users u ON u.id = v.user_id
     WHERE h.user_id = ? ORDER BY h.watched_at DESC LIMIT 100`,
    [req.user.id],
  );
  ok(res, {
    videos: rows.map((r) => ({ ...mapVideo(r), watchPosition: r.watch_position || 0, watchedAt: r.watched_at })),
  });
});

router.post('/history', requireAuth, (req, res) => {
  const videoId = String(req.body?.videoId || '');
  if (!get('SELECT id FROM videos WHERE id = ?', [videoId])) return fail(res, 404, 'Video not found');
  run(
    `INSERT INTO history(user_id, video_id, position, duration, watched_at) VALUES(?,?,?,(SELECT duration FROM videos WHERE id = ?),?)
     ON CONFLICT(user_id, video_id) DO UPDATE SET position = excluded.position, watched_at = excluded.watched_at`,
    [req.user.id, videoId, Number(req.body?.position) || 0, videoId, now()],
  );
  ok(res, { ok: true });
});

router.delete('/history/:videoId', requireAuth, (req, res) => {
  run('DELETE FROM history WHERE user_id = ? AND video_id = ?', [req.user.id, req.params.videoId]);
  ok(res, { ok: true });
});

router.delete('/history', requireAuth, (req, res) => {
  run('DELETE FROM history WHERE user_id = ?', [req.user.id]);
  ok(res, { ok: true });
});

router.get('/liked', requireAuth, (req, res) => {
  const rows = all(
    `${VIDEO_SELECT} JOIN likes l ON l.video_id = v.id WHERE l.user_id = ? AND l.value = 1 ORDER BY l.created_at DESC`,
    [req.user.id],
  ).map(mapVideo);
  ok(res, { videos: rows });
});

/* ------------------------------------------------------------ notifications */
router.get('/notifications', requireAuth, (req, res) => {
  const rows = all(
    `SELECT n.*, u.username AS actor_name, u.avatar AS actor_avatar FROM notifications n
     LEFT JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 50`,
    [req.user.id],
  );
  const unread = get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0', [req.user.id]).c;
  ok(res, {
    unread,
    notifications: rows.map((n) => ({
      id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, read: !!n.read,
      createdAt: n.created_at, actor: n.actor_id ? { id: n.actor_id, username: n.actor_name, avatar: n.actor_avatar } : null,
    })),
  });
});

router.post('/notifications/read', requireAuth, (req, res) => {
  if (req.body?.id) run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', [req.body.id, req.user.id]);
  else run('UPDATE notifications SET read = 1 WHERE user_id = ?', [req.user.id]);
  ok(res, { ok: true });
});

/* ------------------------------------------------------------------ reports */
router.post('/reports', requireAuth, (req, res) => {
  const { targetType, targetId, reason, details } = req.body || {};
  if (!['video', 'comment', 'channel'].includes(targetType) || !targetId || !reason) {
    return fail(res, 400, 'targetType, targetId and reason are required');
  }
  run(
    'INSERT INTO reports(id, reporter_id, target_type, target_id, reason, details, status, created_at) VALUES(?,?,?,?,?,?,?,?)',
    [uid('r_'), req.user.id, targetType, String(targetId), String(reason).slice(0, 80), String(details || '').slice(0, 1000), 'open', now()],
  );
  ok(res, { ok: true });
});

/* ------------------------------------------------------------------- studio */
router.get('/studio/overview', requireAuth, (req, res) => {
  const uid_ = req.user.id;
  const totals = get(
    `SELECT COUNT(*) AS videos, COALESCE(SUM(views),0) AS views,
       (SELECT COUNT(*) FROM subscriptions WHERE channel_id = ?) AS subscribers,
       (SELECT COUNT(*) FROM likes l JOIN videos v2 ON v2.id = l.video_id WHERE v2.user_id = ? AND l.value = 1) AS likes,
       (SELECT COUNT(*) FROM comments c JOIN videos v3 ON v3.id = c.video_id WHERE v3.user_id = ? AND c.deleted = 0) AS comments
     FROM videos WHERE user_id = ?`,
    [uid_, uid_, uid_, uid_],
  );
  const topVideos = all(
    `${VIDEO_SELECT} WHERE v.user_id = ? ORDER BY v.views DESC LIMIT 10`,
    [uid_],
  ).map(mapVideo);
  const recentComments = all(
    `SELECT c.*, u.username, u.handle, u.avatar, v.title AS video_title, v.id AS vid
     FROM comments c JOIN videos v ON v.id = c.video_id JOIN users u ON u.id = c.user_id
     WHERE v.user_id = ? AND c.deleted = 0 ORDER BY c.created_at DESC LIMIT 10`,
    [uid_],
  ).map((c) => ({ ...mapComment(c), videoTitle: c.video_title }));
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
  const daily = days.map((d) => ({
    day: d,
    views: get(
      'SELECT COALESCE(SUM(count),0) AS c FROM view_daily WHERE day = ? AND video_id IN (SELECT id FROM videos WHERE user_id = ?)',
      [d, uid_],
    ).c,
  }));
  const subs = all(
    `SELECT u.id, u.username, u.handle, u.avatar, s.created_at FROM subscriptions s JOIN users u ON u.id = s.subscriber_id
     WHERE s.channel_id = ? ORDER BY s.created_at DESC LIMIT 10`,
    [uid_],
  );
  ok(res, {
    totals: { ...totals, videos: totals.videos || 0, views: totals.views || 0 },
    topVideos,
    recentComments,
    daily,
    recentSubscribers: subs.map((s) => ({ id: s.id, username: s.username, handle: s.handle, avatar: s.avatar, subscribedAt: s.created_at })),
  });
});

router.get('/studio/videos', requireAuth, (req, res) => {
  const rows = all(
    `${VIDEO_SELECT} WHERE v.user_id = ? ORDER BY v.created_at DESC LIMIT 200`,
    [req.user.id],
  ).map((v) => ({
    ...mapVideo(v),
    status: v.status,
    daily: all('SELECT day, count FROM view_daily WHERE video_id = ? ORDER BY day DESC LIMIT 7', [v.id]),
  }));
  ok(res, { videos: rows });
});

router.get('/studio/comments', requireAuth, (req, res) => {
  const rows = all(
    `SELECT c.*, u.username, u.handle, u.avatar, v.title AS video_title, v.user_id AS video_owner
     FROM comments c JOIN videos v ON v.id = c.video_id JOIN users u ON u.id = c.user_id
     WHERE v.user_id = ? ORDER BY c.created_at DESC LIMIT 100`,
    [req.user.id],
  );
  ok(res, { comments: rows.map((c) => ({ ...mapComment(c), videoTitle: c.video_title })) });
});

/* -------------------------------------------------------------------- admin */
router.get('/admin/overview', requireAdmin, (req, res) => {
  const users = get('SELECT COUNT(*) AS c FROM users').c;
  const videos = get('SELECT COUNT(*) AS c FROM videos').c;
  const views = get('SELECT COALESCE(SUM(views),0) AS v FROM videos').v;
  const comments = get('SELECT COUNT(*) AS c FROM comments WHERE deleted = 0').c;
  const openReports = get("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'").c;
  const subs = get('SELECT COUNT(*) AS c FROM subscriptions').c;
  const signups = [];
  for (let i = 13; i >= 0; i--) {
    const start = new Date(Date.now() - i * 86400000).setHours(0, 0, 0, 0);
    const end = start + 86400000;
    signups.push({ day: new Date(start).toISOString().slice(0, 10), count: get('SELECT COUNT(*) AS c FROM users WHERE created_at >= ? AND created_at < ?', [start, end]).c });
  }
  const topVideos = all(`${VIDEO_SELECT} ORDER BY v.views DESC LIMIT 8`, []).map(mapVideo);
  const topChannels = all(
    `SELECT u.*, (SELECT COUNT(*) FROM subscriptions s WHERE s.channel_id = u.id) AS subs,
       (SELECT COALESCE(SUM(views),0) FROM videos v WHERE v.user_id = u.id) AS views,
       (SELECT COUNT(*) FROM videos v WHERE v.user_id = u.id) AS vids
     FROM users u ORDER BY views DESC LIMIT 8`,
  );
  ok(res, {
    totals: { users, videos, views, comments, openReports, subscriptions: subs },
    signups,
    topVideos,
    topChannels: topChannels.map((u) => ({
      ...publicUser(u), subscriberCount: u.subs, totalViews: u.views, videoCount: u.vids,
    })),
  });
});

router.get('/admin/users', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = q
    ? all('SELECT * FROM users WHERE lower(email) LIKE ? OR lower(username) LIKE ? ORDER BY created_at DESC LIMIT 100', [`%${q}%`, `%${q}%`])
    : all('SELECT * FROM users ORDER BY created_at DESC LIMIT 100');
  ok(res, {
    users: rows.map((u) => ({
      ...publicUser(u),
      videoCount: get('SELECT COUNT(*) AS c FROM videos WHERE user_id = ?', [u.id]).c,
      subscriberCount: get('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?', [u.id]).c,
    })),
  });
});

router.patch('/admin/users/:id', requireAdmin, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', [req.params.id]);
  if (!u) return fail(res, 404, 'User not found');
  const { role, banned } = req.body || {};
  if (role !== undefined) {
    if (!['user', 'admin'].includes(role)) return fail(res, 400, 'Invalid role');
    if (u.id === req.user.id && role !== 'admin') return fail(res, 400, 'You cannot demote yourself');
    run('UPDATE users SET role = ? WHERE id = ?', [role, u.id]);
  }
  if (banned !== undefined) {
    if (u.id === req.user.id) return fail(res, 400, 'You cannot ban yourself');
    run('UPDATE users SET banned = ? WHERE id = ?', [banned ? 1 : 0, u.id]);
    if (banned) run('DELETE FROM subscriptions WHERE subscriber_id = ?', [u.id]);
  }
  ok(res, { user: publicUser(get('SELECT * FROM users WHERE id = ?', [u.id])) });
});

router.delete('/admin/users/:id', requireAdmin, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', [req.params.id]);
  if (!u) return fail(res, 404, 'User not found');
  if (u.id === req.user.id) return fail(res, 400, 'You cannot delete yourself');
  run('DELETE FROM videos WHERE user_id = ?', [u.id]);
  run('DELETE FROM subscriptions WHERE channel_id = ? OR subscriber_id = ?', [u.id, u.id]);
  run('DELETE FROM playlists WHERE user_id = ?', [u.id]);
  run('DELETE FROM watch_later WHERE user_id = ?', [u.id]);
  run('DELETE FROM history WHERE user_id = ?', [u.id]);
  run('DELETE FROM notifications WHERE user_id = ?', [u.id]);
  run('DELETE FROM users WHERE id = ?', [u.id]);
  ok(res, { ok: true });
});

router.get('/admin/channels', requireAdmin, (req, res) => {
  const rows = all(
    `SELECT u.*,
       (SELECT COUNT(*) FROM subscriptions s WHERE s.channel_id = u.id) AS subs,
       (SELECT COUNT(*) FROM videos v WHERE v.user_id = u.id) AS vids,
       (SELECT COALESCE(SUM(views),0) FROM videos v WHERE v.user_id = u.id) AS views
     FROM users u ORDER BY subs DESC LIMIT 100`,
  );
  ok(res, {
    channels: rows.map((u) => ({
      ...channelPublic(u), subscriberCount: u.subs, videoCount: u.vids, totalViews: u.views, banned: !!u.banned,
    })),
  });
});

router.get('/admin/videos', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = q
    ? all(`${VIDEO_SELECT} WHERE lower(v.title) LIKE ? OR lower(u.username) LIKE ? ORDER BY v.created_at DESC LIMIT 100`, [`%${q}%`, `%${q}%`])
    : all(`${VIDEO_SELECT} ORDER BY v.created_at DESC LIMIT 100`);
  ok(res, { videos: rows.map(mapVideo) });
});

router.post('/admin/videos/:id/block', requireAdmin, (req, res) => {
  const v = get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
  if (!v) return fail(res, 404, 'Video not found');
  const blocked = req.body?.blocked !== false;
  run('UPDATE videos SET blocked = ? WHERE id = ?', [blocked ? 1 : 0, v.id]);
  if (blocked && v.user_id !== req.user.id) {
    notify(v.user_id, {
      type: 'moderation',
      title: `Your video "${v.title}" was removed by a moderator`,
      link: '/studio',
    });
  }
  ok(res, { video: mapVideo(getVideoRow(v.id)) });
});

router.get('/admin/reports', requireAdmin, (req, res) => {
  const rows = all(
    `SELECT r.*, u.username AS reporter_name FROM reports r LEFT JOIN users u ON u.id = r.reporter_id ORDER BY r.created_at DESC LIMIT 200`,
  );
  ok(res, {
    reports: rows.map((r) => {
      let target = null;
      if (r.target_type === 'video') {
        const v = getVideoRow(r.target_id);
        target = v ? { title: v.title, channel: v.channel_name, thumbnail: v.thumb_url, blocked: !!v.blocked } : null;
      } else if (r.target_type === 'channel') {
        const c = get('SELECT username, handle FROM users WHERE id = ?', [r.target_id]);
        target = c ? { title: c.username, channel: c.handle } : null;
      } else if (r.target_type === 'comment') {
        const c = get('SELECT text FROM comments WHERE id = ?', [r.target_id]);
        target = c ? { title: c.text } : null;
      }
      return {
        id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details || '',
        status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
        reporter: r.reporter_name || 'Guest', target,
      };
    }),
  });
});

router.post('/admin/reports/:id', requireAdmin, (req, res) => {
  const r = get('SELECT * FROM reports WHERE id = ?', [req.params.id]);
  if (!r) return fail(res, 404, 'Report not found');
  const { status, action } = req.body || {};
  if (action === 'remove-content') {
    if (r.target_type === 'video') run('UPDATE videos SET blocked = 1 WHERE id = ?', [r.target_id]);
    if (r.target_type === 'comment') run('UPDATE comments SET deleted = 1 WHERE id = ?', [r.target_id]);
    if (r.target_type === 'channel') run('UPDATE users SET banned = 1 WHERE id = ?', [r.target_id]);
  }
  const next = ['open', 'resolved', 'dismissed'].includes(status) ? status : 'resolved';
  run('UPDATE reports SET status = ?, resolved_at = ? WHERE id = ?', [next, next === 'open' ? null : now(), r.id]);
  ok(res, { ok: true, status: next });
});

router.get('/admin/settings', requireAdmin, (req, res) => {
  const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = getSetting(k, DEFAULT_SETTINGS[k]);
  ok(res, { settings: out, integrations: { googleAuth: googleConfigured(), cloudinary: cloudinaryConfigured(), resend: resendConfigured() } });
});

router.put('/admin/settings', requireAdmin, (req, res) => {
  const body = req.body || {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (body[k] !== undefined) setSetting(k, body[k]);
  }
  const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = getSetting(k, DEFAULT_SETTINGS[k]);
  ok(res, { settings: out });
});

export default router;
