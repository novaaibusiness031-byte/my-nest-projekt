// SQLite persistence layer (node-sqlite3-wasm: pure WASM, no native build).
import sqlite from 'node-sqlite3-wasm';
const { Database } = sqlite;
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'nexoratube.sqlite');

export const db = new Database(DB_PATH);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password_hash TEXT,
  username TEXT NOT NULL,
  handle TEXT UNIQUE NOT NULL,
  avatar TEXT,
  banner TEXT,
  bio TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  google_id TEXT,
  banned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE TABLE IF NOT EXISTS password_resets (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Entertainment',
  visibility TEXT NOT NULL DEFAULT 'public',
  kind TEXT NOT NULL DEFAULT 'video',
  status TEXT NOT NULL DEFAULT 'ready',
  duration REAL NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  src_url TEXT,
  thumb_url TEXT,
  sizes TEXT DEFAULT '[]',
  views INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_videos_user ON videos(user_id);
CREATE INDEX IF NOT EXISTS idx_videos_created ON videos(created_at);
CREATE TABLE IF NOT EXISTS likes (
  user_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  value INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, video_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  parent_id TEXT,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_comments_video ON comments(video_id);
CREATE TABLE IF NOT EXISTS subscriptions (
  channel_id TEXT NOT NULL,
  subscriber_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (channel_id, subscriber_id)
);
CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS playlist_items (
  playlist_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, video_id)
);
CREATE TABLE IF NOT EXISTS watch_later (
  user_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, video_id)
);
CREATE TABLE IF NOT EXISTS history (
  user_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  position REAL NOT NULL DEFAULT 0,
  duration REAL NOT NULL DEFAULT 0,
  watched_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, video_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  actor_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  link TEXT DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS view_daily (
  video_id TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (video_id, day)
);
`);

export const uid = (prefix = '') =>
  prefix + crypto.randomBytes(9).toString('base64url');

export const now = () => Date.now();

export function run(sql, params = []) {
  const st = db.prepare(sql);
  try {
    return st.run(params);
  } finally {
    st.finalize();
  }
}

export function get(sql, params = []) {
  const st = db.prepare(sql);
  try {
    return st.get(params) || null;
  } finally {
    st.finalize();
  }
}

export function all(sql, params = []) {
  const st = db.prepare(sql);
  try {
    return st.all(params) || [];
  } finally {
    st.finalize();
  }
}

export function getSetting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', [key]);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

export function setSetting(key, value) {
  const v = typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value);
  run(
    'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, v],
  );
}

export function notify(userId, { actorId = null, type, title, body = '', link = '' }) {
  if (!userId) return;
  run(
    'INSERT INTO notifications(id, user_id, actor_id, type, title, body, link, read, created_at) VALUES(?,?,?,?,?,?,?,0,?)',
    [uid('nt_'), userId, actorId, type, title, body, link, now()],
  );
}

export const DEFAULT_SETTINGS = {
  siteName: 'NEXORATUBE',
  logoText: 'SHAHIN TUBE',
  tagline: 'Watch. Create. Share.',
  allowSignups: true,
  allowUploads: true,
  maintenanceMode: false,
  featuredBanner: '',
};

for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
  if (get('SELECT key FROM settings WHERE key = ?', [k]) === null) setSetting(k, v);
}

export function ensureFirstUserAdmin(userId) {
  const count = get('SELECT COUNT(*) AS c FROM users WHERE role = ?', ['admin']);
  if (!count || count.c === 0) {
    run('UPDATE users SET role = ? WHERE id = ?', ['admin', userId]);
    return true;
  }
  return false;
}
