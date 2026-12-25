import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from './api';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const DEFAULT_CONFIG = {
  siteName: 'NEXORATUBE',
  logoText: 'SHAHIN TUBE',
  tagline: 'Watch. Create. Share.',
  allowSignups: true,
  allowUploads: true,
  maintenanceMode: false,
  featuredBanner: '',
  categories: [],
  googleAuth: false,
};

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [ready, setReady] = useState(false);
  const [unread, setUnread] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('nx-theme') || 'dark';
    } catch {
      return 'dark';
    }
  });

  const toast = useCallback((msg, type = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('nx-theme', theme);
    } catch { /* ignore */ }
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api('/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    try {
      const res = await api('/config');
      setConfig({ ...DEFAULT_CONFIG, ...res });
    } catch { /* keep defaults */ }
  }, []);

  const refreshUnread = useCallback(async () => {
    try {
      const res = await api('/notifications');
      setUnread(res.unread || 0);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    (async () => {
      await Promise.all([refreshConfig(), refreshUser()]);
      setReady(true);
    })();
  }, [refreshConfig, refreshUser]);

  useEffect(() => {
    if (!user) {
      setUnread(0);
      return undefined;
    }
    refreshUnread();
    const t = setInterval(refreshUnread, 30000);
    return () => clearInterval(t);
  }, [user, refreshUnread]);

  const login = useCallback(async (email, password) => {
    const res = await api('/auth/login', { method: 'POST', body: { email, password } });
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(async (email, password, username) => {
    const res = await api('/auth/signup', { method: 'POST', body: { email, password, username } });
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  }, []);

  const value = {
    user, setUser, ready, config, refreshConfig, theme, toggleTheme,
    toast, toasts, unread, refreshUnread, login, signup, logout, refreshUser,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
