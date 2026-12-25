import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Avatar, EmptyState, ErrorBox, Icon, VideoCard, VideoGridSkeleton } from '../components';

export default function Results() {
  const [params] = useSearchParams();
  const q = params.get('q') || '';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!q) {
      setData({ videos: [], channels: [], total: 0 });
      return;
    }
    setData(null);
    setError('');
    api(`/search?q=${encodeURIComponent(q)}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [q]);

  return (
    <div className="page">
      <h1 className="page-title">Search results for “{q}”</h1>
      {error && <ErrorBox message={error} onRetry={() => window.location.reload()} />}
      {!data && !error && <VideoGridSkeleton count={6} />}
      {data && data.channels?.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Channels</h2></div>
          <div className="channel-results">
            {data.channels.map((c) => (
              <Link to={`/channel/${c.handle}`} key={c.id} className="channel-result">
                <Avatar user={c} size="lg" />
                <div>
                  <strong>{c.username}</strong>
                  <div className="muted">@{c.handle}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="section">
        <div className="section-head">
          <h2>Videos</h2>
          {data && <span className="muted">{data.videos.length} result{data.videos.length === 1 ? '' : 's'}</span>}
        </div>
        {data && data.videos.length === 0 && (
          <EmptyState
            icon="search"
            title="No videos found"
            subtitle="Try different keywords, or upload a video with this title."
            action={<Link to="/" className="btn">Back to home</Link>}
          />
        )}
        {data && data.videos.length > 0 && (
          <div className="grid">
            {data.videos.map((v) => <VideoCard key={v.id} video={v} />)}
          </div>
        )}
      </section>
    </div>
  );
}
