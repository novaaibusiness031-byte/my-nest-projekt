import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fmtCount, gradFor } from '../api';
import { useApp } from '../context';
import { Avatar, ErrorBox, Icon, ShareDialog, Spinner } from '../components';

export default function Shorts() {
  const { id: routeId } = useParams();
  const nav = useNavigate();
  const { user, toast } = useApp();
  const [shorts, setShorts] = useState(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [detail, setDetail] = useState(null); // {viewer, likeCount, subscriberCount, channel}
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [comments, setComments] = useState(null);
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const [shareTarget, setShareTarget] = useState(null);
  const [subBusy, setSubBusy] = useState(false);
  const itemRefs = useRef([]);
  const videoRefs = useRef([]);
  const containerRef = useRef(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/videos/shorts?limit=40');
      let list = res.videos || [];
      if (routeId && !list.some((s) => s.id === routeId)) {
        try {
          const one = await api(`/videos/${routeId}`);
          if (one?.video?.kind === 'short') list = [one.video, ...list];
          else list = [...list];
        } catch { /* ignore */ }
      }
      if (list.length === 0) {
        // fall back to any short regardless of kind query edge cases
      }
      setShorts(list);
      if (routeId) {
        const idx = list.findIndex((s) => s.id === routeId);
        if (idx >= 0) {
          setActive(idx);
          setTimeout(() => itemRefs.current[idx]?.scrollIntoView({ block: 'start' }), 60);
        }
      }
    } catch (e) { setError(e.message); }
  }, [routeId]);

  useEffect(() => { load(); }, [load]);

  // ensure the active index is valid
  useEffect(() => {
    if (shorts && active >= shorts.length) setActive(Math.max(0, shorts.length - 1));
  }, [shorts, active]);

  const current = shorts && shorts[active] ? shorts[active] : null;

  // load viewer-specific state for the active short
  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    api(`/videos/${current.id}`).then((res) => {
      if (cancelled) return;
      setDetail({
        viewer: res.viewer, likeCount: res.video.likeCount, dislikeCount: res.video.dislikeCount,
        subscriberCount: res.subscriberCount, channel: res.channel, views: res.video.views,
      });
      api(`/videos/${current.id}/view`, { method: 'POST', body: {} }).catch(() => {});
    }).catch(() => {});
    setComments(null);
    setDrawerOpen(false);
    return () => { cancelled = true; };
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // play only active video
  useEffect(() => {
    videoRefs.current.forEach((v, i) => {
      if (!v) return;
      if (i === active) {
        v.muted = muted;
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      } else {
        v.pause();
        try { v.currentTime = 0; } catch { /* ignore */ }
      }
    });
  }, [active, muted, shorts]);

  // swipe / scroll detection
  const onScroll = () => {
    if (!shorts?.length) return;
    const el = containerRef.current;
    if (!el) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== active && idx >= 0 && idx < shorts.length) {
      setActive(idx);
      if (routeId) nav('/shorts', { replace: true });
    }
  };

  const onKey = (e) => {
    if (drawerOpen) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); goTo(active + 1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); goTo(active - 1); }
  };

  const goTo = (idx) => {
    if (!shorts) return;
    const i = Math.max(0, Math.min(shorts.length - 1, idx));
    itemRefs.current[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const requireUser = (msg) => {
    if (user) return true;
    toast(msg, 'info');
    nav(`/login?next=${encodeURIComponent('/shorts')}`);
    return false;
  };

  const toggleLike = async () => {
    if (!requireUser('Sign in to like shorts') || !current) return;
    const wasLiked = !!detail?.viewer?.liked;
    try {
      const res = await api(`/videos/${current.id}/like`, { method: 'POST', body: { value: wasLiked ? 0 : 1 } });
      setDetail((d) => ({ ...d, likeCount: res.likeCount, viewer: { ...(d?.viewer || {}), liked: res.liked, disliked: res.disliked } }));
      setShorts((list) => list.map((s) => (s.id === current.id ? { ...s, likeCount: res.likeCount } : s)));
    } catch (e) { toast(e.message, 'error'); }
  };

  const toggleSub = async () => {
    if (!requireUser('Sign in to subscribe') || !detail?.channel) return;
    setSubBusy(true);
    try {
      const res = await api(`/channels/${detail.channel.id}/subscribe`, { method: 'POST' });
      setDetail((d) => ({ ...d, subscriberCount: res.subscriberCount, viewer: { ...(d?.viewer || {}), subscribed: res.subscribed } }));
      toast(res.subscribed ? `Subscribed to ${detail.channel.username}` : 'Unsubscribed', res.subscribed ? 'success' : 'info');
    } catch (e) { toast(e.message, 'error'); } finally { setSubBusy(false); }
  };

  const openComments = async () => {
    if (!current) return;
    setDrawerOpen(true);
    if (comments === null) {
      try {
        const res = await api(`/videos/${current.id}/comments`);
        setComments(res.comments);
      } catch (e) { setComments([]); toast(e.message, 'error'); }
    }
  };

  const postComment = async (e) => {
    e.preventDefault();
    if (!requireUser('Sign in to comment') || !text.trim() || !current) return;
    setPosting(true);
    try {
      await api(`/videos/${current.id}/comments`, { method: 'POST', body: { text: text.trim() } });
      setText('');
      const res = await api(`/videos/${current.id}/comments`);
      setComments(res.comments);
      toast('Comment posted', 'success');
    } catch (err) { toast(err.message, 'error'); } finally { setPosting(false); }
  };

  const fullscreen = (i) => {
    const v = videoRefs.current[i];
    if (v?.requestFullscreen) v.requestFullscreen().catch(() => {});
    else if (v?.webkitEnterFullscreen) v.webkitEnterFullscreen();
  };

  if (error) return <div className="page"><ErrorBox message={error} onRetry={load} /></div>;
  if (!shorts) return <div className="page"><Spinner label="Loading Shorts…" /></div>;
  if (shorts.length === 0) {
    return (
      <div className="shorts-empty">
        <Icon name="shorts" size={44} />
        <h2>No Shorts yet</h2>
        <p className="muted">Upload a vertical video as a Short and it will appear here.</p>
        <Link to={user ? '/upload?kind=short' : '/login'} className="btn btn-primary"><Icon name="upload" size={16} />Upload a Short</Link>
      </div>
    );
  }

  return (
    <div className="shorts-page" tabIndex={0} onKeyDown={onKey}>
      <div className="shorts-feed" ref={containerRef} onScroll={onScroll} data-testid="shorts-feed">
        {shorts.map((s, i) => (
          <section
            className="short-item"
            key={s.id}
            ref={(el) => { itemRefs.current[i] = el; }}
            data-testid={`short-${i}`}
          >
            <video
              ref={(el) => { videoRefs.current[i] = el; }}
              className="short-video"
              src={s.src}
              poster={s.thumbnail || undefined}
              playsInline
              loop
              muted={muted}
              preload={Math.abs(i - active) <= 1 ? 'auto' : 'none'}
              onClick={(e) => {
                const v = e.currentTarget;
                if (v.paused) v.play().catch(() => {});
                else v.pause();
              }}
            />
            <div className="short-grad-top" />
            <div className="short-grad-bottom" />

            <div className="short-top">
              <span className="shorts-badge"><Icon name="shorts" size={16} /> Shorts</span>
              <button className="round-btn" onClick={() => fullscreen(i)} aria-label="Full screen">
                <Icon name="fullscreen" size={18} />
              </button>
            </div>

            <div className="short-bottom">
              <div className="short-text">
                <Link to={`/channel/${s.channel.handle}`} className="short-channel">
                  <Avatar user={s.channel} size="sm" />
                  <span>@{s.channel.handle}</span>
                </Link>
                {i === active && detail?.channel && (
                  <button className={`btn btn-sm ${detail.viewer?.subscribed ? 'btn-ghost' : 'btn-primary'}`} onClick={toggleSub} disabled={subBusy}>
                    {detail.viewer?.subscribed ? 'Subscribed' : 'Subscribe'}
                  </button>
                )}
                <h3>{s.title}</h3>
                <p className="short-desc">{s.description}</p>
                {i === active && detail && <span className="muted small">{fmtCount(detail.views)} views</span>}
              </div>

              <div className="short-actions">
                <button className="short-act" onClick={toggleLike} aria-label="Like" data-testid="short-like">
                  <span className={`short-act-icon ${detail?.viewer?.liked && i === active ? 'liked' : ''}`}><Icon name="like" size={22} /></span>
                  <span>{fmtCount(i === active && detail ? detail.likeCount : s.likeCount)}</span>
                </button>
                <button className="short-act" onClick={openComments} aria-label="Comments" data-testid="short-comments-btn">
                  <span className="short-act-icon"><Icon name="comment" size={22} /></span>
                  <span>{fmtCount(s.commentCount)}</span>
                </button>
                <button className="short-act" onClick={() => setShareTarget(s)} aria-label="Share">
                  <span className="short-act-icon"><Icon name="share" size={22} /></span>
                  <span>Share</span>
                </button>
                <button className="short-act" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'}>
                  <span className="short-act-icon"><Icon name={muted ? 'mute' : 'volume'} size={22} /></span>
                  <span>{muted ? 'Muted' : 'Sound'}</span>
                </button>
              </div>
            </div>
          </section>
        ))}
      </div>

      <div className="shorts-nav">
        <button className="round-btn" onClick={() => goTo(active - 1)} aria-label="Previous short" disabled={active === 0}>
          <Icon name="chevronUp" size={22} />
        </button>
        <button className="round-btn" onClick={() => goTo(active + 1)} aria-label="Next short" disabled={active === shorts.length - 1}>
          <Icon name="chevronDown" size={22} />
        </button>
      </div>

      {drawerOpen && current && (
        <div className="drawer-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setDrawerOpen(false); }}>
          <div className="drawer" role="dialog" aria-label="Comments">
            <div className="drawer-head">
              <strong>{current.commentCount} Comments</strong>
              <button className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Close"><Icon name="close" size={18} /></button>
            </div>
            <div className="drawer-body">
              {comments === null && <div className="muted">Loading…</div>}
              {comments && comments.length === 0 && <div className="muted">No comments yet.</div>}
              {comments?.map((c) => (
                <div className="s-comment" key={c.id}>
                  <Avatar user={c.author} size="sm" />
                  <div>
                    <strong>@{c.author?.handle}</strong>
                    <p>{c.deleted ? <em className="muted">removed</em> : c.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <form className="drawer-form" onSubmit={postComment}>
              <input
                className="input"
                placeholder={user ? 'Add a comment…' : 'Sign in to comment'}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={2000}
                data-testid="short-comment-input"
              />
              <button className="btn btn-primary" disabled={posting || !text.trim()}>{posting ? '…' : 'Send'}</button>
            </form>
          </div>
        </div>
      )}

      {shareTarget && <ShareDialog video={shareTarget} onClose={() => setShareTarget(null)} />}
    </div>
  );
}
