import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { get, run, uid, now, getSetting, setSetting } from './db.js';

function secret() {
  let s = process.env.JWT_SECRET;
  if (!s) {
    s = getSetting('_jwtSecret');
    if (!s) {
      s = crypto.randomBytes(48).toString('hex');
      setSetting('_jwtSecret', s);
    }
  }
  return s;
}

export const COOKIE = 'nx_token';
const MAX_AGE = 30 * 24 * 3600 * 1000;

export function hashPassword(pw) {
  return bcrypt.hashSync(pw, 10);
}
export function verifyPassword(pw, hash) {
  if (!hash) return false;
  try {
    return bcrypt.compareSync(pw, hash);
  } catch {
    return false;
  }
}

export function signToken(user) {
  return jwt.sign({ uid: user.id }, secret(), { expiresIn: '30d' });
}

export function readToken(token) {
  try {
    return jwt.verify(token, secret());
  } catch {
    return null;
  }
}

export function setAuthCookie(req, res, user) {
  const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  res.cookie(COOKIE, signToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    secure: String(proto).includes('https'),
    maxAge: MAX_AGE,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

/* ---------------------------------------------------------- channels helpers */
export function parseLinks(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((l) => l && typeof l === 'object')
      .map((l) => ({ label: String(l.label || '').trim().slice(0, 60), url: String(l.url || '').trim().slice(0, 300) }))
      .filter((l) => l.url && (/^https?:\/\//i.test(l.url) || l.url.startsWith('/')))
      .slice(0, 10);
  } catch {
    return [];
  }
}

const CHANNEL_SELECT = `SELECT c.*, u.username AS owner_username, u.handle AS owner_handle,
  u.avatar AS owner_avatar, u.banner AS owner_banner, u.email AS owner_email,
  u.role AS owner_role, u.banned AS owner_banned, u.created_at AS owner_created_at
  FROM channels c JOIN users u ON u.id = c.user_id`;

export function channelByUserId(userId) {
  return get(`${CHANNEL_SELECT} WHERE c.user_id = ?`, [userId]);
}

export function getChannelRow(idOrHandle) {
  if (!idOrHandle) return null;
  const raw = String(idOrHandle);
  return (
    get(`${CHANNEL_SELECT} WHERE c.id = ?`, [raw]) ||
    get(`${CHANNEL_SELECT} WHERE c.handle = ?`, [raw.toLowerCase()]) ||
    get(`${CHANNEL_SELECT} WHERE u.handle = ?`, [raw.toLowerCase()]) ||
    get(`${CHANNEL_SELECT} WHERE c.user_id = ?`, [raw])
  );
}

export function channelPublic(c) {
  if (!c) return null;
  const subs = get('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?', [c.id]);
  const vids = get(
    "SELECT COUNT(*) AS c FROM videos WHERE user_id = ? AND visibility = 'public' AND blocked = 0 AND status = 'ready'",
    [c.user_id],
  );
  const views = get(
    "SELECT COALESCE(SUM(views),0) AS v FROM videos WHERE user_id = ? AND visibility = 'public' AND blocked = 0",
    [c.user_id],
  );
  return {
    id: c.id,
    ownerId: c.user_id,
    name: c.name,
    username: c.name,
    handle: c.handle,
    avatar: c.avatar || c.owner_avatar || null,
    banner: c.banner || c.owner_banner || null,
    description: c.description || '',
    bio: c.description || '',
    links: parseLinks(c.links),
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    subscriberCount: subs ? subs.c : 0,
    videoCount: vids ? vids.c : 0,
    totalViews: views ? views.v : 0,
    owner: {
      id: c.user_id,
      username: c.owner_username,
      handle: c.owner_handle,
      avatar: c.owner_avatar || null,
    },
  };
}

export function channelPublicForUser(userId) {
  return channelPublic(channelByUserId(userId));
}

export function publicUser(u) {
  if (!u) return null;
  const ch = channelByUserId(u.id);
  const cp = ch ? channelPublic(ch) : null;
  return {
    id: u.id,
    email: u.email || null,
    username: u.username,
    handle: u.handle,
    avatar: u.avatar || null,
    banner: u.banner || null,
    bio: u.bio || '',
    role: u.role,
    banned: !!u.banned,
    createdAt: u.created_at,
    subscriberCount: cp ? cp.subscriberCount : 0,
    channel: cp,
  };
}

export function publicAccount(u) {
  const p = publicUser(u);
  if (!p) return null;
  delete p.email;
  delete p.role;
  delete p.banned;
  return p;
}

export function attachUser(req, _res, next) {
  const token = req.cookies?.[COOKIE] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  req.user = null;
  if (token) {
    const payload = readToken(token);
    if (payload?.uid) {
      const u = get('SELECT * FROM users WHERE id = ?', [payload.uid]);
      if (u && !u.banned) req.user = u;
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  next();
}

/* ------------------------------------------------------------- handle rules */
export function usernameTaken(username, exceptUserId = null) {
  const name = String(username || '').trim().toLowerCase();
  if (!name) return false;
  const row = exceptUserId
    ? get('SELECT id FROM users WHERE lower(username) = ? AND id != ?', [name, exceptUserId])
    : get('SELECT id FROM users WHERE lower(username) = ?', [name]);
  return !!row;
}

export function handleTaken(handle, exceptUserId = null) {
  const h = String(handle || '').trim().toLowerCase();
  if (!h) return false;
  const u = exceptUserId
    ? get('SELECT id FROM users WHERE (handle = ? OR lower(username) = ?) AND id != ?', [h, h, exceptUserId])
    : get('SELECT id FROM users WHERE handle = ? OR lower(username) = ?', [h, h]);
  if (u) return true;
  const ch = exceptUserId
    ? get('SELECT id FROM channels WHERE handle = ? AND user_id != ?', [h, exceptUserId])
    : get('SELECT id FROM channels WHERE handle = ?', [h]);
  return !!ch;
}

export function slugHandle(name) {
  const base = String(name || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_.]+/g, '')
    .slice(0, 24) || 'user';
  let h = base;
  let i = 1;
  while (handleTaken(h)) {
    h = `${base}${i++}`;
  }
  return h;
}

export function uniqueChannelHandle(name, exceptUserId = null) {
  const base =
    String(name || 'channel')
      .toLowerCase()
      .replace(/[^a-z0-9_.]+/g, '')
      .slice(0, 24) || 'channel';
  let h = base;
  let i = 1;
  while (handleTaken(h, exceptUserId)) h = `${base}${i++}`;
  return h;
}

/* ------------------------------------------------------------ channel record */
export function ensureChannelForUser(u) {
  const existing = get('SELECT * FROM channels WHERE user_id = ?', [u.id]);
  if (existing) return existing;
  const handle = slugHandle(u.username || u.handle || 'user');
  run(
    'INSERT INTO channels(id, user_id, name, handle, description, avatar, banner, links, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    [uid('ch_'), u.id, u.username || handle, handle, u.bio || '', null, null, '[]', u.created_at || now(), now()],
  );
  return get('SELECT * FROM channels WHERE user_id = ?', [u.id]);
}

export function createUser({ email, password, username, googleId = null, avatar = null }) {
  const id = uid('u_');
  let hash = null;
  if (password) hash = hashPassword(password);
  const handle = slugHandle(username || (email ? email.split('@')[0] : 'user'));
  run(
    'INSERT INTO users(id, email, password_hash, username, handle, avatar, role, google_id, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    [id, email || null, hash, username || handle, handle, avatar, 'user', googleId, now()],
  );
  const adminCount = get('SELECT COUNT(*) AS c FROM users WHERE role = ?', ['admin']);
  if (adminCount && adminCount.c === 0) {
    run('UPDATE users SET role = ? WHERE id = ?', ['admin', id]);
  }
  const created = get('SELECT * FROM users WHERE id = ?', [id]);
  ensureChannelForUser(created);
  return created;
}

export const googleConfigured = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const resendConfigured = () => Boolean(process.env.RESEND_API_KEY);
