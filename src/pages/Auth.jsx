import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../context';
import { Icon } from '../components';

function AuthShell({ title, subtitle, children }) {
  const { config } = useApp();
  return (
    <div className="auth-page">
      <div className="auth-card">
        <Link to="/" className="brand brand-lg" aria-label="Home">
          <span className="brand-play"><Icon name="play" size={20} /></span>
          <span className="brand-text">{config.logoText || 'SHAHIN TUBE'}</span>
        </Link>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

function GoogleButton() {
  return (
    <a className="btn btn-google btn-block" href="/api/auth/google">
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.1 29.5 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.1 29.5 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
      </svg>
      Continue with Google
    </a>
  );
}

export function Login() {
  const { login, config, toast, user } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(params.get('error') || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) nav(next, { replace: true });
  }, [user, nav, next]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) return setError('Email and password are required');
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      toast(`Welcome back, ${u.username}!`, 'success');
      nav(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Sign in" subtitle={`Welcome to ${config.siteName}. Watch, create and share.`}>
      {error && <div className="error-box" role="alert">{error}</div>}
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required />
        </label>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {config.googleAuth && (
        <>
          <div className="divider"><span>or</span></div>
          <GoogleButton />
        </>
      )}
      <div className="auth-links">
        <Link to="/forgot-password">Forgot password?</Link>
        {config.allowSignups !== false && (
          <span>New here? <Link to={`/signup${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link></span>
        )}
      </div>
    </AuthShell>
  );
}

export function Signup() {
  const { signup, config, toast, user } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) nav(next, { replace: true });
  }, [user, nav, next]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !username.trim() || !password) return setError('All fields are required');
    if (password.length < 6) return setError('Password must be at least 6 characters');
    if (password !== confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      const u = await signup(email.trim(), password, username.trim());
      toast(`Account created — welcome, ${u.username}!`, 'success');
      nav(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Join NEXORATUBE in seconds.">
      {error && <div className="error-box" role="alert">{error}</div>}
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Username</span>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. Shahin" maxLength={40} required />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" required />
        </label>
        <label className="field">
          <span>Confirm password</span>
          <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat password" required />
        </label>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creating account…' : 'Sign up'}</button>
      </form>
      {config.googleAuth && (
        <>
          <div className="divider"><span>or</span></div>
          <GoogleButton />
        </>
      )}
      <div className="auth-links">
        <span>Already have an account? <Link to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link></span>
      </div>
    </AuthShell>
  );
}

export function Forgot() {
  const { toast } = useApp();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim()) return setError('Enter your email address');
    setBusy(true);
    try {
      const res = await api('/auth/forgot', { method: 'POST', body: { email: email.trim() } });
      setResult(res);
      toast(res.emailed ? 'Reset link sent — check your inbox' : 'Reset link generated', 'success');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Forgot password" subtitle="We'll generate a secure reset link for your account.">
      {error && <div className="error-box" role="alert">{error}</div>}
      {result ? (
        <div className="stack">
          {result.emailed ? (
            <p>An email with the reset link is on its way to <strong>{email}</strong>. The link expires in 1 hour.</p>
          ) : (
            <>
              <p>Email delivery isn't configured on this server, so here is your secure reset link (valid for 1 hour):</p>
              <div className="copy-row">
                <input className="input" readOnly value={result.resetUrl || ''} onFocus={(e) => e.target.select()} />
                <Link className="btn btn-primary" to={result.resetUrl ? result.resetUrl.replace(window.location.origin, '') : '/login'}>Open</Link>
              </div>
            </>
          )}
          <Link className="btn btn-block" to="/login">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
          </label>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Generating…' : 'Send reset link'}</button>
          <Link className="btn btn-block" to="/login">Back to sign in</Link>
        </form>
      )}
    </AuthShell>
  );
}

export function Reset() {
  const { toast } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!token) return setError('Missing reset token in the link');
    if (password.length < 6) return setError('Password must be at least 6 characters');
    if (password !== confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api('/auth/reset', { method: 'POST', body: { token, password } });
      setDone(true);
      toast('Password updated — you can sign in now', 'success');
      setTimeout(() => nav('/login', { replace: true }), 1200);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Reset password" subtitle="Choose a new password for your account.">
      {error && <div className="error-box" role="alert">{error}</div>}
      {done ? (
        <p>Your password was reset. Redirecting you to sign in…</p>
      ) : (
        <form onSubmit={submit} className="stack">
          {!token && <div className="error-box">This link is missing a reset token. Request a new one from the forgot password page.</div>}
          <label className="field">
            <span>New password</span>
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" required />
          </label>
          <label className="field">
            <span>Confirm new password</span>
            <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat password" required />
          </label>
          <button className="btn btn-primary btn-block" disabled={busy || !token}>{busy ? 'Saving…' : 'Reset password'}</button>
          <Link className="btn btn-block" to="/forgot-password">Request a new link</Link>
        </form>
      )}
    </AuthShell>
  );
}
