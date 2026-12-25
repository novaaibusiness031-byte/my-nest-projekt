import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtCount, fmtDate, fmtTime, gradFor } from '../api';
import { useApp } from '../context';
import { Avatar, BarChart, EmptyState, ErrorBox, Icon, Modal, Spinner, StatCard } from '../components';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'channels', label: 'Channels' },
  { id: 'videos', label: 'Videos' },
  { id: 'reports', label: 'Reports' },
  { id: 'settings', label: 'Site settings' },
];

export default function Admin() {
  const { user } = useApp();
  const [tab, setTab] = useState('overview');
  const [openReports, setOpenReports] = useState(0);

  const refreshReports = useCallback(async () => {
    try {
      const r = await api('/admin/overview');
      setOpenReports(r.totals.openReports || 0);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { refreshReports(); }, [refreshReports]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="page">
        <EmptyState icon="flag" title="Admins only" subtitle="You do not have permission to view the admin dashboard." action={<Link className="btn btn-primary" to="/">Go to home</Link>} />
      </div>
    );
  }

  return (
    <div className="page admin">
      <div className="page-head"><h1>Admin dashboard</h1><span className="badge warn">Super Admin</span></div>
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => { setTab(t.id); if (t.id === 'overview') refreshReports(); }}>
            {t.label}{t.id === 'reports' && openReports > 0 && <span className="count-badge">{openReports}</span>}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'users' && <Users />}
      {tab === 'channels' && <Channels />}
      {tab === 'videos' && <Videos />}
      {tab === 'reports' && <Reports onChange={refreshReports} />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
}

/* --------------------------------------------------------------- overview */
function Overview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setData(await api('/admin/overview')); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <Spinner label="Loading platform analytics…" />;
  const { totals, signups, topVideos, topChannels } = data;
  return (
    <div className="stack-lg">
      <div className="stats-grid">
        <StatCard label="Users" value={fmtCount(totals.users)} icon="user" />
        <StatCard label="Videos" value={fmtCount(totals.videos)} icon="screen" />
        <StatCard label="Total views" value={fmtCount(totals.views)} icon="trending" />
        <StatCard label="Comments" value={fmtCount(totals.comments)} icon="screen" />
        <StatCard label="Subscriptions" value={fmtCount(totals.subscriptions)} icon="subs" />
        <StatCard label="Open reports" value={fmtCount(totals.openReports)} icon="flag" />
      </div>
      <section className="panel">
        <h2 className="panel-title">New users — last 14 days</h2>
        <BarChart data={signups} labelKey="day" />
      </section>
      <div className="two-col">
        <section className="panel">
          <h2 className="panel-title">Top videos</h2>
          {topVideos.length === 0 ? <p className="muted">No videos on the platform yet.</p> : (
            <div className="list-stack">
              {topVideos.map((v) => (
                <div className="hrow sm" key={v.id}>
                  <Link to={`/watch/${v.id}`} className="hrow-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>
                    {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
                  </Link>
                  <div className="hrow-main">
                    <Link className="hrow-title" to={`/watch/${v.id}`}>{v.title}</Link>
                    <div className="muted">{v.channel?.username} · {fmtCount(v.views)} views</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="panel">
          <h2 className="panel-title">Top channels</h2>
          {topChannels.length === 0 ? <p className="muted">No channels yet.</p> : (
            <div className="list-stack">
              {topChannels.map((c) => (
                <div className="hrow sm" key={c.id}>
                  <Avatar user={c} size="sm" />
                  <div className="hrow-main">
                    <Link className="hrow-title" to={`/channel/${c.handle || c.id}`}>{c.username}</Link>
                    <div className="muted">{fmtCount(c.subscriberCount)} subscribers · {fmtCount(c.videoCount)} videos · {fmtCount(c.totalViews)} views</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ users */
function Users() {
  const { toast, user: me, setUser } = useApp();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(async (query = '') => {
    setError('');
    try {
      const res = await api(`/admin/users${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      setRows(res.users);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const patch = async (u, body, msg) => {
    try {
      const res = await api(`/admin/users/${u.id}`, { method: 'PATCH', body });
      toast(msg, 'success');
      if (res.user?.id === me.id) setUser(res.user);
      await load(q);
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (u) => {
    if (!window.confirm(`Delete user "${u.username}" and all their videos? This cannot be undone.`)) return;
    try {
      await api(`/admin/users/${u.id}`, { method: 'DELETE' });
      toast('User deleted', 'info');
      await load(q);
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="stack">
      <form className="search-inline" onSubmit={(e) => { e.preventDefault(); load(q); }}>
        <input className="input" placeholder="Search users by name or email…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-primary">Search</button>
      </form>
      {error && <ErrorBox message={error} onRetry={() => load(q)} />}
      {rows === null ? <Spinner label="Loading users…" /> : rows.length === 0 ? <EmptyState icon="user" title="No users found" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>User</th><th>Email</th><th>Role</th><th>Status</th><th>Content</th><th>Joined</th><th /></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="cell-user"><Avatar user={u} size="sm" /><Link to={`/channel/${u.handle || u.id}`}>{u.username}</Link></div>
                  </td>
                  <td className="muted">{u.email}</td>
                  <td><span className={`badge ${u.role === 'admin' ? 'warn' : ''}`}>{u.role === 'admin' ? 'Super Admin' : 'User'}</span></td>
                  <td>{u.banned ? <span className="badge err">Banned</span> : <span className="badge ok">Active</span>}</td>
                  <td className="muted">{u.videoCount} videos · {u.subscriberCount} subs</td>
                  <td className="muted">{fmtDate(u.createdAt)}</td>
                  <td className="cell-actions">
                    <button className="btn btn-sm" onClick={() => patch(u, { role: u.role === 'admin' ? 'user' : 'admin' }, u.role === 'admin' ? 'Admin role removed' : 'Promoted to admin')}>
                      {u.role === 'admin' ? 'Demote' : 'Make admin'}
                    </button>
                    <button className="btn btn-sm" onClick={() => patch(u, { banned: !u.banned }, u.banned ? 'User unbanned' : 'User banned')}>
                      {u.banned ? 'Unban' : 'Ban'}
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => remove(u)}><Icon name="trash" size={14} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- channels */
function Channels() {
  const { toast } = useApp();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/admin/channels');
      setRows(res.channels);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggleBan = async (c) => {
    try {
      await api(`/admin/users/${c.id}`, { method: 'PATCH', body: { banned: !c.banned } });
      toast(c.banned ? 'Channel unbanned' : 'Channel banned', 'success');
      await load();
    } catch (e) { toast(e.message, 'error'); }
  };

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (rows === null) return <Spinner label="Loading channels…" />;
  if (rows.length === 0) return <EmptyState icon="screen" title="No channels yet" />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Channel</th><th>Handle</th><th>Subscribers</th><th>Videos</th><th>Views</th><th>Status</th><th /></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td><div className="cell-user"><Avatar user={c} size="sm" /><Link to={`/channel/${c.handle || c.id}`}>{c.username}</Link></div></td>
              <td className="muted">@{c.handle || c.id}</td>
              <td>{fmtCount(c.subscriberCount)}</td>
              <td>{fmtCount(c.videoCount)}</td>
              <td>{fmtCount(c.totalViews)}</td>
              <td>{c.banned ? <span className="badge err">Banned</span> : <span className="badge ok">Active</span>}</td>
              <td><button className="btn btn-sm" onClick={() => toggleBan(c)}>{c.banned ? 'Unban' : 'Ban'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ----------------------------------------------------------------- videos */
function Videos() {
  const { toast } = useApp();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(async (query = '') => {
    setError('');
    try {
      const res = await api(`/admin/videos${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      setRows(res.videos);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const block = async (v, blocked) => {
    try {
      await api(`/admin/videos/${v.id}/block`, { method: 'POST', body: { blocked } });
      toast(blocked ? 'Content removed from the platform' : 'Content restored', 'success');
      await load(q);
    } catch (e) { toast(e.message, 'error'); }
  };
  const del = async (v) => {
    if (!window.confirm(`Permanently delete "${v.title}"?`)) return;
    try {
      await api(`/videos/${v.id}`, { method: 'DELETE' });
      toast('Video deleted', 'info');
      await load(q);
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="stack">
      <form className="search-inline" onSubmit={(e) => { e.preventDefault(); load(q); }}>
        <input className="input" placeholder="Search videos or channels…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-primary">Search</button>
      </form>
      {error && <ErrorBox message={error} onRetry={() => load(q)} />}
      {rows === null ? <Spinner label="Loading videos…" /> : rows.length === 0 ? <EmptyState icon="screen" title="No videos found" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Video</th><th>Channel</th><th>Visibility</th><th>Views</th><th>Created</th><th /></tr></thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.id}>
                  <td>
                    <div className="cell-user">
                      <span className="mini-thumb" style={{ background: v.thumbnail ? undefined : gradFor(v.id) }}>{v.thumbnail && <img src={v.thumbnail} alt="" />}</span>
                      {v.blocked ? <span className="hrow-title">{v.title}</span> : <Link className="hrow-title" to={`/watch/${v.id}`}>{v.title}</Link>}
                      {v.blocked && <span className="badge err">Blocked</span>}
                    </div>
                  </td>
                  <td className="muted">{v.channel?.username}</td>
                  <td><span className="badge">{v.visibility}</span></td>
                  <td>{fmtCount(v.views)}</td>
                  <td className="muted">{fmtDate(v.createdAt)}</td>
                  <td className="cell-actions">
                    <button className="btn btn-sm" onClick={() => block(v, !v.blocked)}>{v.blocked ? 'Restore' : 'Remove'}</button>
                    <button className="btn btn-sm btn-danger" onClick={() => del(v)}><Icon name="trash" size={14} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- reports */
function Reports({ onChange }) {
  const { toast } = useApp();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('open');
  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/admin/reports');
      setRows(res.reports);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (r, body, msg) => {
    try {
      await api(`/admin/reports/${r.id}`, { method: 'POST', body });
      toast(msg, 'success');
      await load();
      onChange?.();
    } catch (e) { toast(e.message, 'error'); }
  };

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (rows === null) return <Spinner label="Loading reports…" />;
  const shown = rows.filter((r) => filter === 'all' || r.status === filter);
  return (
    <div className="stack">
      <div class="row">
        {['open', 'resolved', 'dismissed', 'all'].map((s) => (
          <button key={s} className={`chip ${filter === s ? 'active' : ''}`} onClick={() => setFilter(s)}>{s[0].toUpperCase() + s.slice(1)}</button>
        ))}
      </div>
      {shown.length === 0 ? <EmptyState icon="flag" title="No reports here" subtitle="Reports submitted by viewers on videos, comments and channels appear here." /> : (
        <div className="list-stack">
          {shown.map((r) => (
            <div className="report-row" key={r.id}>
              <div className="hrow-main">
                <div className="row">
                  <span className={`badge ${r.status === 'open' ? 'err' : r.status === 'resolved' ? 'ok' : ''}`}>{r.status}</span>
                  <strong>{r.targetType}</strong>
                  <span className="muted">by {r.reporter} · {fmtTime(r.createdAt)}</span>
                </div>
                <div className="report-target">
                  {r.target ? (
                    r.targetType === 'video' ? <Link to={`/watch/${r.targetId}`}>{r.target.title}</Link> : <strong>{r.target.title}</strong>
                  ) : <span className="muted">(content removed)</span>}
                  <div className="muted">Reason: {r.reason}{r.details ? ` — ${r.details}` : ''}</div>
                </div>
              </div>
              <div className="cell-actions">
                {r.status === 'open' ? (
                  <>
                    <button className="btn btn-sm btn-danger" onClick={() => act(r, { action: 'remove-content', status: 'resolved' }, 'Content removed and report resolved')}>Remove content</button>
                    <button className="btn btn-sm" onClick={() => act(r, { status: 'resolved' }, 'Report resolved')}>Resolve</button>
                    <button className="btn btn-sm" onClick={() => act(r, { status: 'dismissed' }, 'Report dismissed')}>Dismiss</button>
                  </>
                ) : (
                  <button className="btn btn-sm" onClick={() => act(r, { status: 'open' }, 'Report reopened')}>Reopen</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- settings */
function SettingsTab() {
  const { toast, refreshConfig } = useApp();
  const [form, setForm] = useState(null);
  const [integrations, setIntegrations] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [catsText, setCatsText] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api('/admin/settings');
      setForm(res.settings);
      setIntegrations(res.integrations);
      const c = res.settings.categories;
      setCatsText(Array.isArray(c) ? c.join(', ') : typeof c === 'string' ? c : '');
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const categories = catsText.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await api('/admin/settings', { method: 'PUT', body: { ...form, categories } });
      setForm(res.settings);
      await refreshConfig();
      toast('Site settings saved', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!form) return <Spinner label="Loading settings…" />;

  const toggle = (k) => setForm((f) => ({ ...f, [k]: !f[k] }));

  return (
    <form onSubmit={save} className="stack-lg">
      <section className="panel">
        <h2 className="panel-title">Branding</h2>
        <div className="stack">
          <label className="field"><span>Site name</span><input className="input" value={form.siteName || ''} onChange={(e) => setForm({ ...form, siteName: e.target.value })} /></label>
          <label className="field"><span>Logo text</span><input className="input" value={form.logoText || ''} onChange={(e) => setForm({ ...form, logoText: e.target.value })} /></label>
          <label className="field"><span>Tagline</span><input className="input" value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} /></label>
          <label className="field"><span>Featured banner URL</span><input className="input" value={form.featuredBanner || ''} onChange={(e) => setForm({ ...form, featuredBanner: e.target.value })} placeholder="https://…" /></label>
          <label className="field"><span>Categories (comma separated)</span><input className="input" value={catsText} onChange={(e) => setCatsText(e.target.value)} placeholder="Music, Gaming, Technology…" /></label>
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">Platform controls</h2>
        <div className="toggle-list">
          {[
            ['allowSignups', 'Allow new sign-ups', 'Let new users create accounts.'],
            ['allowUploads', 'Allow uploads', 'Let creators upload videos and shorts.'],
            ['maintenanceMode', 'Maintenance mode', 'Only admins can use the site while enabled.'],
          ].map(([key, label, hint]) => (
            <div className="row spread" key={key}>
              <div><strong>{label}</strong><div className="muted">{hint}</div></div>
              <button type="button" className={`switch ${form[key] ? 'on' : ''}`} aria-pressed={!!form[key]} aria-label={label} onClick={() => toggle(key)}><span /></button>
            </div>
          ))}
        </div>
      </section>

      {integrations && (
        <section className="panel">
          <h2 className="panel-title">Integrations</h2>
          <div className="stack-sm">
            <div className="row spread"><span>Google sign-in</span><span className={`badge ${integrations.googleAuth ? 'ok' : ''}`}>{integrations.googleAuth ? 'Configured' : 'Not configured'}</span></div>
            <div className="row spread"><span>Cloud storage (Cloudinary)</span><span className={`badge ${integrations.cloudinary ? 'ok' : ''}`}>{integrations.cloudinary ? 'Configured' : 'Local storage'}</span></div>
            <div className="row spread"><span>Email (Resend)</span><span className={`badge ${integrations.resend ? 'ok' : ''}`}>{integrations.resend ? 'Configured' : 'Not configured'}</span></div>
          </div>
          <p className="muted">Integrations are configured through server environment variables.</p>
        </section>
      )}

      {form.googleAuth !== undefined && null}
      <div className="row">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
        <button type="button" className="btn" onClick={load}>Reset</button>
      </div>
    </form>
  );
}
