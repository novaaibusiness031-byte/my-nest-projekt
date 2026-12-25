import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, uploadWithProgress } from '../api';
import { useApp } from '../context';
import { Icon } from '../components';

export default function Upload() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { user, config, toast } = useApp();

  const [file, setFile] = useState(null);
  const [meta, setMeta] = useState(null); // {duration,width,height,poster}
  const [thumbFile, setThumbFile] = useState(null);
  const [thumbPreview, setThumbPreview] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    category: config.categories[0] || 'General',
    visibility: 'public',
    kind: params.get('kind') === 'short' ? 'short' : 'video',
  });
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState('idle'); // idle | uploading | processing | done
  const [error, setError] = useState('');
  const videoRef = useRef(null);
  const posterRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);

  const uploadsAllowed = user && (config.allowUploads || user.role === 'admin');

  const pickFile = (f) => {
    if (!f) return;
    setError('');
    if (!/^video\//.test(f.type) && !/\.(mp4|webm|mov|m4v|ogg|ogv|mkv)$/i.test(f.name)) {
      setError('Please choose a valid video file (MP4, WebM, MOV…)');
      return;
    }
    if (f.size > 500 * 1024 * 1024) {
      setError('Video is larger than the 500 MB limit');
      return;
    }
    setFile(f);
    setMeta(null);
    setForm((s) => ({ ...s, title: s.title || f.name.replace(/\.[^.]+$/, '').slice(0, 100) }));
  };

  const onVideoLoaded = (e) => {
    const v = e.currentTarget;
    const duration = Math.floor(v.duration || 0);
    const width = v.videoWidth;
    const height = v.videoHeight;
    // capture a poster frame at ~25% (or 1s) of the video
    let poster = '';
    try {
      const t = Math.min(Math.max(1, duration * 0.25), Math.max(1, duration - 0.5));
      v.currentTime = Math.min(t, duration || 1);
    } catch { /* ignore */ }
    const capture = () => {
      try {
        const canvas = document.createElement('canvas');
        const w = 640;
        const ratio = height / width || 0.5625;
        canvas.width = w;
        canvas.height = Math.round(w * ratio);
        canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
        poster = canvas.toDataURL('image/jpeg', 0.78);
      } catch { poster = ''; }
      setMeta({ duration, width, height, poster });
      // auto-classify vertical videos as Shorts unless the user already picked a kind explicitly
      if (!params.get('kind')) {
        setForm((s) => ({ ...s, kind: height > width ? 'short' : s.kind }));
      }
    };
    if (duration > 0) {
      v.onseeked = capture;
    } else {
      capture();
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!file) { setError('Select a video file first'); return; }
    if (!form.title.trim()) { setError('Add a title'); return; }
    setError('');
    setPhase('uploading');
    setProgress(0);
    try {
      const fd = new FormData();
      fd.append('video', file);
      fd.append('title', form.title.trim());
      fd.append('description', form.description);
      fd.append('category', form.category);
      fd.append('visibility', form.visibility);
      fd.append('kind', form.kind);
      if (meta) {
        fd.append('duration', String(meta.duration));
        fd.append('width', String(meta.width));
        fd.append('height', String(meta.height));
        if (!thumbFile && meta.poster) fd.append('thumbnailData', meta.poster);
      }
      if (thumbFile) fd.append('thumbnail', thumbFile);
      setPhase('processing');
      const res = await uploadWithProgress('/videos', fd, (p) => {
        setProgress(p);
        if (p >= 100) setPhase('processing');
      });
      setProgress(100);
      setPhase('done');
      toast('Video uploaded successfully', 'success');
      const v = res.video;
      setTimeout(() => {
        if (v.kind === 'short') nav(`/shorts/${v.id}`);
        else nav(`/watch/${v.id}`);
      }, 500);
    } catch (err) {
      setError(err.message || 'Upload failed');
      setPhase('idle');
    }
  };

  useEffect(() => {
    if (thumbFile) {
      const url = URL.createObjectURL(thumbFile);
      setThumbPreview(url);
      return () => URL.revokeObjectURL(url);
    }
    setThumbPreview(meta?.poster || '');
    return undefined;
  }, [thumbFile, meta]);

  if (!user) {
    return (
      <div className="page upload-page">
        <h1 className="page-title">Upload a video</h1>
        <p className="muted">You must be signed in to upload.</p>
        <Link to="/login?next=/upload" className="btn btn-primary">Sign in</Link>
      </div>
    );
  }

  if (!uploadsAllowed) {
    return (
      <div className="page upload-page">
        <h1 className="page-title">Upload a video</h1>
        <div className="alert error">Uploads are currently disabled by the administrator.</div>
      </div>
    );
  }

  return (
    <div className="page upload-page">
      <h1 className="page-title">Upload a video</h1>

      <form className="upload-layout" onSubmit={submit}>
        <div className="upload-col">
          {!file ? (
            <label
              className={`dropzone ${dragOver ? 'over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files?.[0]); }}
            >
              <input
                type="file"
                accept="video/*"
                className="sr-only"
                onChange={(e) => pickFile(e.target.files?.[0])}
                data-testid="file-input"
              />
              <div className="dropzone-icon"><Icon name="upload" size={40} /></div>
              <strong>Drag and drop a video here</strong>
              <span className="muted">or click to browse — MP4, WebM, MOV up to 500 MB</span>
            </label>
          ) : (
            <div className="upload-preview">
              <video
                ref={videoRef}
                src={URL.createObjectURL(file)}
                className="upload-video"
                controls
                preload="metadata"
                playsInline
                muted
                onLoadedMetadata={onVideoLoaded}
              />
              <div className="upload-file-row">
                <span className="file-name"><Icon name="video" size={16} /> {file.name}</span>
                <span className="muted">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => { setFile(null); setMeta(null); setThumbFile(null); setProgress(0); setPhase('idle'); }}
                  disabled={phase === 'uploading' || phase === 'processing'}
                >
                  Change file
                </button>
              </div>
              {meta && (
                <div className="muted small">
                  Duration {Math.floor(meta.duration / 60)}:{String(meta.duration % 60).padStart(2, '0')} · {meta.width}×{meta.height}
                  {meta.height > meta.width ? ' (vertical)' : ''}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="upload-col">
          <label className="field">
            <span>Title *</span>
            <input className="input" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="title-input" />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea className="textarea" rows={4} maxLength={5000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="row">
            <label className="field grow">
              <span>Category</span>
              <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {config.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="field grow">
              <span>Format</span>
              <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                <option value="video">Regular video</option>
                <option value="short">Short (vertical)</option>
              </select>
            </label>
          </div>
          <fieldset className="field">
            <legend>Visibility</legend>
            <div className="vis-options">
              {[
                { v: 'public', icon: 'eye', label: 'Public', hint: 'Everyone can watch' },
                { v: 'unlisted', icon: 'eyeOff', label: 'Unlisted', hint: 'Only people with the link' },
                { v: 'private', icon: 'lock', label: 'Private', hint: 'Only you can watch' },
              ].map((o) => (
                <label key={o.v} className={`vis-opt ${form.visibility === o.v ? 'on' : ''}`}>
                  <input type="radio" name="visibility" value={o.v} checked={form.visibility === o.v} onChange={() => setForm({ ...form, visibility: o.v })} />
                  <Icon name={o.icon} size={18} />
                  <span>
                    <strong>{o.label}</strong>
                    <small className="muted">{o.hint}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span>Custom thumbnail (optional)</span>
            <input
              type="file"
              accept="image/*"
              className="input file"
              onChange={(e) => setThumbFile(e.target.files?.[0] || null)}
            />
          </label>
          {thumbPreview && <img src={thumbPreview} alt="Thumbnail preview" className="upload-thumb" />}

          {error && <div className="alert error" data-testid="upload-error">{error}</div>}

          {(phase === 'uploading' || phase === 'processing') && (
            <div className="progress-block">
              <div className="progress-label">
                <span>{phase === 'uploading' ? 'Uploading' : 'Processing video…'}</span>
                <span>{progress}%</span>
              </div>
              <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
            </div>
          )}

          <div className="row end">
            <button type="submit" className="btn btn-primary btn-lg" disabled={!file || !form.title.trim() || phase === 'uploading' || phase === 'processing' || phase === 'done'} data-testid="upload-submit">
              {phase === 'uploading' || phase === 'processing' ? <><span className="spinner sm" /> {phase === 'uploading' ? 'Uploading…' : 'Processing…'}</> : <><Icon name="upload" size={18} /> Publish video</>}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
