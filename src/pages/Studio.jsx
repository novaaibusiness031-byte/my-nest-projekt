import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fmtCount, fmtDate, fmtDuration, fmtTime, gradFor } from '../api';
import { useApp } from '../context';
import {
  BarChart, EmptyState, ErrorBox, Icon, Modal, Spinner, StatCard, VideoGridSkeleton,
} from '../components';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'studio' },
  { id: 'videos', label: 'Videos', icon: 'screen' },
  { id: 'comments', label: 'Comments', icon: 'screen' },
  { id: 'customize', label: 'Customize', icon: 'edit' },
];

export default function Studio() {
  const { tab: tabParam } = useParams();
  const tab = TABS.some((t) => t.id === tabParam) ? tabParam : 'dashboard';
  const nav = useNavigate();
  return (
    <div className="page studio">
      <div className="page-head">
        <h1>Creator Studio</h1>
        <Link className="btn btn-primary btn-sm" to="/upload"><Icon name="upload" size={16} />Upload video</Link>
      </div>
      <div className="tabs">
        {TABS.map((t) => (
          <Link key={t.id} to={`/studio/${t.id}`} className={`tab ${tab === t.id ? 'active' : ''}`}>
            <Icon name={t.icon} size={16} />{t.label}
          </Link>
        ))}
      </div>
      {tab === 'dashboard' && <Dashboard onGo={(t) => nav(`/studio/${t}`)} />}
      {tab === 'videos' && <Videos />}
      {tab === 'comments' && <Comments />}
      {tab === 'customize' && <Customize />}
    </div>
  );
}

