import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, fmtCount, fmtDuration, fmtTime, fmtViews, gradFor } from './api';
import { useApp } from './context';

/* ------------------------------------------------------------------- icons */
const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  shorts: 'M8 4.5v15l11-7.5z',
  subs: 'M4 6h16M4 12h16M4 18h10M18 16v6M15 19h6',
  history: 'M12 7v5l3 2M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3 4v5h5',
  playlist: 'M4 6h11M4 11h11M4 16h7M16 14l5 3-5 3z',
  watchlater: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  liked: 'M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm0 0 4.2-7.6a1.6 1.6 0 0 1 3 .7V9h5.3a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 18.1 20H7',
  dislike: 'M17 13V4h3a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1zm0 0-4.2 7.6a1.6 1.6 0 0 1-3-.7V15H4.5a2 2 0 0 1-2-2.4l1.4-7A2 2 0 0 1 5.9 4H17',
  trending: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  gaming: 'M7 12h4M9 10v4M16.5 11.5h.01M19 14.5h.01M7 7h10a5 5 0 0 1 5 5v1a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4v-1a5 5 0 0 1 5-5z',
  tech: 'M4 5h16v10H4zM9 19h6M12 15v4',
  upload: 'M12 16V4M7 9l5-5 5 5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  bell: 'M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6M10 21h4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5 21 21',
  menu: 'M3 6h18M3 12h18M3 18h18',
  sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M18.4 5.6l1.4-1.4M4.2 19.8l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  volume: 'M4 9h3l5-4v14l-5-4H4zM16 8.5a5 5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12',
  mute: 'M4 9h3l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 14.6H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.7 8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9.4 3V3a2 2 0 1 1 4 0v.1A1.6 1.6 0 0 0 16 4.7l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
  fullscreen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  exitfull: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  pip: 'M3 5h18v10h-8M3 15v4h7M6 6h6v5H6z',
  share: 'M14 4h6v6M20 4l-9 9M18 15v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4',
  save: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  edit: 'M4 20h4l10-10-4-4L4 16zM14 6l4 4',
  check: 'M5 13l4 4 10-10',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronLeft: 'M15 6l-6 6 6 6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff: 'M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M6.5 6.9C4 8.5 2 12 2 12s4 7 10 7c1.8 0 3.4-.6 4.8-1.4M9.9 5.2A9.6 9.6 0 0 1 12 5c6 0 10 7 10 7s-1 1.8-2.6 3.4',
  user: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0',
  flag: 'M5 3v18M5 4h11l-2 4 2 4H5',
  studio: 'M4 20h16M7 16V9M12 16V5M17 16v-7',
  admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  logout: 'M4 5h9v14H4zM13 12h8M18 8l3 4-3 4',
  screen: 'M4 4h16v12H4zM8 20h8M12 16v4',
  category: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  login: 'M13 5H5v14h8M13 12h8M18 8l3 4-3 4',
  like: 'M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm0 0 4.2-7.6a1.6 1.6 0 0 1 3 .7V9h5.3a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 18.1 20H7',
  comment: 'M4 5h16v11H8l-4 4z',
  bookmark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  chevronUp: 'M6 15l6-6 6 6',
  video: 'M4 4h16v12H4zM8 20h8M12 16v4',
  subscriptions: 'M4 6h16M4 12h16M4 18h10M18 16v6M15 19h6',
  watchLater: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
};

export function Icon({ name, size = 22, className = '' }) {
  return (
    <svg
      className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name] || PATHS.home} />
    </svg>
  );
}

/* ------------------------------------------------------------------ avatar */
export function Avatar({ user, size = 'md', link = false }) {
  const name = user?.username || 'User';
  const initials = name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const el = user?.avatar
    ? <img className={`avatar avatar-${size}`} src={user.avatar} alt={name} loading="lazy" />
    : (
      <span className={`avatar avatar-${size} avatar-fallback`} aria-label={name}>
        {initials || 'U'}
      </span>
    );
  if (link && user?.handle) return <Link to={`/channel/${user.handle}`} className="avatar-link">{el}</Link>;
  return el;
}

