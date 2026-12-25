import { useEffect, useRef, useState } from 'react';
import {
  BrowserRouter, Routes, Route, Link, NavLink, Outlet, useLocation, useNavigate,
} from 'react-router-dom';
import { AppProvider, useApp } from './context';
import { api } from './api';
import { Avatar, Icon, RequireAuth, Spinner } from './components';
import Home from './pages/Home';
import Results from './pages/Results';
import Embed from './pages/Embed';
import Watch from './pages/Watch';
import Shorts from './pages/Shorts';
import Upload from './pages/Upload';
import Channel from './pages/Channel';
import Studio from './pages/Studio';
import Admin from './pages/Admin';
import Settings from './pages/Settings';
import { Login, Signup, Forgot, Reset } from './pages/Auth';
import {
  History, WatchLater, Liked, Playlists, PlaylistDetail, Subscriptions, Notifications,
} from './pages/Library';

const NO_CHROME = ['/login', '/signup', '/forgot', '/reset'];

function Sidebar({ onNavigate, open }) {
  const { user } = useApp();
  const groups = [
    { items: [
      { to: '/', label: 'Home', icon: 'home', end: true },
      { to: '/shorts', label: 'Shorts', icon: 'shorts' },
      { to: '/subscriptions', label: 'Subscriptions', icon: 'subs' },
    ] },
    { title: 'You', items: [
      { to: '/history', label: 'History', icon: 'history' },
      { to: '/playlists', label: 'Playlists', icon: 'playlist' },
      { to: '/watch-later', label: 'Watch later', icon: 'watchlater' },
      { to: '/liked', label: 'Liked videos', icon: 'liked' },
    ] },
    { title: 'Creator', items: [
      { to: '/studio', label: 'Creator Studio', icon: 'studio' },
      { to: '/upload', label: 'Upload', icon: 'upload' },
      { to: '/settings', label: 'Settings', icon: 'settings' },
    ].concat(user?.role === 'admin' ? [{ to: '/admin', label: 'Admin', icon: 'admin' }] : []) },
  ];
  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} id="nx-sidebar">
      <nav aria-label="Main navigation">
        {groups.map((g, i) => (
          <div className="side-group" key={i}>
            {g.title && <div className="side-title">{g.title}</div>}
            {g.items.map((it) => (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.end}
                onClick={onNavigate}
                className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}
              >
                <Icon name={it.icon} size={20} /><span>{it.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
        {!user && (
          <div className="side-group">
            <div className="side-title">Account</div>
            <Link to="/login" className="side-link" onClick={onNavigate}><Icon name="login" size={20} /><span>Sign in</span></Link>
            <Link to="/signup" className="side-link" onClick={onNavigate}><Icon name="user" size={20} /><span>Create account</span></Link>
          </div>
        )}
      </nav>
    </aside>
  );
}

function UserMenu() {
  const { user, logout, toast } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  if (!user) {
    return <Link to="/login" className="btn btn-sm btn-primary"><Icon name="login" size={16} />Sign in</Link>;
  }

  const signOut = async () => {
    setOpen(false);
    try {
      await logout();
      toast('Signed out', 'info');
      navigate('/');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="user-menu" ref={ref}>
      <button className="avatar-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar user={user} size="sm" />
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <div className="menu-head">
            <strong>{user.username}</strong>
            <span className="muted">{user.email}</span>
          </div>
          <Link to={`/channel/${user.handle || user.id}`} className="menu-item" role="menuitem" onClick={() => setOpen(false)}><Icon name="user" size={18} />Your channel</Link>
          <Link to="/studio" className="menu-item" role="menuitem" onClick={() => setOpen(false)}><Icon name="studio" size={18} />Creator Studio</Link>
          <Link to="/settings" className="menu-item" role="menuitem" onClick={() => setOpen(false)}><Icon name="settings" size={18} />Settings</Link>
          {user.role === 'admin' && <Link to="/admin" className="menu-item" role="menuitem" onClick={() => setOpen(false)}><Icon name="admin" size={18} />Admin dashboard</Link>}
          <button className="menu-item" role="menuitem" onClick={signOut}><Icon name="logout" size={18} />Sign out</button>
        </div>
      )}
    </div>
  );
}

function SearchBox({ onSubmitted }) {
  const [q, setQ] = useState('');
  const [sugs, setSugs] = useState([]);
  const [show, setShow] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const ref = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    if (location.pathname === '/results') setShow(false);
    const params = new URLSearchParams(location.search);
    if (location.pathname === '/results') setQ(params.get('q') || '');
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setShow(false); };
    const onKey = (e) => { if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') { e.preventDefault(); ref.current?.querySelector('input')?.focus(); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, []);

  const onChange = (val) => {
    setQ(val);
    clearTimeout(timer.current);
    const query = val.trim();
    if (!query) { setSugs([]); setShow(false); return; }
    timer.current = setTimeout(async () => {
      try {
        const res = await api(`/search?q=${encodeURIComponent(query)}&limit=6`);
        const items = [];
        (res.channels || []).slice(0, 2).forEach((c) => items.push({ type: 'channel', id: c.id, title: c.username, sub: `@${c.handle || c.id} · channel`, handle: c.handle || c.id }));
        (res.videos || []).slice(0, 5).forEach((v) => items.push({ type: 'video', id: v.id, title: v.title, sub: v.channel?.username || '', thumb: v.thumbnail, kind: v.kind }));
        setSugs(items);
        setShow(true);
      } catch { /* ignore suggestion errors */ }
    }, 220);
  };

  const go = (query) => {
    setShow(false);
    const t = (query ?? q).trim();
    navigate(t ? `/results?q=${encodeURIComponent(t)}` : '/results');
  };

  return (
    <div className="search-box" ref={ref}>
      <form className="search-form" onSubmit={(e) => { e.preventDefault(); go(); onSubmitted?.(); }} role="search">
        <input
          className="search-input"
          type="search"
          placeholder="Search videos, channels…"
          aria-label="Search"
          value={q}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => sugs.length > 0 && setShow(true)}
        />
        <button className="search-btn" aria-label="Search"><Icon name="search" size={20} /></button>
      </form>
      {show && sugs.length > 0 && (
        <div className="suggest-pop">
          {sugs.map((s) => (
            <button
              key={`${s.type}-${s.id}`}
              className="suggest-item"
              onClick={() => {
                setShow(false); onSubmitted?.();
                if (s.type === 'channel') navigate(`/channel/${s.handle}`);
                else if (s.kind === 'short') navigate(`/shorts/${s.id}`);
                else navigate(`/watch/${s.id}`);
              }}
            >
              <span className="suggest-icon"><Icon name={s.type === 'channel' ? 'user' : 'play'} size={18} /></span>
              <span className="suggest-text"><strong>{s.title}</strong><span className="muted">{s.sub}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Maintenance({ admin }) {
  const { config, user } = useApp();
  return (
    <div className="maintenance">
      <div className="maintenance-card">
        <Icon name="settings" size={40} />
        <h1>{config.logoText || config.siteName} is under maintenance</h1>
        <p>We&apos;re making improvements and will be back shortly. Please check again soon.</p>
        {user?.role === 'admin' ? (
          <Link to="/admin" className="btn btn-primary">Open admin dashboard</Link>
        ) : (
          <Link to="/login" className="btn">Admin sign in</Link>
        )}
      </div>
    </div>
  );
}

function Layout() {
  const location = useLocation();
  const { user, config, ready, theme, toggleTheme, unread } = useApp();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => { setDrawer(false); }, [location.pathname]);

  const chromeFree = NO_CHROME.includes(location.pathname) || location.pathname.startsWith('/embed');
  if (chromeFree) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/reset" element={<Reset />} />
        <Route path="/embed/:id" element={<Embed />} />
      </Routes>
    );
  }

  if (!ready) {
    return <div className="boot"><Spinner label="Loading NEXORATUBE…" /></div>;
  }

  const isAdmin = user?.role === 'admin';
  if (config.maintenanceMode && !isAdmin) {
    return <Maintenance />;
  }

  const logoText = config.logoText || 'SHAHIN TUBE';

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="icon-btn menu-btn" onClick={() => setDrawer((d) => !d)} aria-label="Toggle navigation"><Icon name="menu" size={22} /></button>
        <Link to="/" className="logo" aria-label={`${logoText} home`}>
          <span className="logo-mark"><Icon name="play" size={18} /></span>
          <span className="logo-text">{logoText}</span>
        </Link>
        <SearchBox onSubmitted={() => setDrawer(false)} />
        <div className="topbar-actions">
          <Link to="/upload" className="icon-btn" title="Upload" aria-label="Upload"><Icon name="upload" size={22} /></Link>
          <button className="icon-btn" onClick={toggleTheme} title={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-label="Toggle theme">
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={22} />
          </button>
          <Link to="/notifications" className="icon-btn" title="Notifications" aria-label="Notifications">
            <Icon name="bell" size={22} />
            {unread > 0 && <span className="dot-badge">{unread > 99 ? '99+' : unread}</span>}
          </Link>
          <UserMenu />
        </div>
      </header>

      <div className="shell-body">
        <Sidebar open={drawer} onNavigate={() => setDrawer(false)} />
        {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
        <main className="main">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/results" element={<Results />} />
            <Route path="/watch/:id" element={<Watch />} />
            <Route path="/shorts" element={<Shorts />} />
            <Route path="/shorts/:id" element={<Shorts />} />
            <Route path="/channel/:id" element={<Channel />} />
            <Route path="/upload" element={<RequireAuth><Upload /></RequireAuth>} />
            <Route path="/history" element={<RequireAuth><History /></RequireAuth>} />
            <Route path="/watch-later" element={<RequireAuth><WatchLater /></RequireAuth>} />
            <Route path="/liked" element={<RequireAuth><Liked /></RequireAuth>} />
            <Route path="/playlists" element={<RequireAuth><Playlists /></RequireAuth>} />
            <Route path="/playlists/:id" element={<RequireAuth><PlaylistDetail /></RequireAuth>} />
            <Route path="/subscriptions" element={<RequireAuth><Subscriptions /></RequireAuth>} />
            <Route path="/notifications" element={<RequireAuth><Notifications /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
            <Route path="/studio" element={<RequireAuth><Studio /></RequireAuth>} />
            <Route path="/studio/:tab" element={<RequireAuth><Studio /></RequireAuth>} />
            <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="page">
      <div className="empty">
        <div className="empty-icon"><Icon name="category" size={36} /></div>
        <h3>This page isn&apos;t available</h3>
        <p>The page you requested could not be found.</p>
        <Link to="/" className="btn btn-primary">Return home</Link>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Layout />
      </BrowserRouter>
    </AppProvider>
  );
}
