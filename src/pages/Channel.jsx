import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fmtCount, fmtDate, fmtViews, gradFor } from '../api';
import { useApp } from '../context';
import { Avatar, EmptyState, ErrorBox, Icon, VideoCard, VideoGridSkeleton } from '../components';

export default function Channel() {
  const { handle } = useParams();
  const nav = useNavigate();
  const { user, toast } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('videos');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setData(null);
    setError('');
    api(`/channels/${encodeURIComponent(handle)}`).then(setData).catch((e) => setError(e.message));
  }, [handle]);

  useEffect(() => { load(); }, [load]);

  const subscribe = async () => {
    if (!user) { nav(`/login?next=${encodeURIComponent(`/channel/${handle}`)}`); return; }
    setBusy(true);
    try {
      const res = await api(`/channels/${data.channel.id}/subscribe`, { method: 'POST' });
      setData((d) => ({ ...d, subscribed: res.subscribed, subscriberCount: res.subscriberCount }));
      toast(res.subscribed ? `Subscribed to ${data.channel.username}` : 'Unsubscribed', res.subscribed ? 'success' : 'info');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  if (error) return <div className="page"><ErrorBox message={error} onRetry={load} /></div>;
  if (!data) return <div className="page"><VideoGridSkeleton count={6} /></div>;

  const { channel, videos, shorts, subscriberCount, subscribed, isOwner } = data;
  const totalViews = [...videos, ...shorts].reduce((s, v) => s + (v.views || 0), 0);

  return (
    <div className="page channel-page">
      <div className="channel-banner" style={{ background: channel.banner ? undefined : gradFor(channel.id) }}>
        {channel.banner && <img src={channel.banner} alt="" />}
      </div>

      <div className="channel-header">
        <Avatar user={channel} size="xl" />
        <div className="channel-info">
          <h1>{channel.username}</h1>
          <div className="muted">@{channel.handle} · {fmtCount(subscriberCount)} subscribers · {videos.length + shorts.length} videos · {fmtViews(totalViews)} views</div>
          {channel.bio && <p className="channel-bio">{channel.bio}</p>}
        </div>
        <div className="channel-actions">
          {isOwner ? (
            <Link to="/studio" className="btn btn-primary"><Icon name="studio" size={16} />Manage in Studio</Link>
          ) : (
            <button className={`btn ${subscribed ? 'btn-ghost' : 'btn-primary'}`} onClick={subscribe} disabled={busy} data-testid="channel-subscribe">
              {subscribed ? <><Icon name="bell" size={16} />Subscribed</> : <><Icon name="plus" size={16} />Subscribe</>}
            </button>
          )}
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'videos'} className={`tab ${tab === 'videos' ? 'active' : ''}`} onClick={() => setTab('videos')}>
          Videos <span className="tab-count">{videos.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'shorts'} className={`tab ${tab === 'shorts' ? 'active' : ''}`} onClick={() => setTab('shorts')}>
          Shorts <span className="tab-count">{shorts.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'about'} className={`tab ${tab === 'about' ? 'active' : ''}`} onClick={() => setTab('about')}>
          About
        </button>
      </div>

      {tab === 'videos' && (
        videos.length === 0
          ? <EmptyState icon="video" title="No videos yet" subtitle={isOwner ? 'Upload your first video to see it here.' : 'This channel has not uploaded any videos yet.'} action={isOwner ? <Link to="/upload" className="btn btn-primary">Upload</Link> : null} />
          : <div className="grid">{videos.map((v) => <VideoCard key={v.id} video={v} />)}</div>
      )}

      {tab === 'shorts' && (
        shorts.length === 0
          ? <EmptyState icon="shorts" title="No Shorts yet" subtitle="Vertical short videos will show up here." />
          : (
            <div className="shorts-grid">
              {shorts.map((s) => (
                <Link to={`/shorts/${s.id}`} key={s.id} className="short-card">
                  <div className="short-thumb" style={{ background: s.thumbnail ? undefined : gradFor(s.id) }}>
                    {s.thumbnail && <img src={s.thumbnail} alt="" loading="lazy" />}
                    <span className="short-play"><Icon name="play" size={18} /></span>
                  </div>
                  <div className="short-title">{s.title}</div>
                  <div className="short-meta">{fmtViews(s.views)} views</div>
                </Link>
              ))}
            </div>
          )
      )}

      {tab === 'about' && (
        <div className="about-card">
          <h2>About {channel.username}</h2>
          <p>{channel.bio || 'This creator has not added a description yet.'}</p>
          <dl className="about-meta">
            <div><dt>Handle</dt><dd>@{channel.handle}</dd></div>
            <div><dt>Joined</dt><dd>{fmtDate(channel.createdAt)}</dd></div>
            <div><dt>Subscribers</dt><dd>{fmtCount(subscriberCount)}</dd></div>
            <div><dt>Videos</dt><dd>{videos.length + shorts.length}</dd></div>
            <div><dt>Total views</dt><dd>{fmtViews(totalViews)}</dd></div>
          </dl>
        </div>
      )}
    </div>
  );
}
