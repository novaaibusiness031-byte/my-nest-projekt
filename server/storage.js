// Media storage: local disk (default) or Cloudinary when credentials exist.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { UPLOADS_DIR } from './db.js';

const CLOUD = process.env.CLOUDINARY_CLOUD_NAME || '';
const CLOUD_KEY = process.env.CLOUDINARY_API_KEY || '';
const CLOUD_SECRET = process.env.CLOUDINARY_API_SECRET || '';

export const cloudinaryConfigured = () => Boolean(CLOUD && CLOUD_KEY && CLOUD_SECRET);

function safeName(original) {
  const ext = path.extname(original || '').toLowerCase().slice(0, 10);
  return crypto.randomBytes(12).toString('hex') + ext;
}

function cloudinarySign(params) {
  const toSign = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(toSign + CLOUD_SECRET).digest('hex');
}

async function cloudinaryUpload(localPath, { resourceType = 'image', folder = 'nexoratube', publicId } = {}) {
  const params = {
    folder,
    timestamp: Math.floor(Date.now() / 1000),
    ...(publicId ? { public_id: publicId } : {}),
  };
  const signature = cloudinarySign(params);
  const buf = await fsp.readFile(localPath);
  const fd = new FormData();
  for (const [k, v] of Object.entries(params)) fd.append(k, String(v));
  fd.append('api_key', CLOUD_KEY);
  fd.append('signature', signature);
  fd.append('file', new Blob([buf]), path.basename(localPath));
  const url = `https://api.cloudinary.com/v1_1/${CLOUD}/${resourceType}/upload`;
  const resp = await fetch(url, { method: 'POST', body: fd });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data?.error?.message || `Cloudinary upload failed (${resp.status})`);
  return { url: data.secure_url, key: data.public_id, provider: 'cloudinary' };
}

/**
 * Persist a file (given by its temp disk path) and return {url, key, provider}.
 */
export async function storeFile(tmpPath, originalName, { resourceType = 'image', folder = 'nexoratube' } = {}) {
  if (cloudinaryConfigured()) {
    const out = await cloudinaryUpload(tmpPath, { resourceType, folder });
    await fsp.rm(tmpPath, { force: true });
    return out;
  }
  const name = safeName(originalName);
  const dest = path.join(UPLOADS_DIR, name);
  try {
    await fsp.rename(tmpPath, dest);
  } catch {
    await fsp.copyFile(tmpPath, dest);
    await fsp.rm(tmpPath, { force: true });
  }
  return { url: `/media/${name}`, key: name, provider: 'local' };
}

export async function storeBuffer(buffer, originalName, { resourceType = 'image', folder = 'nexoratube' } = {}) {
  const name = safeName(originalName);
  const dest = path.join(UPLOADS_DIR, name);
  await fsp.writeFile(dest, buffer);
  if (cloudinaryConfigured()) {
    const out = await cloudinaryUpload(dest, { resourceType, folder });
    await fsp.rm(dest, { force: true });
    return out;
  }
  return { url: `/media/${name}`, key: name, provider: 'local' };
}

export async function deleteStored(key, provider = 'local') {
  if (!key) return;
  if (provider === 'cloudinary') {
    if (!cloudinaryConfigured()) return;
    const timestamp = Math.floor(Date.now() / 1000);
    const sig = cloudinarySign({ public_id: key, timestamp });
    for (const rt of ['video', 'image']) {
      try {
        await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/${rt}/destroy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ public_id: key, api_key: CLOUD_KEY, timestamp, signature: sig }),
        });
      } catch {
        /* best effort */
      }
    }
    return;
  }
  const p = path.join(UPLOADS_DIR, path.basename(key));
  await fsp.rm(p, { force: true });
}

export function localPathFor(key) {
  if (!key) return null;
  if (/^https?:\/\//i.test(key)) return null;
  const p = path.join(UPLOADS_DIR, path.basename(key));
  return fs.existsSync(p) ? p : null;
}

export function isLocalUrl(url) {
  return typeof url === 'string' && url.startsWith('/media/');
}

export function keyFromLocalUrl(url) {
  if (!isLocalUrl(url)) return null;
  return decodeURIComponent(url.replace('/media/', '').split('?')[0]);
}
