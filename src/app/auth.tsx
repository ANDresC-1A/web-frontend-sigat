import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { services } from '@/data/services';
import { UNAUTHORIZED_EVENT, CONNECTION_LOST_EVENT, CONNECTION_RETRY_EVENT, isConnectionFailure } from '@/data/http/client';
import type { SessionUser } from '@/data/models/types';
import { clearOfflineSession, purgeOfflineAccount, readOfflineSession } from '@/features/geography/offlineStore';

function clearLocalIdentity() { clearOfflineSession(); window.dispatchEvent(new Event('sigat:clear-offline-basemaps')); }

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  offline: boolean;
  login: (email: string, password: string, remember?: boolean) => Promise<SessionUser>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthState>(null as never);
// eslint-disable-next-line react/only-export-components
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();
  const [offline, setOffline] = useState(false);

  const generation = useRef(0);
  const offlineMode = useRef(false);

  useEffect(() => {
    let checking = false;
    let alive = true;
    const restoreCachedIdentity = () => {
      const cached = readOfflineSession();
      if (!alive) return;
      if (!offlineMode.current) qc.clear();
      offlineMode.current = !!cached;
      setUser(current => cached && current?.id === cached.id && current.role === cached.role ? current : cached);
      setOffline(!!cached); setLoading(false);
    };
    const restore = async () => {
      if (checking) return;
      const attempt = ++generation.current;
      if (!navigator.onLine) { restoreCachedIdentity(); return; }
      checking = true;
      try {
        const account = await services.auth.current();
        if (!alive || attempt !== generation.current) return;
        offlineMode.current = false;
        qc.clear(); setUser(account); setOffline(false);
        if (!account) { const previous = readOfflineSession(); clearLocalIdentity(); if (previous) await purgeOfflineAccount(previous.id); }
        else {
          const previous = readOfflineSession();
          if (previous && (previous.id !== account.id || previous.role !== account.role)) {
            clearLocalIdentity(); await purgeOfflineAccount(previous.id);
          }
        }
      } catch (error) {
        if (!alive || attempt !== generation.current) return;
        if (isConnectionFailure(error)) restoreCachedIdentity();
        else { offlineMode.current = false; setUser(null); setOffline(false); }
      } finally {
        checking = false;
        if (alive && attempt === generation.current) setLoading(false);
      }
    };
    void restore();
    const onUnauthorized = () => {
      generation.current++; offlineMode.current = false; setLoading(false);
      const previous = readOfflineSession(); clearLocalIdentity();
      if (previous) void purgeOfflineAccount(previous.id).catch(() => {});
      qc.clear(); setUser(null); setOffline(false);
    };
    const expiry = window.setInterval(() => {
      if (offlineMode.current || !navigator.onLine) {
        if (!readOfflineSession()) { generation.current++; offlineMode.current = false; qc.clear(); setUser(null); setOffline(false); }
        else if (navigator.onLine) void restore();
      }
    }, 15_000);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    window.addEventListener(CONNECTION_LOST_EVENT, restoreCachedIdentity);
    window.addEventListener(CONNECTION_RETRY_EVENT, restore);
    window.addEventListener('offline', restoreCachedIdentity);
    window.addEventListener('online', restore);
    return () => {
      alive = false; generation.current++; clearInterval(expiry);
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
      window.removeEventListener(CONNECTION_LOST_EVENT, restoreCachedIdentity);
      window.removeEventListener(CONNECTION_RETRY_EVENT, restore);
      window.removeEventListener('offline', restoreCachedIdentity);
      window.removeEventListener('online', restore);
    };
  }, [qc]);

  const login = useCallback(async (email: string, password: string, remember = false) => {
    generation.current++; offlineMode.current = false;
    clearLocalIdentity(); const u = await services.auth.login(email, password, remember); qc.clear(); setOffline(false); setUser(u); return u;
  }, [qc]);
  const logout = useCallback(async () => {
    generation.current++; offlineMode.current = false;
    clearLocalIdentity(); const id = user?.id; qc.clear(); setUser(null); setOffline(false);
    if (id) await purgeOfflineAccount(id).catch(() => {});
    await services.auth.logout();
  }, [qc, user?.id]);
  return <Ctx.Provider value={{ user, loading, offline, login, logout }}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react/only-export-components
export const HOME: Record<SessionUser['role'], string> = { AGRONOMO: '/agronomo/inicio', ADMIN: '/admin/inicio', PRODUCTOR: '/productor/inicio' };