/* --------------------------------------------------------------- video card */
export function VideoCard({ video, onRemove, horizontal = false }) {
  if (!video) return null;
  return (
    <div className={`card ${horizontal ? 'card-h' : ''}`} data-video-id={video.id}>
      <Link to={`/watch/${video.id}`} className="thumb" aria-label={video.title}>
        {video.thumbnail
          ? <img src={video.thumbnail} alt="" loading="lazy" className="thumb-img" />
          : <div className="thumb-placeholder" style={{ background: gradFor(video.id) }}><Icon name="play" size={28} /></div>}
        {video.duration > 0 && <span className="duration-badge">{fmtDuration(video.duration)}</span>}
        {video.visibility !== 'public' && (
          <span className="vis-badge"><Icon name={video.visibility === 'private' ? 'eyeOff' : 'eye'} size={14} />{video.visibility}</span>
        )}
      </Link>
      <div className="card-body">
        <div className="card-row">
          <Avatar user={{ ...video.channel, avatar: video.channel.avatar }} size="sm" link />
          <div className="card-text">
            <Link to={`/watch/${video.id}`} className="card-title" title={video.title}>{video.title}</Link>
            <Link to={`/channel/${video.channel.handle}`} className="card-channel">{video.channel.username}</Link>
            <div className="card-meta">{fmtViews(video.views)} views · {fmtTime(video.createdAt)}</div>
          </div>
          {onRemove && (
            <button className="icon-btn sm" onClick={onRemove} title="Remove" aria-label="Remove video">
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function VideoGridSkeleton({ count = 8 }) {
  return (
    <div className="grid">
      {Array.from({ length: count }).map((_, i) => (
        <div className="card card-skel" key={i}>
          <div className="thumb skel" />
          <div className="card-body">
            <div className="skel skel-line" style={{ width: '85%' }} />
            <div className="skel skel-line" style={{ width: '55%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" aria-hidden="true" />
      <span className="spinner-label">{label}</span>
    </div>
  );
}

export function EmptyState({ icon = 'category', title, subtitle, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={34} /></div>
      <h3>{title}</h3>
      {subtitle && <p>{subtitle}</p>}
      {action}
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="error-box" role="alert">
      <span>{message}</span>
      {onRetry && <button className="btn btn-sm" onClick={onRetry}>Retry</button>}
    </div>
  );
}

/* ------------------------------------------------------------------- modal */
export function Modal({ title, onClose, children, width = 460 }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="modal" style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- share dialog */
export function ShareDialog({ video, onClose }) {
  const { toast } = useApp();
  const [copied, setCopied] = useState('');
  const url = `${window.location.origin}/watch/${video.id}`;
  const shortUrl = `${window.location.origin}/shorts/${video.id}`;
  const shareUrl = video.kind === 'short' ? shortUrl : url;

  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      toast('Link copied to clipboard', 'success');
    } catch {
      toast('Copy failed — select the link manually', 'error');
    }
  };
  const nativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: video.title, text: `Watch "${video.title}" on NEXORATUBE`, url: shareUrl });
      } catch { /* cancelled */ }
    } else copy(shareUrl, 'native');
  };

  return (
    <Modal title="Share video" onClose={onClose}>
      <div className="share-box">
        <div className="share-video-row">
          <div className="share-thumb" style={{ background: video.thumbnail ? undefined : gradFor(video.id) }}>
            {video.thumbnail && <img src={video.thumbnail} alt="" />}
          </div>
          <div>
            <strong>{video.title}</strong>
            <div className="muted">{video.channel.username}</div>
          </div>
        </div>
        <label className="field">
          <span>Video link</span>
          <div className="copy-row">
            <input className="input" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
            <button className="btn btn-primary" onClick={() => copy(shareUrl, 'url')}><Icon name="share" size={16} />Copy</button>
          </div>
        </label>
        <label className="field">
          <span>Embed code</span>
          <div className="copy-row">
            <textarea className="textarea" readOnly rows={2} value={`<iframe src="${url.replace('/watch/', '/embed/')}" width="560" height="315" frameborder="0" allowfullscreen></iframe>`} />
            <button className="btn" onClick={() => copy(`<iframe src="${url.replace('/watch/', '/embed/')}" width="560" height="315" frameborder="0" allowfullscreen></iframe>`, 'embed')}>Copy</button>
          </div>
        </label>
        {navigator.share && (
          <button className="btn btn-block" onClick={nativeShare}><Icon name="share" size={16} />Share via device…</button>
        )}
        {copied && <div className="muted">Copied!</div>}
      </div>
    </Modal>
  );
}

/* --------------------------------------------------- save-to-playlist dialog */
export function SaveDialog({ video, onClose }) {
  const { user, toast } = useApp();
  const [playlists, setPlaylists] = useState(null);
  const [error, setError] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [inList, setInList] = useState({});

  const load = async () => {
    try {
      const res = await api('/playlists');
      setPlaylists(res.playlists);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      const res = await api('/playlists', { method: 'POST', body: { title: newTitle.trim() } });
      setNewTitle('');
      await api(`/playlists/${res.playlist.id}/items`, { method: 'POST', body: { videoId: video.id } });
      toast('Saved to new playlist', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (pl) => {
    try {
      if (inList[pl.id]) {
        await api(`/playlists/${pl.id}/items/${video.id}`, { method: 'DELETE' });
        setInList((s) => ({ ...s, [pl.id]: false }));
        toast('Removed from playlist', 'info');
      } else {
        const res = await api(`/playlists/${pl.id}/items`, { method: 'POST', body: { videoId: video.id } });
        if (res.added === false) toast(res.message || 'Already saved', 'info');
        else toast('Saved to playlist', 'success');
        setInList((s) => ({ ...s, [pl.id]: true }));
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (!user) {
    return (
      <Modal title="Save video" onClose={onClose}>
        <p>Sign in to save videos to playlists.</p>
        <Link className="btn btn-primary" to="/login" onClick={onClose}>Sign in</Link>
      </Modal>
    );
  }

  return (
    <Modal title="Save to playlist" onClose={onClose}>
      {error && <ErrorBox message={error} onRetry={load} />}
      {playlists === null && !error && <Spinner label="Loading playlists…" />}
      {playlists && playlists.length === 0 && <p className="muted">No playlists yet — create one below.</p>}
      <div className="pl-list">
        {playlists?.map((pl) => (
          <div className="pl-row" key={pl.id}>
            <label className="check-row">
              <input type="checkbox" checked={!!inList[pl.id]} onChange={() => toggle(pl)} />
              <span>
                <strong>{pl.title}</strong>
                <em className="muted"> · {pl.itemCount} videos</em>
              </span>
            </label>
          </div>
        ))}
      </div>
      <form className="row" onSubmit={create}>
        <input className="input" placeholder="New playlist title…" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
        <button className="btn btn-primary" disabled={busy || !newTitle.trim()}>
          {busy ? 'Saving…' : 'Create & save'}
        </button>
      </form>
    </Modal>
  );
}

/* ----------------------------------------------------------- report dialog */
export function ReportDialog({ targetType, targetId, onClose }) {
  const { user, toast } = useApp();
  const [reason, setReason] = useState('Spam or misleading');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/reports', { method: 'POST', body: { targetType, targetId, reason, details } });
      toast('Report submitted. Our moderators will review it.', 'success');
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <Modal title="Report content" onClose={onClose}>
        <p>Sign in to report content.</p>
        <Link className="btn btn-primary" to="/login" onClick={onClose}>Sign in</Link>
      </Modal>
    );
  }

  return (
    <Modal title="Report content" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Reason</span>
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            {['Spam or misleading', 'Violent or harmful content', 'Sexual content', 'Harassment or bullying', 'Copyright violation', 'Other'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Additional details (optional)</span>
          <textarea className="textarea" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Tell us what's wrong…" />
        </label>
        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger" disabled={busy}>{busy ? 'Sending…' : 'Submit report'}</button>
        </div>
      </form>
    </Modal>
  );
}

/* --------------------------------------------------------------- misc */
export function BackButton() {
  const nav = useNavigate();
  return (
    <button className="btn btn-sm" onClick={() => nav(-1)}>
      <Icon name="chevronLeft" size={16} />Back
    </button>
  );
}

export function StatCard({ label, value, icon, hint }) {
  return (
    <div className="stat-card">
      <div className="stat-icon"><Icon name={icon} size={20} /></div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
        {hint && <div className="stat-hint">{hint}</div>}
      </div>
    </div>
  );
}

export function BarChart({ data, labelKey = 'day' }) {
  const max = Math.max(1, ...data.map((d) => d.views ?? d.count ?? 0));
  return (
    <div className="bar-chart" role="img" aria-label="Trend chart">
      {data.map((d) => {
        const v = d.views ?? d.count ?? 0;
        return (
          <div className="bar-col" key={d[labelKey]} title={`${d[labelKey]}: ${v}`}>
            <div className="bar" style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />
            <span className="bar-label">{String(d[labelKey]).slice(5)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function RequireAuth({ children }) {
  const { user, ready } = useApp();
  if (!ready) return <Spinner label="Checking session…" />;
  if (!user) {
    return (
      <EmptyState
        icon="login"
        title="Sign in to continue"
        subtitle="You need an account to use this feature."
        action={<Link className="btn btn-primary" to="/login">Sign in</Link>}
      />
    );
  }
  return children;
}