function Dashboard({ onGo }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setData(await api('/studio/overview'));
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <Spinner label="Loading analytics…" />;
  const { totals, topVideos, recentComments, daily, recentSubscribers } = data;

  return (
    <div className="stack-lg">
      <div className="stats-grid">
        <StatCard label="Videos" value={fmtCount(totals.videos)} icon="screen" />
        <StatCard label="Total views" value={fmtCount(totals.views)} icon="trending" />
        <StatCard label="Subscribers" value={fmtCount(totals.subscribers)} icon="subs" />
        <StatCard label="Likes" value={fmtCount(totals.likes)} icon="liked" />
        <StatCard label="Comments" value={fmtCount(totals.comments)} icon="screen" />
      </div>

      <section className="panel">
        <h2 className="panel-title">Views — last 14 days</h2>
        {daily && daily.length > 0 ? <BarChart data={daily} labelKey="day" /> : <p className="muted">No views recorded yet.</p>}
      </section>

      <div className="two-col">
        <section className="panel">
          <h2 className="panel-title">Top videos</h2>
          {topVideos.length === 0 ? (
            <EmptyState icon="screen" title="No videos yet" subtitle="Upload your first video to see analytics." action={<Link className="btn btn-primary" to="/upload">Upload video</Link>} />
          ) : (
            <div className="list-stack">
              {topVideos.map((v) => (
                <div className="hrow sm" key={v.id}>
                  <Link to={`/watch/${v.id}`} className="hrow-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>
                    {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
                  </Link>
                  <div className="hrow-main">
                    <Link className="hrow-title" to={`/watch/${v.id}`}>{v.title}</Link>
                    <div className="muted">{fmtCount(v.views)} views · {fmtCount(v.likeCount)} likes · {fmtCount(v.commentCount)} comments</div>
                  </div>
                  <button className="btn btn-sm" onClick={() => onGo('videos')}>Manage</button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <h2 className="panel-title">Recent subscribers</h2>
          {!recentSubscribers || recentSubscribers.length === 0 ? (
            <p className="muted">No subscribers yet. Share your channel to grow your audience.</p>
          ) : (
            <div className="list-stack">
              {recentSubscribers.map((s) => (
                <div className="hrow sm" key={s.id}>
                  <span className="notif-icon"><Icon name="user" size={18} /></span>
                  <div className="hrow-main">
                    <Link className="hrow-title" to={`/channel/${s.handle || s.id}`}>{s.username}</Link>
                    <div className="muted">Subscribed {fmtTime(s.subscribedAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel">
        <h2 className="panel-title">Recent comments</h2>
        {recentComments.length === 0 ? (
          <p className="muted">No comments on your videos yet.</p>
        ) : (
          <div className="list-stack">
            {recentComments.map((c) => (
              <div className="hrow sm" key={c.id}>
                <span className="notif-icon"><Icon name="screen" size={18} /></span>
                <div className="hrow-main">
                  <div><strong>{c.author?.username}</strong> <span className="muted">on</span> <Link to={`/watch/${c.videoId}`}>{c.videoTitle}</Link></div>
                  <div className="muted">{c.text}</div>
                </div>
                <span className="muted">{fmtTime(c.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Videos() {
  const { toast } = useApp();
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/studio/videos');
      setVideos(res.videos);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggleVis = async (v) => {
    const order = ['public', 'unlisted', 'private'];
    const next = order[(order.indexOf(v.visibility) + 1) % order.length];
    try {
      await api(`/videos/${v.id}`, { method: 'PATCH', body: { visibility: next } });
      toast(`Visibility changed to ${next}`, 'success');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const del = async (v) => {
    if (!window.confirm(`Delete "${v.title}"? This cannot be undone.`)) return;
    try {
      await api(`/videos/${v.id}`, { method: 'DELETE' });
      toast('Video deleted', 'info');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      let body;
      if (edit.thumbFile) {
        body = new FormData();
        body.append('title', edit.title);
        body.append('description', edit.description);
        body.append('category', edit.category);
        body.append('visibility', edit.visibility);
        body.append('thumbnail', edit.thumbFile);
      } else {
        body = { title: edit.title, description: edit.description, category: edit.category, visibility: edit.visibility };
      }
      await api(`/videos/${edit.id}`, { method: 'PATCH', body });
      toast('Video updated', 'success');
      setEdit(null);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (videos === null) return <VideoGridSkeleton count={4} />;
  if (videos.length === 0) {
    return <EmptyState icon="screen" title="No uploads yet" subtitle="Your uploaded videos will appear here for management." action={<Link className="btn btn-primary" to="/upload">Upload your first video</Link>} />;
  }

  return (
    <div className="stack-lg">
      {videos.map((v) => (
        <div className="studio-video" key={v.id}>
          <Link to={v.kind === 'short' ? `/shorts/${v.id}` : `/watch/${v.id}`} className="hrow-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>
            {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
            {v.duration > 0 && <span className="dur-badge">{fmtDuration(v.duration)}</span>}
          </Link>
          <div className="studio-video-main">
            <Link className="hrow-title" to={`/watch/${v.id}`}>{v.title}</Link>
            <div className="muted">
              {v.kind === 'short' ? 'Short' : 'Video'} · {v.category} · {fmtDate(v.createdAt)}
            </div>
            <div className="studio-metrics">
              <span><Icon name="trending" size={15} />{fmtCount(v.views)} views</span>
              <span><Icon name="liked" size={15} />{fmtCount(v.likeCount)} likes</span>
              <span><Icon name="screen" size={15} />{fmtCount(v.commentCount)} comments</span>
              {v.status !== 'ready' && <span className="badge warn">processing</span>}
            </div>
          </div>
          <div className="studio-actions">
            <button className="btn btn-sm" onClick={() => toggleVis(v)}>
              <Icon name={v.visibility === 'public' ? 'eye' : v.visibility === 'private' ? 'eyeOff' : 'eye'} size={15} />
              {v.visibility}
            </button>
            <button className="btn btn-sm" onClick={() => setEdit({ ...v, thumbFile: null })}><Icon name="edit" size={15} />Edit</button>
            <button className="btn btn-sm btn-danger" onClick={() => del(v)}><Icon name="trash" size={15} />Delete</button>
          </div>
        </div>
      ))}
      {edit && (
        <Modal title="Edit video" onClose={() => setEdit(null)} width={560}>
          <form onSubmit={saveEdit} className="stack">
            <label className="field"><span>Title</span><input className="input" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} required /></label>
            <label className="field"><span>Description</span><textarea className="textarea" rows={4} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
            <div className="two-col">
              <label className="field">
                <span>Category</span>
                <select className="input" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  {['Music', 'Gaming', 'Technology', 'Education', 'Entertainment', 'Sports', 'News', 'Comedy', 'Travel', 'Education', 'How-to', 'Other'].filter((c, i, a) => a.indexOf(c) === i).map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Visibility</span>
                <select className="input" value={edit.visibility} onChange={(e) => setEdit({ ...edit, visibility: e.target.value })}>
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>Thumbnail (optional)</span>
              <input type="file" accept="image/*" onChange={(e) => setEdit({ ...edit, thumbFile: e.target.files?.[0] || null })} />
            </label>
            <div className="row end">
              <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Comments() {
  const { toast } = useApp();
  const [comments, setComments] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/studio/comments');
      setComments(res.comments);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const del = async (c) => {
    if (!window.confirm('Delete this comment?')) return;
    try {
      await api(`/comments/${c.id}`, { method: 'DELETE' });
      toast('Comment deleted', 'info');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (comments === null) return <Spinner label="Loading comments…" />;
  if (comments.length === 0) return <EmptyState icon="screen" title="No comments yet" subtitle="Comments on your videos will appear here for moderation." />;

  return (
    <div className="list-stack">
      {comments.map((c) => (
        <div className="hrow sm" key={c.id}>
          <span className="notif-icon"><Icon name="user" size={18} /></span>
          <div className="hrow-main">
            <div><strong>{c.author?.username || 'Unknown'}</strong> <span className="muted">on</span> <Link to={`/watch/${c.videoId}`}>{c.videoTitle}</Link></div>
            <div>{c.text}</div>
            <div className="muted">{fmtTime(c.createdAt)}</div>
          </div>
          <button className="btn btn-icon" onClick={() => del(c)} title="Delete comment" aria-label="Delete comment"><Icon name="trash" size={18} /></button>
        </div>
      ))}
    </div>
  );
}

function Customize() {
  const { user, config } = useApp();
  if (!user) return null;
  return (
    <div className="panel">
      <h2 className="panel-title">Channel customization</h2>
      <p className="muted">Update your channel name, handle, bio, profile picture and banner from Settings.</p>
      <div className="row">
        <Link className="btn btn-primary" to="/settings"><Icon name="edit" size={16} />Open channel settings</Link>
        <Link className="btn" to={`/channel/${user.handle || user.id}`}><Icon name="screen" size={16} />Preview channel</Link>
      </div>
      <p className="muted" style={{ marginTop: 16 }}>Site branding: {config.siteName} · {config.logoText}</p>
    </div>
  );
}
