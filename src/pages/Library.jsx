import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fmtCount, fmtTime, gradFor } from '../api';
import { useApp } from '../context';
import { Avatar, EmptyState, ErrorBox, Icon, Modal, Spinner, VideoCard, VideoGridSkeleton } from '../components';

/* ------------------------------------------------------------- shared bits */
function PageHeader({ title, children }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      {children}
    </div>
  );
}

function VideoListPage({ endpoint, title, emptyIcon, emptyTitle, emptySubtitle, emptyAction, onRemove, renderExtra }) {
  const { toast } = useApp();
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api(endpoint);
      setVideos(res.videos || []);
    } catch (e) {
      setError(e.message);
    }
  }, [endpoint]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="page">
      <PageHeader title={title} />
      {error && <ErrorBox message={error} onRetry={load} />}
      {videos === null && !error && <VideoGridSkeleton count={6} />}
      {videos && videos.length === 0 && (
        <EmptyState icon={emptyIcon} title={emptyTitle} subtitle={emptySubtitle} action={emptyAction} />
      )}
      {videos && videos.length > 0 && (
        <div className="video-grid">
          {videos.map((v) => (
            <div key={v.id} className="video-card-wrap">
              {renderExtra ? renderExtra(v) : null}
              <VideoCard video={v} onRemove={onRemove ? () => onRemove(v) : undefined} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- history */
export function History() {
  const { toast } = useApp();
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/history');
      setVideos(res.videos);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const removeOne = async (v) => {
    try {
      await api(`/history/${v.id}`, { method: 'DELETE' });
      setVideos((list) => list.filter((x) => x.id !== v.id));
      toast('Removed from watch history', 'info');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const clearAll = async () => {
    if (!window.confirm('Clear your entire watch history?')) return;
    setBusy(true);
    try {
      await api('/history', { method: 'DELETE' });
      setVideos([]);
      toast('Watch history cleared', 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader title="Watch history">
        {videos && videos.length > 0 && (
          <button className="btn btn-sm" onClick={clearAll} disabled={busy}>
            <Icon name="trash" size={16} />Clear all
          </button>
        )}
      </PageHeader>
      {error && <ErrorBox message={error} onRetry={load} />}
      {videos === null && !error && <VideoGridSkeleton count={6} />}
      {videos && videos.length === 0 && (
        <EmptyState
          icon="history"
          title="No watch history yet"
          subtitle="Videos you watch will show up here so you can pick up where you left off."
          action={<Link className="btn btn-primary" to="/">Browse videos</Link>}
        />
      )}
      {videos && videos.length > 0 && (
        <div className="list-stack">
          {videos.map((v) => (
            <div className="hrow" key={v.id}>
              <Link to={v.kind === 'short' ? `/shorts/${v.id}` : `/watch/${v.id}`} className="hrow-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>
                {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
                <span className="dur-badge">{Math.floor((v.duration || 0) / 60)}:{String(Math.floor((v.duration || 0) % 60)).padStart(2, '0')}</span>
              </Link>
              <div className="hrow-main">
                <Link className="hrow-title" to={v.kind === 'short' ? `/shorts/${v.id}` : `/watch/${v.id}`}>{v.title}</Link>
                <div className="muted">{v.channel?.username} · {fmtCount(v.views)} views</div>
                <div className="muted">Watched {fmtTime(v.watchedAt)}{v.watchPosition > 5 ? ` · resumed at ${Math.floor(v.watchPosition / 60)}:${String(Math.floor(v.watchPosition % 60)).padStart(2, '0')}` : ''}</div>
              </div>
              <button className="btn btn-icon" onClick={() => removeOne(v)} title="Remove from history" aria-label="Remove from history">
                <Icon name="trash" size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- watch later */
export function WatchLater() {
  const { toast } = useApp();
  const remove = async (v) => {
    try {
      await api('/watch-later', { method: 'POST', body: { videoId: v.id } });
      toast('Removed from Watch later', 'info');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  // Reload on key change handled by wrapper below
  return <WatchLaterInner onRemove={remove} />;
}

function WatchLaterInner({ onRemove }) {
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/watch-later');
      setVideos(res.videos);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load, tick]);
  const handleRemove = async (v) => { await onRemove(v); setTick((t) => t + 1); };
  return (
    <div className="page">
      <PageHeader title="Watch later" />
      {error && <ErrorBox message={error} onRetry={load} />}
      {videos === null && !error && <VideoGridSkeleton count={6} />}
      {videos && videos.length === 0 && (
        <EmptyState
          icon="watchLater"
          title="Nothing saved for later"
          subtitle="Hit the clock icon on any video to save it here for later viewing."
          action={<Link className="btn btn-primary" to="/">Find videos to watch</Link>}
        />
      )}
      {videos && videos.length > 0 && (
        <div className="video-grid">
          {videos.map((v) => (
            <VideoCard key={v.id} video={v} onRemove={() => handleRemove(v)} />
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- liked */
export function Liked() {
  const { toast } = useApp();
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/liked');
      setVideos(res.videos);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="page">
      <PageHeader title="Liked videos" />
      {error && <ErrorBox message={error} onRetry={load} />}
      {videos === null && !error && <VideoGridSkeleton count={6} />}
      {videos && videos.length === 0 && (
        <EmptyState
          icon="like"
          title="No liked videos yet"
          subtitle="Videos you like will appear here."
          action={<Link className="btn btn-primary" to="/">Browse videos</Link>}
        />
      )}
      {videos && videos.length > 0 && (
        <div className="video-grid">
          {videos.map((v) => <VideoCard key={v.id} video={v} />)}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- playlists */
export function Playlists() {
  const { toast } = useApp();
  const [playlists, setPlaylists] = useState(null);
  const [error, setError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/playlists');
      setPlaylists(res.playlists);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await api('/playlists', { method: 'POST', body: { title: title.trim(), visibility } });
      setTitle('');
      setShowNew(false);
      toast('Playlist created', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const del = async (pl) => {
    if (!window.confirm(`Delete playlist "${pl.title}"?`)) return;
    try {
      await api(`/playlists/${pl.id}`, { method: 'DELETE' });
      toast('Playlist deleted', 'info');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader title="Playlists">
        <button className="btn btn-primary btn-sm" onClick={() => setShowNew(true)}><Icon name="plus" size={16} />New playlist</button>
      </PageHeader>
      {error && <ErrorBox message={error} onRetry={load} />}
      {playlists === null && !error && <Spinner label="Loading playlists…" />}
      {playlists && playlists.length === 0 && (
        <EmptyState icon="playlist" title="No playlists yet" subtitle="Create a playlist to organize videos you love." action={<button className="btn btn-primary" onClick={() => setShowNew(true)}>Create playlist</button>} />
      )}
      {playlists && playlists.length > 0 && (
        <div className="pl-grid">
          {playlists.map((pl) => (
            <div className="pl-card" key={pl.id}>
              <Link to={`/playlist/${pl.id}`} className="pl-cover" style={{ background: pl.cover ? undefined : gradFor(pl.id) }}>
                {pl.cover && <img src={pl.cover} alt="" loading="lazy" />}
                <span className="pl-count"><Icon name="playlist" size={14} />{pl.itemCount}</span>
              </Link>
              <div className="pl-info">
                <Link to={`/playlist/${pl.id}`} className="pl-title">{pl.title}</Link>
                <div className="muted">{pl.visibility} · {pl.itemCount} videos</div>
              </div>
              <button className="btn btn-icon" onClick={() => del(pl)} title="Delete playlist" aria-label="Delete playlist"><Icon name="trash" size={16} /></button>
            </div>
          ))}
        </div>
      )}
      {showNew && (
        <Modal title="New playlist" onClose={() => setShowNew(false)}>
          <form onSubmit={create} className="stack">
            <label className="field">
              <span>Title</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="My favourite videos" autoFocus />
            </label>
            <label className="field">
              <span>Visibility</span>
              <select className="input" value={visibility} onChange={(e) => setVisibility(e.target.value)}>
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </label>
            <div className="row end">
              <button type="button" className="btn" onClick={() => setShowNew(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={busy || !title.trim()}>{busy ? 'Creating…' : 'Create'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function PlaylistDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api(`/playlists/${id}`);
      setData(res);
    } catch (e) {
      setError(e.message);
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const removeItem = async (v) => {
    try {
      await api(`/playlists/${id}/items/${v.id}`, { method: 'DELETE' });
      toast('Removed from playlist', 'info');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/playlists/${id}`, { method: 'PATCH', body: { title: edit.title, description: edit.description, visibility: edit.visibility } });
      toast('Playlist updated', 'success');
      setEdit(null);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const del = async () => {
    if (!window.confirm('Delete this playlist?')) return;
    try {
      await api(`/playlists/${id}`, { method: 'DELETE' });
      toast('Playlist deleted', 'info');
      nav('/library/playlists');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (error) return <div className="page"><ErrorBox message={error} onRetry={load} /></div>;
  if (!data) return <div className="page"><Spinner label="Loading playlist…" /></div>;
  const { playlist, videos } = data;

  return (
    <div className="page">
      <div className="pl-head">
        <div className="pl-head-cover" style={{ background: videos[0]?.thumbnail ? undefined : gradFor(playlist.id) }}>
          {videos[0]?.thumbnail && <img src={videos[0].thumbnail} alt="" />}
        </div>
        <div className="pl-head-info">
          <h1>{playlist.title}</h1>
          <div className="muted">{playlist.owner?.username} · {videos.length} videos · {playlist.visibility}</div>
          {playlist.description && <p>{playlist.description}</p>}
          {playlist.isOwner && (
            <div className="row">
              <button className="btn btn-sm" onClick={() => setEdit({ title: playlist.title, description: playlist.description || '', visibility: playlist.visibility })}><Icon name="edit" size={15} />Edit</button>
              <button className="btn btn-sm btn-danger" onClick={del}><Icon name="trash" size={15} />Delete</button>
            </div>
          )}
        </div>
      </div>
      {videos.length === 0 ? (
        <EmptyState icon="playlist" title="This playlist is empty" subtitle="Use the Save button on any video to add it here." action={<Link className="btn btn-primary" to="/">Browse videos</Link>} />
      ) : (
        <div className="list-stack">
          {videos.map((v, i) => (
            <div className="hrow" key={v.id}>
              <span className="hrow-index">{i + 1}</span>
              <Link to={v.kind === 'short' ? `/shorts/${v.id}` : `/watch/${v.id}`} className="hrow-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>
                {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
              </Link>
              <div className="hrow-main">
                <Link className="hrow-title" to={v.kind === 'short' ? `/shorts/${v.id}` : `/watch/${v.id}`}>{v.title}</Link>
                <div className="muted">{v.channel?.username} · {fmtCount(v.views)} views</div>
              </div>
              {playlist.isOwner && (
                <button className="btn btn-icon" onClick={() => removeItem(v)} title="Remove from playlist" aria-label="Remove from playlist"><Icon name="trash" size={18} /></button>
              )}
            </div>
          ))}
        </div>
      )}
      {edit && (
        <Modal title="Edit playlist" onClose={() => setEdit(null)}>
          <form onSubmit={saveEdit} className="stack">
            <label className="field"><span>Title</span><input className="input" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required /></label>
            <label className="field"><span>Description</span><textarea className="textarea" rows={3} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <label className="field">
              <span>Visibility</span>
              <select className="input" value={edit.visibility} onChange={(e) => setEdit({ ...edit, visibility: e.target.value })}>
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </label>
            <div className="row end">
              <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ subscriptions */
export function Subscriptions() {
  const [channels, setChannels] = useState(null);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const [subs, f] = await Promise.all([api('/me/subscriptions'), api('/feed/subscriptions')]);
      setChannels(subs.channels || subs.subscriptions || []);
      setFeed(f.videos || []);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="page">
      <PageHeader title="Subscriptions" />
      {error && <ErrorBox message={error} onRetry={load} />}
      {channels === null && !error && <Spinner label="Loading subscriptions…" />}
      {channels && channels.length === 0 && (
        <EmptyState icon="subscriptions" title="No subscriptions yet" subtitle="Subscribe to channels to see their new videos here." action={<Link className="btn btn-primary" to="/">Discover channels</Link>} />
      )}
      {channels && channels.length > 0 && (
        <>
          <div className="sub-row">
            {channels.map((c) => {
              const ch = c.channel || c;
              return (
                <Link className="sub-chip" key={ch.id} to={`/channel/${ch.handle || ch.id}`}>
                  <Avatar user={ch} size="sm" />
                  <span>{ch.username}</span>
                </Link>
              );
            })}
          </div>
          <h2 className="section-title">Latest from your channels</h2>
          {feed === null && <VideoGridSkeleton count={6} />}
          {feed && feed.length === 0 && <EmptyState icon="video" title="No new videos" subtitle="New uploads from channels you subscribe to will appear here." />}
          {feed && feed.length > 0 && (
            <div className="video-grid">{feed.map((v) => <VideoCard key={v.id} video={v} />)}</div>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ notifications */
export function Notifications() {
  const { refreshUnread, toast } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/notifications');
      setData(res);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const markAll = async () => {
    try {
      await api('/notifications/read', { method: 'POST' });
      toast('All notifications marked as read', 'success');
      await load();
      refreshUnread();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader title="Notifications">
        {data && data.unread > 0 && <button className="btn btn-sm" onClick={markAll}><Icon name="check" size={16} />Mark all read</button>}
      </PageHeader>
      {error && <ErrorBox message={error} onRetry={load} />}
      {data === null && !error && <Spinner label="Loading notifications…" />}
      {data && data.notifications.length === 0 && (
        <EmptyState icon="bell" title="No notifications" subtitle="Likes, comments and new subscribers on your videos will show up here." />
      )}
      {data && data.notifications.length > 0 && (
        <div className="list-stack">
          {data.notifications.map((n) => (
            <div className={`notif ${n.read ? '' : 'unread'}`} key={n.id}>
              {n.actor ? <Avatar user={n.actor} size="sm" /> : <span className="notif-icon"><Icon name="bell" size={18} /></span>}
              <div className="notif-main">
                <div><strong>{n.title}</strong></div>
                {n.body && <div className="muted">{n.body}</div>}
                <div className="muted">{fmtTime(n.createdAt)}</div>
              </div>
              {n.link && <Link className="btn btn-sm" to={n.link} onClick={async () => { try { await api('/notifications/read', { method: 'POST', body: { id: n.id } }); } catch { /* ignore */ } }}>View</Link>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
