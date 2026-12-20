import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { setAccessToken, setRefreshHandler } from '@/core';
import { api, ApiError } from '@/lib/api';
import type { Me } from '@/lib/types';
import { useTheme } from '@/theme/ThemeProvider';
import { useI18n } from '@/i18n';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthValue {
  user: Me | null;
  status: Status;
  login: (input: { email: string; password: string; totp_code?: string }) => Promise<Me>;
  register: (input: { email: string; username: string; display_name: string; password: string }) => Promise<Me>;
  adoptSession: (result: { access_token: string; user: Me }) => Me;
  logout: () => Promise<void>;
  refreshUser: () => Promise<Me | null>;
  setUser: (user: Me | null) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const bootstrapped = useRef(false);
  const { setTheme, setPlatform, setDensity, setReducedMotion } = useTheme();
  const { setLang } = useI18n();

  const applyPreferences = useCallback(
    (next: Me | null) => {
      if (!next) return;
      setTheme(next.settings.theme);
      setLang(next.settings.language);
      setPlatform(next.settings.platform_theme ?? 'auto');
      setDensity(next.settings.density ?? 'comfortable');
      setReducedMotion(next.settings.reduced_motion ?? false);
    },
    [setTheme, setLang, setPlatform, setDensity, setReducedMotion],
  );

  const bootstrap = useCallback(async () => {
    setRefreshHandler(async () => {
      try {
        const result = await api.auth.refresh();
        setAccessToken(result.access_token);
        return result.access_token;
      } catch {
        setAccessToken(null);
        return null;
      }
    });
    try {
      const refreshed = await api.auth.refresh();
      setAccessToken(refreshed.access_token);
      const me = await api.me.get();
      setUser(me);
      applyPreferences(me);
      setStatus('authenticated');
    } catch {
      setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
    }
  }, [applyPreferences]);

  useEffect(() => {
    // React StrictMode mounts effects twice in development; bootstrapping twice would
    // fire two refreshes and invalidate the session.
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    void bootstrap();
    return () => setRefreshHandler(null);
  }, [bootstrap]);

  const login = useCallback(
    async (input: { email: string; password: string; totp_code?: string }) => {
      const result = await api.auth.login(input);
      setAccessToken(result.access_token);
      setUser(result.user);
      applyPreferences(result.user);
      setStatus('authenticated');
      return result.user;
    },
    [applyPreferences],
  );

  const register = useCallback(
    async (input: { email: string; username: string; display_name: string; password: string }) => {
      const result = await api.auth.register(input);
      setAccessToken(result.access_token);
      setUser(result.user);
      applyPreferences(result.user);
      setStatus('authenticated');
      return result.user;
    },
    [applyPreferences],
  );

  const adoptSession = useCallback(
    (result: { access_token: string; user: Me }) => {
      setAccessToken(result.access_token);
      setUser(result.user);
      applyPreferences(result.user);
      setStatus('authenticated');
      return result.user;
    },
    [applyPreferences],
  );

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
    setAccessToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api.me.get();
      setUser(me);
      return me;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, status, login, register, adoptSession, logout, refreshUser, setUser }),
    [user, status, login, register, adoptSession, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
