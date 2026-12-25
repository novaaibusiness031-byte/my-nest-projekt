import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, fmtCount, fmtDate, fmtDuration, fmtTime, fmtViews, gradFor } from '../api';
import { useApp } from '../context';
import {
  Avatar, EmptyState, ErrorBox, Icon, Modal, ReportDialog, SaveDialog, ShareDialog, Spinner, VideoCard,
} from '../components';
import VideoPlayer from '../player';

function CommentNode({ comment, videoId, onChanged, depth = 0 }) {
  const { user, toast } = useApp();
  const nav = useNavigate();
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showReplies, setShowReplies] = useState(true);
  const canDelete = user && (user.id === comment.author?.id || user.role === 'admin');
  const author = comment.author || { username: 'Unknown', handle: 'unknown' };
  const replies = comment.replies || [];

  const submitReply = async (e) => {
    e.preventDefault();
    if (!user) { nav(`/login?next=/watch/${videoId}`); return; }
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/videos/${videoId}/comments`, { method: 'POST', body: { text: text.trim(), parentId: comment.id } });
      setText('');
      setReplying(false);
      toast('Reply posted', 'success');
      onChanged();
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!confirm('Delete this comment?')) return;
    setDeleting(true);
    try {
      await api(`/comments/${comment.id}`, { method: 'DELETE' });
      toast('Comment deleted', 'info');
      onChanged();
    } catch (err) { toast(err.message, 'error'); setDeleting(false); }
  };

  return (
    <div className={`comment ${depth > 0 ? 'comment-reply' : ''}`} data-testid="comment">
      <Avatar user={author} size={depth > 0 ? 'sm' : 'md'} link />
      <div className="comment-main">
        <div className="comment-head">
          <Link to={`/channel/${author.handle}`} className="comment-author">@{author.handle}</Link>
          <span className="muted"> · {fmtTime(comment.createdAt)}</span>
        </div>
        {comment.deleted ? (
          <p className="comment-text muted"><em>This comment was removed.</em></p>
        ) : (
          <p className="comment-text">{comment.text}</p>
        )}
        {!comment.deleted && (depth === 0 || depth < 1) && (
          <div className="comment-actions">
            <button
              className="text-btn"
              onClick={() => {
                if (!user) { nav(`/login?next=/watch/${videoId}`); return; }
                setReplying((r) => !r);
              }}
            >
              <Icon name="comment" size={15} /> Reply
            </button>
            {canDelete && (
              <button className="text-btn danger" onClick={remove} disabled={deleting}>
                <Icon name="trash" size={15} /> {deleting ? 'Deleting…' : 'Delete'}
              </button>
            )}
          </div>
        )}
        {replying && (
          <form className="reply-form" onSubmit={submitReply}>
            <input
              className="input"
              placeholder={`Reply to @${author.handle}…`}
              value={text}
              autoFocus
              maxLength={2000}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="row end">
              <button type="button" className="btn btn-sm" onClick={() => { setReplying(false); setText(''); }}>Cancel</button>
              <button className="btn btn-primary btn-sm" disabled={busy || !text.trim()}>{busy ? 'Posting…' : 'Reply'}</button>
            </div>
          </form>
        )}
        {replies.length > 0 && (
          <div className="replies">
            {replies.length > 2 && (
              <button className="text-btn" onClick={() => setShowReplies((s) => !s)}>
                <Icon name={showReplies ? 'chevronUp' : 'chevronDown'} size={14} />
                {showReplies ? 'Hide replies' : `View ${replies.length} replies`}
              </button>
            )}
            {showReplies && replies.map((r) => (
              <CommentNode key={r.id} comment={r} videoId={videoId} onChanged={onChanged} depth={depth + 1} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EditVideoModal({ video, onClose, onSaved }) {
  const { config, toast } = useApp();
  const [form, setForm] = useState({
    title: video.title, description: video.description || '', category: video.category, visibility: video.visibility,
  });
  const [thumb, setThumb] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('title', form.title.trim());
      fd.append('description', form.description);
      fd.append('category', form.category);
      fd.append('visibility', form.visibility);
      if (thumb) fd.append('thumbnail', thumb);
      const res = await api(`/videos/${video.id}`, { method: 'PATCH', body: fd });
      toast('Video updated', 'success');
      onSaved(res.video);
      onClose();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal title="Edit video" onClose={onClose} width={520}>
      <form className="stack" onSubmit={submit}>
        {error && <div className="alert error">{error}</div>}
        <label className="field">
          <span>Title</span>
          <input className="input" value={form.title} maxLength={120} required onChange={(e) => setForm({ ...form, title: e.target.value })} />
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
            <span>Visibility</span>
            <select className="input" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
              <option value="public">Public</option>
              <option value="unlisted">Unlisted</option>
              <option value="private">Private</option>
            </select>
          </label>
        </div>
        <label className="field">
          <span>Thumbnail (optional)</span>
          <input
            type="file"
            accept="image/*"
            className="input file"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setThumb(f);
              setPreview(f ? URL.createObjectURL(f) : null);
            }}
          />
        </label>
        {(preview || video.thumbnail) && (
          <img className="edit-thumb-preview" src={preview || video.thumbnail} alt="Thumbnail preview" />
        )}
        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Watch() {
  const { id } = useParams();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const listId = params.get('list') || '';
  const tParam = Number(params.get('t') || 0);
  const { user, toast } = useApp();

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [comments, setComments] = useState(null);
  const [commentsError, setCommentsError] = useState('');
  const [newComment, setNewComment] = useState('');
  const [posting, setPosting] = useState(false);
  const [dialog, setDialog] = useState(null); // 'share' | 'save' | 'report' | 'edit'
  const [descOpen, setDescOpen] = useState(false);
  const [playlist, setPlaylist] = useState(null);
  const [autoplay, setAutoplay] = useState(() => {
    try { return localStorage.getItem('nx-autoplay') !== '0'; } catch { return true; }
  });
  const [actionBusy, setActionBusy] = useState('');
  const lastSaved = useRef(0);

  const load = useCallback(async () => {
    setError('');
    setData(null);
    setComments(null);
    try {
      const res = await api(`/videos/${id}`);
      setData(res);
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const loadComments = useCallback(async () => {
    setCommentsError('');
    try {
      const res = await api(`/videos/${id}/comments`);
      setComments(res.comments);
    } catch (e) { setCommentsError(e.message); }
  }, [id]);

  useEffect(() => { if (data) loadComments(); }, [data, loadComments]);

  // playlist panel
  useEffect(() => {
    if (!listId) { setPlaylist(null); return; }
    api(`/playlists/${listId}`).then(setPlaylist).catch(() => setPlaylist(null));
  }, [listId]);

  // register a view once the video loads
  useEffect(() => {
    if (!data?.video) return;
    api(`/videos/${id}/view`, { method: 'POST', body: {} }).catch(() => {});
  }, [data?.video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try { localStorage.setItem('nx-autoplay', autoplay ? '1' : '0'); } catch { /* ignore */ }
  }, [autoplay]);

  useEffect(() => { setDescOpen(false); }, [id]);

  const video = data?.video;
  const channel = data?.channel;
  const viewer = data?.viewer || {};

  const nextUp = useMemo(() => {
    if (playlist?.videos?.length && video) {
      const idx = playlist.videos.findIndex((v) => v.id === video.id);
      if (idx >= 0 && idx + 1 < playlist.videos.length) return playlist.videos[idx + 1];
    }
    return data?.related?.[0] || null;
  }, [playlist, data, video]);

  const onEnded = () => {
    if (!autoplay || !nextUp) return;
    toast(`Autoplaying: ${nextUp.title}`, 'info');
    nav(`/watch/${nextUp.id}${listId ? `?list=${listId}` : ''}`);
  };

  const onTime = (pos, dur) => {
    if (!user || !video) return;
    if (Math.abs(pos - lastSaved.current) < 5) return;
    lastSaved.current = pos;
    api('/history', { method: 'POST', body: { videoId: video.id, position: Math.floor(pos), duration: Math.floor(dur || video.duration || 0) } }).catch(() => {});
  };

  const requireUser = (msg) => {
    if (user) return true;
    toast(msg || 'Sign in to continue', 'info');
    nav(`/login?next=${encodeURIComponent(`/watch/${id}${listId ? `?list=${listId}` : ''}`)}`);
    return false;
  };

  const like = async (value) => {
    if (!requireUser('Sign in to like or dislike videos') || actionBusy) return;
    setActionBusy('like');
    try {
      const res = await api(`/videos/${video.id}/like`, { method: 'POST', body: { value } });
      setData((d) => ({
        ...d,
        video: { ...d.video, likeCount: res.likeCount, dislikeCount: res.dislikeCount },
        viewer: { ...d.viewer, liked: res.liked, disliked: res.disliked },
      }));
    } catch (e) { toast(e.message, 'error'); } finally { setActionBusy(''); }
  };

  const subscribe = async () => {
    if (!requireUser('Sign in to subscribe to channels')) return;
    setActionBusy('sub');
    try {
      const res = await api(`/channels/${channel.id}/subscribe`, { method: 'POST' });
      setData((d) => ({
        ...d,
        subscriberCount: res.subscriberCount,
        viewer: { ...d.viewer, subscribed: res.subscribed },
      }));
      toast(res.subscribed ? `Subscribed to ${channel.username}` : 'Unsubscribed', res.subscribed ? 'success' : 'info');
    } catch (e) { toast(e.message, 'error'); } finally { setActionBusy(''); }
  };

  const toggleWatchLater = async () => {
    if (!requireUser('Sign in to use Watch Later')) return;
    try {
      const res = await api('/watch-later', { method: 'POST', body: { videoId: video.id } });
      setData((d) => ({ ...d, viewer: { ...d.viewer, watchLater: res.added } }));
      toast(res.added ? 'Added to Watch later' : 'Removed from Watch later', res.added ? 'success' : 'info');
    } catch (e) { toast(e.message, 'error'); }
  };

  const deleteVideo = async () => {
    if (!confirm('Delete this video permanently? This cannot be undone.')) return;
    try {
      await api(`/videos/${video.id}`, { method: 'DELETE' });
      toast('Video deleted', 'info');
      nav(`/channel/${channel.handle}`);
    } catch (e) { toast(e.message, 'error'); }
  };

  const postComment = async (e) => {
    e.preventDefault();
    if (!requireUser('Sign in to comment')) return;
    if (!newComment.trim()) return;
    setPosting(true);
    try {
      await api(`/videos/${video.id}/comments`, { method: 'POST', body: { text: newComment.trim() } });
      setNewComment('');
      toast('Comment posted', 'success');
      await loadComments();
    } catch (err) { toast(err.message, 'error'); } finally { setPosting(false); }
  };

  const embed = `<iframe src="${window.location.origin}/embed/${id}" width="560" height="315" frameborder="0" allowfullscreen></iframe>`;

  if (error) {
    return (
      <div className="page">
        <ErrorBox message={error} onRetry={load} />
        <div className="row center"><Link to="/" className="btn">Back to home</Link></div>
      </div>
    );
  }
  if (!data) return <div className="page"><Spinner label="Loading video…" /></div>;
  if (!video) return null;

  const relatedList = playlist?.videos?.length ? playlist.videos : (data.related || []);
  const inPlaylist = !!playlist?.videos?.length;

  return (
    <div className="page watch-page">
      <div className="watch-main">
        <VideoPlayer
          src={video.src}
          poster={video.thumbnail}
          duration={video.duration}
          sizes={video.sizes}
          startAt={tParam}
          autoPlay
          onEnded={onEnded}
          onTime={onTime}
        />

        <h1 className="watch-title" data-testid="watch-title">{video.title}</h1>

        <div className="watch-meta-row">
          <Link to={`/channel/${channel.handle}`} className="channel-chip">
            <Avatar user={channel} size="md" />
            <span className="channel-chip-text">
              <strong>{channel.username}</strong>
              <small>{fmtCount(data.subscriberCount)} subscribers</small>
            </span>
          </Link>
          <button
            className={`btn ${viewer.subscribed ? 'btn-ghost' : 'btn-primary'} btn-pill`}
            onClick={subscribe}
            disabled={actionBusy === 'sub'}
            data-testid="subscribe-btn"
          >
            {viewer.subscribed ? <><Icon name="bell" size={16} />Subscribed</> : <><Icon name="plus" size={16} />Subscribe</>}
          </button>
          <span className="spacer" />

          <div className="action-group">
            <button
              className={`pill-btn ${viewer.liked ? 'active' : ''}`}
              onClick={() => like(1)}
              data-testid="like-btn"
              aria-label="Like"
            >
              <Icon name="like" size={18} /> {fmtCount(video.likeCount)}
            </button>
            <span className="pill-sep" />
            <button
              className={`pill-btn ${viewer.disliked ? 'active' : ''}`}
              onClick={() => like(-1)}
              data-testid="dislike-btn"
              aria-label="Dislike"
            >
              <Icon name="dislike" size={18} /> {fmtCount(video.dislikeCount)}
            </button>
          </div>

          <div className="action-group">
            <button className="pill-btn" onClick={() => requireUser('Sign in to share') && setDialog('share')}>
              <Icon name="share" size={18} /> Share
            </button>
          </div>
          <div className="action-group">
            <button className="pill-btn" onClick={() => (requireUser('Sign in to save videos') ? setDialog('save') : null)}>
              <Icon name="bookmark" size={18} /> Save
            </button>
          </div>
          <div className="action-group">
            <button className={`pill-btn ${viewer.watchLater ? 'active' : ''}`} onClick={toggleWatchLater} data-testid="watchlater-btn">
              <Icon name="clock" size={18} /> {viewer.watchLater ? 'Saved' : 'Later'}
            </button>
          </div>
          {!viewer.isOwner && (
            <div className="action-group">
              <button className="pill-btn" onClick={() => setDialog('report')} aria-label="Report">
                <Icon name="flag" size={18} />
              </button>
            </div>
          )}
        </div>

        {video.blocked && (
          <div className="alert error">This video has been blocked by a moderator and is only visible to its owner and admins.</div>
        )}

        <div className={`description-box ${descOpen ? 'open' : ''}`}>
          <div className="desc-meta">
            <span><strong>{fmtViews(video.views)} views</strong></span>
            <span>{fmtDate(video.createdAt)}</span>
            <span className="tag">{video.category}</span>
            {video.visibility !== 'public' && <span className="tag warn">{video.visibility}</span>}
          </div>
          <p className="desc-text" data-testid="watch-desc">{video.description || 'No description provided.'}</p>
          <button className="text-btn" onClick={() => setDescOpen((o) => !o)}>
            {descOpen ? 'Show less' : 'Show more'}
          </button>
        </div>

        {viewer.isOwner && (
          <div className="owner-tools">
            <Link to="/studio" className="btn btn-sm"><Icon name="studio" size={16} />Manage in Studio</Link>
            <button className="btn btn-sm" onClick={() => setDialog('edit')}><Icon name="edit" size={16} />Edit video</button>
            <button className="btn btn-sm btn-danger" onClick={deleteVideo}><Icon name="trash" size={16} />Delete</button>
            <label className="muted small">Embed: <code>{embed}</code></label>
          </div>
        )}

        <section className="comments-section">
          <div className="section-head">
            <h2>{video.commentCount} Comments</h2>
          </div>
          {user ? (
            <form className="comment-form" onSubmit={postComment}>
              <Avatar user={user} size="md" />
              <input
                className="comment-input"
                placeholder="Add a comment…"
                value={newComment}
                maxLength={2000}
                onChange={(e) => setNewComment(e.target.value)}
                data-testid="comment-input"
              />
              {newComment.trim() && (
                <div className="row end">
                  <button type="button" className="btn btn-sm" onClick={() => setNewComment('')}>Cancel</button>
                  <button className="btn btn-primary btn-sm" disabled={posting} data-testid="comment-submit">
                    {posting ? 'Posting…' : 'Comment'}
                  </button>
                </div>
              )}
            </form>
          ) : (
            <div className="comment-form">
              <Avatar user={null} size="md" />
              <Link to={`/login?next=/watch/${id}`} className="muted">Sign in to add a comment…</Link>
            </div>
          )}
          {commentsError && <ErrorBox message={commentsError} onRetry={loadComments} />}
          {comments === null && !commentsError && <div className="muted">Loading comments…</div>}
          {comments && comments.length === 0 && <div className="muted">No comments yet. Be the first to comment!</div>}
          <div className="comments-list" data-testid="comments-list">
            {comments?.map((c) => (
              <CommentNode key={c.id} comment={c} videoId={video.id} onChanged={loadComments} />
            ))}
          </div>
        </section>
      </div>

      <aside className="watch-side">
        <div className="autoplay-row">
          <div>
            <strong>Up next</strong>
            <div className="muted small">{nextUp ? nextUp.title : 'No more videos'}</div>
          </div>
          <label className="switch" title="Autoplay next video">
            <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} data-testid="autoplay-toggle" />
            <span className="slider-sw" />
          </label>
        </div>

        {inPlaylist && (
          <div className="playlist-panel" data-testid="playlist-panel">
            <div className="playlist-panel-head">
              <strong>{playlist.playlist.title}</strong>
              <small className="muted">{playlist.videos.length} videos</small>
            </div>
            <ol className="playlist-items">
              {playlist.videos.map((v, i) => (
                <li key={v.id} className={v.id === video.id ? 'active' : ''}>
                  <Link to={`/watch/${v.id}?list=${listId}`}>
                    <span className="pl-idx">{i + 1}</span>
                    <span className="pl-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>
                      {v.thumbnail && <img src={v.thumbnail} alt="" />}
                    </span>
                    <span className="pl-info">
                      <span className="pl-title">{v.title}</span>
                      <small className="muted">{v.channel?.username}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="related-list" data-testid="related-list">
          {relatedList.filter((v) => v.id !== video.id).map((v) => (
            <VideoCard key={v.id} video={v} horizontal />
          ))}
          {relatedList.filter((v) => v.id !== video.id).length === 0 && !inPlaylist && (
            <div className="muted">No related videos yet.</div>
          )}
        </div>
      </aside>

      {dialog === 'share' && <ShareDialog video={video} onClose={() => setDialog(null)} />}
      {dialog === 'save' && <SaveDialog video={video} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <ReportDialog targetType="video" targetId={video.id} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && (
        <EditVideoModal
          video={video}
          onClose={() => setDialog(null)}
          onSaved={(nv) => setData((d) => ({ ...d, video: { ...d.video, ...nv } }))}
        />
      )}
    </div>
  );
}
