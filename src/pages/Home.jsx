import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtViews, gradFor } from '../api';
import { useApp } from '../context';
import { EmptyState, ErrorBox, Icon, VideoCard, VideoGridSkeleton } from '../components';

const LIMIT = 24;

function HScroll({ children }) {
  const ref = useRef(null);
  const scroll = (dir) => {
    if (ref.current) ref.current.scrollBy({ left: dir * Math.min(600, ref.current.clientWidth * 0.8), behavior: 'smooth' });
  };
  return (
    <div className="hscroll-wrap">
      <button className="hscroll-btn left" onClick={() => scroll(-1)} aria-label="Scroll left">
        <Icon name="chevronLeft" size={20} />
      </button>
      <div className="hscroll" ref={ref}>{children}</div>
      <button className="hscroll-btn right" onClick={() => scroll(1)} aria-label="Scroll right">
        <Icon name="chevronRight" size={20} />
      </button>
    </div>
  );
}

export default function Home() {
  const { config, user } = useApp();
  const [category, setCategory] = useState('All');
  const [trending, setTrending] = useState(null);
  const [shorts, setShorts] = useState(null);
  const [videos, setVideos] = useState(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    api('/videos/trending?limit=12').then((r) => setTrending(r.videos)).catch(() => setTrending([]));
    api('/videos/shorts?limit=12').then((r) => setShorts(r.videos)).catch(() => setShorts([]));
  }, []);

  const loadFeed = useCallback(async (cat, offset, append) => {
    setError('');
    if (!append) setVideos(null);
    try {
      const q = new URLSearchParams({ kind: 'video', sort: 'recent', limit: String(LIMIT), offset: String(offset) });
      if (cat && cat !== 'All') q.set('category', cat);
      const res = await api(`/videos?${q.toString()}`);
      setVideos((prev) => (append ? [...(prev || []), ...res.videos] : res.videos));
      setTotal(res.total);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { loadFeed(category, 0, false); }, [category, loadFeed]);

  const loadMore = async () => {
    setLoadingMore(true);
    await loadFeed(category, videos?.length || 0, true);
    setLoadingMore(false);
  };

  const categories = ['All', ...config.categories];

  return (
    <div className="page home">
      <div className="chips" role="tablist" aria-label="Categories">
        {categories.map((c) => (
          <button
            key={c}
            role="tab"
            aria-selected={category === c}
            className={`chip ${category === c ? 'active' : ''}`}
            onClick={() => setCategory(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {config.featuredBanner && category === 'All' && (
        <div className="hero" style={{ backgroundImage: `url(${config.featuredBanner})` }}>
          <div className="hero-overlay">
            <h1>{config.logoText || 'NEXORATUBE'}</h1>
            <p>{config.tagline}</p>
            <div className="hero-actions">
              <Link to={user ? '/upload' : '/signup'} className="btn btn-primary"><Icon name="upload" size={16} />Upload a video</Link>
              <Link to="/shorts" className="btn btn-ghost"><Icon name="shorts" size={16} />Watch Shorts</Link>
            </div>
          </div>
        </div>
      )}

      {category === 'All' && (
        <section className="section">
          <div className="section-head">
            <h2><Icon name="trending" size={20} /> Trending</h2>
            <Link to="/results" className="section-link">View all</Link>
          </div>
          {trending && trending.length > 0 ? (
            <HScroll>
              {trending.map((v) => (
                <div className="hcard" key={v.id}><VideoCard video={v} /></div>
              ))}
            </HScroll>
          ) : (
            <p className="muted section-empty">
              {trending === null
                ? 'Loading trending videos…'
                : 'Trending videos will appear here as soon as creators start publishing.'}
            </p>
          )}
        </section>
      )}

      {category === 'All' && (
        <section className="section">
          <div className="section-head">
            <h2><span className="shorts-mark"><Icon name="shorts" size={16} /></span> Shorts</h2>
            <Link to="/shorts" className="section-link">View all</Link>
          </div>
          {shorts && shorts.length > 0 ? (
            <HScroll>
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
            </HScroll>
          ) : (
            <p className="muted section-empty">
              {shorts === null
                ? 'Loading Shorts…'
                : 'No Shorts yet — upload a vertical video (up to 60 seconds) to start the Shorts feed.'}
            </p>
          )}
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>{category === 'All' ? 'Recommended videos' : `${category} videos`}</h2>
          <span className="muted">{total ? `${total} video${total === 1 ? '' : 's'}` : ''}</span>
        </div>
        {error && <ErrorBox message={error} onRetry={() => loadFeed(category, 0, false)} />}
        {!videos && !error && <VideoGridSkeleton count={8} />}
        {videos && videos.length === 0 && !error && (
          <EmptyState
            icon="upload"
            title={category === 'All' ? 'No videos yet' : `No ${category} videos yet`}
            subtitle="Be the first creator to publish here — your upload shows up on the homepage instantly."
            action={<Link to={user ? '/upload' : '/login'} className="btn btn-primary"><Icon name="upload" size={16} />Upload a video</Link>}
          />
        )}
        {videos && videos.length > 0 && (
          <>
            <div className="grid">
              {videos.map((v) => <VideoCard key={v.id} video={v} />)}
            </div>
            {videos.length < total && (
              <div className="load-more">
                <button className="btn" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? <><span className="spinner sm" /> Loading…</> : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
