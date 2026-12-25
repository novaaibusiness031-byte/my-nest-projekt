// Video processing: probe metadata, generate poster thumbnail, optional extra renditions.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { get, run, uid } from './db.js';
import { storeFile } from './storage.js';

let ffmpegAvailable = null;
export async function hasFfmpeg() {
  if (ffmpegAvailable !== null) return ffmpegAvailable;
  ffmpegAvailable = await new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-version']);
    p.on('error', () => resolve(false));
    p.on('exit', (code) => resolve(code === 0));
  });
  return ffmpegAvailable;
}

function runCmd(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args);
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', () => resolve({ code: -1, out, err }));
    p.on('exit', (code) => resolve({ code, out, err }));
  });
}

export async function probeVideo(filePath) {
  if (!(await hasFfmpeg())) return null;
  const { code, out } = await runCmd('ffprobe', [
    '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath,
  ]);
  if (code !== 0) return null;
  try {
    const data = JSON.parse(out);
    const v = (data.streams || []).find((s) => s.codec_type === 'video');
    const dur = parseFloat(data.format?.duration || v?.duration || '0');
    return {
      duration: Number.isFinite(dur) ? dur : 0,
      width: v?.width || 0,
      height: v?.height || 0,
      hasAudio: (data.streams || []).some((s) => s.codec_type === 'audio'),
    };
  } catch {
    return null;
  }
}

export async function grabThumbnail(filePath, atSec = 1) {
  if (!(await hasFfmpeg())) return null;
  const tmp = path.join(os.tmpdir(), `nx-thumb-${uid()}.jpg`);
  const { code } = await runCmd('ffmpeg', [
    '-ss', String(atSec), '-i', filePath, '-frames:v', '1', '-vf', 'scale=1280:-2',
    '-q:v', '4', '-y', tmp,
  ]);
  if (code !== 0 || !fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
    await runCmd('ffmpeg', ['-i', filePath, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '4', '-y', tmp]);
  }
  return fs.existsSync(tmp) && fs.statSync(tmp).size > 0 ? tmp : null;
}

export async function transcodeRendition(filePath, height) {
  if (!(await hasFfmpeg())) return null;
  const tmp = path.join(os.tmpdir(), `nx-rend-${height}-${uid()}.mp4`);
  const { code } = await runCmd('ffmpeg', [
    '-i', filePath, '-vf', `scale=-2:${height}`, '-c:v', 'libx264', '-preset', 'veryfast',
    '-crf', '27', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-y', tmp,
  ]);
  return code === 0 && fs.existsSync(tmp) ? tmp : null;
}

function labelForHeight(h) {
  if (h >= 2160) return '2160p';
  if (h >= 1440) return '1440p';
  if (h >= 1080) return '1080p';
  if (h >= 720) return '720p';
  if (h >= 480) return '480p';
  if (h >= 360) return '360p';
  return `${h}p`;
}

/**
 * Background post-upload processing: fills in duration/dimensions,
 * generates a thumbnail if missing, and extra quality renditions.
 */
export async function processVideo(videoId, localPath, { needsThumb = true, skipRenditions = false } = {}) {
  try {
    const info = await probeVideo(localPath);
    const updates = [];
    const params = [];

    if (info) {
      updates.push('duration = ?', 'width = ?', 'height = ?');
      params.push(info.duration, info.width, info.height);
    }

    const video = get('SELECT * FROM videos WHERE id = ?', [videoId]);
    if (!video) return;

    let sizes = [];
    try {
      sizes = JSON.parse(video.sizes || '[]');
    } catch {
      sizes = [];
    }
    const srcHeight = info?.height || video.height || 0;
    if (srcHeight > 0 && !sizes.some((s) => s.url === video.src_url)) {
      sizes.unshift({ label: labelForHeight(srcHeight), height: srcHeight, url: video.src_url, source: true });
    }

    if (needsThumb && !video.thumb_url && fs.existsSync(localPath)) {
      const thumbTmp = await grabThumbnail(localPath, Math.min(2, (info?.duration || 3) / 3));
      if (thumbTmp) {
        const stored = await storeFile(thumbTmp, 'thumb.jpg', { resourceType: 'image', folder: 'nexoratube/thumbs' });
        updates.push('thumb_url = ?');
        params.push(stored.url);
      }
    }

    // Extra renditions for quality selection when the source is large enough.
    const wantHeights = [720, 480].filter((h) => srcHeight > h + 30).slice(0, 2);
    if (!skipRenditions && wantHeights.length && video.kind !== 'short') {
      for (const h of wantHeights) {
        const tmp = await transcodeRendition(localPath, h);
        if (!tmp) continue;
        try {
          const stored = await storeFile(tmp, `rendition-${h}.mp4`, {
            resourceType: 'video',
            folder: 'nexoratube/renditions',
          });
          sizes.push({ label: `${h}p`, height: h, url: stored.url, source: false });
        } catch {
          /* keep going */
        }
      }
      sizes.sort((a, b) => b.height - a.height);
    }

    updates.push('sizes = ?', 'status = ?', 'updated_at = ?');
    params.push(JSON.stringify(sizes), 'ready', Date.now(), videoId);
    run(`UPDATE videos SET ${updates.join(', ')} WHERE id = ?`, params);
  } catch (err) {
    console.error('processVideo failed', videoId, err?.message);
    run('UPDATE videos SET status = ?, updated_at = ? WHERE id = ?', ['ready', Date.now(), videoId]);
  }
}
