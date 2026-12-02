import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import type { VatsimUser } from '@fssphone/shared';
import socketService, { retryDelay } from '../services/socketService';
import { BrowserLoginUnavailable, browserLogin, isDesktop } from '../services/desktop';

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
  /** On the controller list, or an admin. The server checks again at sign-on. */
  isController: boolean;
  /** The server has refused this account. */
  isBlocked: boolean;
  /** The desktop app is waiting for sign-in to finish in the browser. */
  isSigningIn: boolean;
  /** Why the last sign-in didn't work, if it didn't. */
  loginError: string | null;
  login: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<VatsimUser | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [isLoading, setIsLoading] = useState(!!token);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isController, setIsController] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setIsAdmin(false);
    setIsController(false);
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
        const data = await res.json() as { user: VatsimUser; admin?: boolean; controller?: boolean };
        if (abort.signal.aborted) return;
        setUser(data.user);
        setIsAdmin(Boolean(data.admin));
        setIsController(Boolean(data.controller));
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
    if (!isDesktop) {
      window.location.href = `${SERVER_URL}/auth/vatsim`;
      return;
    }
    // The desktop app signs in through the user's own browser, where they're usually signed in to VATSIM already
    setIsSigningIn(true);
    setLoginError(null);
    browserLogin(SERVER_URL)
      .then(newToken => {
        localStorage.setItem(TOKEN_KEY, newToken);
        setToken(newToken);
      })
      .catch(problem => {
        if (problem instanceof BrowserLoginUnavailable) window.location.href = `${SERVER_URL}/auth/vatsim`;
        else setLoginError(problem instanceof Error ? problem.message : 'Sign-in failed');
      })
      .finally(() => setIsSigningIn(false));
  }, []);

  // Ask the user to sign in again instead of retrying with an expired login
  useEffect(() => socketService.onSessionExpired(logout), [logout]);
  useEffect(() => socketService.onBlocked(() => setIsBlocked(true)), []);

  // Called from AuthCallback to store the token
  const value: AuthContextValue = { user, token, isLoading, isAdmin, isController, isBlocked, isSigningIn, loginError, login, logout };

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
