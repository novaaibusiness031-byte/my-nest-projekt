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

export function publicUser(u) {
  if (!u) return null;
  const subs = get('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?', [u.id]);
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
    subscriberCount: subs ? subs.c : 0,
  };
}

export function channelPublic(u) {
  const p = publicUser(u);
  if (!p) return null;
  delete p.email;
  delete p.role;
  delete p.banned;
  const vids = get(
    "SELECT COUNT(*) AS c FROM videos WHERE user_id = ? AND visibility = 'public' AND blocked = 0 AND status = 'ready'",
    [u.id],
  );
  const views = get(
    "SELECT COALESCE(SUM(views),0) AS v FROM videos WHERE user_id = ? AND visibility = 'public' AND blocked = 0",
    [u.id],
  );
  return { ...p, videoCount: vids ? vids.c : 0, totalViews: views ? views.v : 0 };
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

export function slugHandle(name) {
  const base = String(name || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_.]+/g, '')
    .slice(0, 24) || 'user';
  let h = base;
  let i = 1;
  while (get('SELECT id FROM users WHERE handle = ?', [h])) {
    h = `${base}${i++}`;
  }
  return h;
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
  return get('SELECT * FROM users WHERE id = ?', [id]);
}

export const googleConfigured = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const resendConfigured = () => Boolean(process.env.RESEND_API_KEY);
