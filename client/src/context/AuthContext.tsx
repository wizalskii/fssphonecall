import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import type { VatsimUser } from '@fssphone/shared';
import socketService, { retryDelay } from '../services/socketService';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
const TOKEN_KEY = 'fssphone_token';
/** After this many failed tries the page stops waiting and shows the sign-in card. Retries continue. */
const MAX_LOADING_FAILURES = 3;

interface AuthContextValue {
  user: VatsimUser | null;
  token: string | null;
  isLoading: boolean;
  /** Can open the admin page. The server checks again on every request. */
  isAdmin: boolean;
  /** The server has refused this account. */
  isBlocked: boolean;
  login: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<VatsimUser | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [isLoading, setIsLoading] = useState(!!token);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setIsAdmin(false);
    setIsBlocked(false);
  }, []);

  // Validate token and fetch user on mount / token change
  useEffect(() => {
    if (!token) {
      // Signing out must close the phone connection on every page, not just the phone pages
      socketService.disconnect();
      setUser(null);
      setIsLoading(false);
      return;
    }

    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const abort = new AbortController();
    setIsLoading(true);

    const loadUser = async () => {
      try {
        const res = await fetch(`${SERVER_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: abort.signal,
        });
        if (abort.signal.aborted) return;
        if (res.status === 401) {
          logout();
          return;
        }
        if (!res.ok) throw new Error(`Could not load user (${res.status})`);
        const data = await res.json() as { user: VatsimUser; admin?: boolean };
        if (abort.signal.aborted) return;
        setUser(data.user);
        setIsAdmin(Boolean(data.admin));
        setIsLoading(false);
      } catch {
        // A network or server problem doesn't mean the login is bad, so keep it and try again
        if (abort.signal.aborted) return;
        retryTimer = setTimeout(loadUser, retryDelay(failures++));
        if (failures >= MAX_LOADING_FAILURES) setIsLoading(false);
      }
    };
    void loadUser();

    return () => {
      abort.abort();
      clearTimeout(retryTimer);
    };
  }, [token, logout]);

  const login = useCallback(() => {
    window.location.href = `${SERVER_URL}/auth/vatsim`;
  }, []);

  // Ask the user to sign in again instead of retrying with an expired login
  useEffect(() => socketService.onSessionExpired(logout), [logout]);
  useEffect(() => socketService.onBlocked(() => setIsBlocked(true)), []);

  // Called from AuthCallback to store the token
  const value: AuthContextValue = { user, token, isLoading, isAdmin, isBlocked, login, logout };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Save token received from OAuth callback redirect */
export function saveAuthToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
