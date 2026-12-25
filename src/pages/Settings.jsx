import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../context';
import { Avatar, Icon } from '../components';

export default function Settings() {
  const { user, setUser, toast, theme, toggleTheme } = useApp();
  const [form, setForm] = useState({ username: '', handle: '', bio: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const avatarRef = useRef(null);
  const bannerRef = useRef(null);
  const [uploading, setUploading] = useState('');

  useEffect(() => {
    if (user) setForm({ username: user.username || '', handle: user.handle || '', bio: user.bio || '' });
  }, [user]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.username.trim()) return setError('Username is required');
    setBusy(true);
    try {
      const res = await api('/me', { method: 'PATCH', body: { username: form.username.trim(), handle: form.handle.trim(), bio: form.bio } });
      setUser(res.user);
      toast('Profile saved', 'success');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadImage = async (kind, file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) return toast('Please choose an image file', 'error');
    const fd = new FormData();
    fd.append('image', file);
    setUploading(kind);
    try {
      const res = await api(kind === 'avatar' ? '/me/avatar' : '/me/banner', { method: 'POST', body: fd });
      setUser(res.user);
      toast(kind === 'avatar' ? 'Profile picture updated' : 'Banner updated', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUploading('');
    }
  };

  if (!user) return null;

  return (
    <div className="page narrow">
      <div className="page-head"><h1>Settings</h1></div>
      <ErrorBoxless error={error} />

      <section className="panel">
        <h2 className="panel-title">Channel banner</h2>
        <div className="banner-preview" style={{ background: user.banner ? undefined : 'linear-gradient(120deg,#1a1a1f,#2a2a31 60%,#7a0f16)' }}>
          {user.banner && <img src={user.banner} alt="Channel banner" />}
        </div>
        <input ref={bannerRef} type="file" accept="image/*" hidden onChange={(e) => uploadImage('banner', e.target.files?.[0])} />
        <button className="btn btn-sm" onClick={() => bannerRef.current?.click()} disabled={uploading === 'banner'}>
          <Icon name="edit" size={15} />{uploading === 'banner' ? 'Uploading…' : 'Change banner'}
        </button>
      </section>

      <section className="panel">
        <h2 className="panel-title">Profile</h2>
        <div className="profile-row">
          <Avatar user={user} size="xl" />
          <div className="stack-sm">
            <input ref={avatarRef} type="file" accept="image/*" hidden onChange={(e) => uploadImage('avatar', e.target.files?.[0])} />
            <button className="btn btn-sm" onClick={() => avatarRef.current?.click()} disabled={uploading === 'avatar'}>
              <Icon name="user" size={15} />{uploading === 'avatar' ? 'Uploading…' : 'Change picture'}
            </button>
            <span className="muted">PNG, JPG or WebP</span>
          </div>
        </div>
        <form onSubmit={save} className="stack">
          <label className="field">
            <span>Username</span>
            <input className="input" value={form.username} maxLength={40} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
          </label>
          <label className="field">
            <span>Handle</span>
            <div className="handle-input">
              <span>@</span>
              <input className="input" value={form.handle} maxLength={30} onChange={(e) => setForm({ ...form, handle: e.target.value.replace(/[^a-zA-Z0-9_.-]/g, '').toLowerCase() })} placeholder="yourname" />
            </div>
          </label>
          <label className="field">
            <span>Bio</span>
            <textarea className="textarea" rows={3} maxLength={500} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="Tell viewers about your channel…" />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" value={user.email || ''} readOnly disabled />
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            <Link className="btn" to={`/channel/${user.handle || user.id}`}><Icon name="screen" size={16} />View channel</Link>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2 className="panel-title">Appearance</h2>
        <div className="row spread">
          <div>
            <strong>{theme === 'dark' ? 'Dark mode' : 'Light mode'}</strong>
            <div className="muted">Switch between dark and light themes. Your choice is remembered on this device.</div>
          </div>
          <button className="btn" onClick={toggleTheme}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />{theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
          </button>
        </div>
      </section>
    </div>
  );
}

function ErrorBoxless({ error }) {
  if (!error) return null;
  return <div className="error-box" role="alert">{error}</div>;
}
