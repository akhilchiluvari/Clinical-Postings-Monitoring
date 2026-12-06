import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { api, ApiError, type AuthSession, type ConsentStatus, type LoginResult } from '@/api';
import { stopShiftTracking } from '@/tracking/tracker';

import { clearSession, getInstallId, loadSession, saveSession } from './storage';

export type AuthStatus = 'loading' | 'signed-out' | 'needs-consent' | 'ready';

interface AuthContextValue {
  status: AuthStatus;
  session: AuthSession | null;
  consent: ConsentStatus | null;
  /** Credentials carried from login to first login; held in memory only, never in route params. */
  pendingFirstLogin: { rollNumber: string; temporaryPassword: string } | null;
  login(rollNumber: string, password: string): Promise<LoginResult>;
  completeFirstLogin(rollNumber: string, newPassword: string): Promise<LoginResult>;
  cancelFirstLogin(): void;
  refreshConsent(): Promise<void>;
  signOut(): Promise<void>;
  /** Call when an API call fails: signs out on an expired session. Returns true if it did. */
  handleAuthError(error: unknown): Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.');
  return value;
}

/** Signed-in session; only for screens behind the `ready` / `needs-consent` guards. */
export function useSession(): AuthSession {
  const { session } = useAuth();
  if (!session) throw new Error('No session: this screen must be guarded.');
  return session;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<AuthSession | null>(null);
  const [consent, setConsent] = useState<ConsentStatus | null>(null);
  const [pendingFirstLogin, setPendingFirstLogin] = useState<AuthContextValue['pendingFirstLogin']>(null);
  const sessionRef = useRef<AuthSession | null>(null);

  const reset = useCallback(async () => {
    sessionRef.current = null;
    setSession(null);
    setConsent(null);
    setStatus('signed-out');
    await clearSession();
  }, []);

  const enter = useCallback(
    async (next: AuthSession) => {
      try {
        const c = await api.getConsentStatus(next.accessToken);
        sessionRef.current = next;
        setSession(next);
        setConsent(c);
        setStatus(c.accepted === true ? 'ready' : 'needs-consent');
      } catch (error) {
        if (error instanceof ApiError && error.code === 'unauthorized') {
          await reset();
          return;
        }
        // Offline at start-up: keep the saved session and let screens retry.
        sessionRef.current = next;
        setSession(next);
        setStatus('ready');
      }
    },
    [reset],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const saved = await loadSession();
      if (cancelled) return;
      if (saved) await enter(saved);
      else setStatus('signed-out');
    })();
    return () => {
      cancelled = true;
    };
  }, [enter]);

  const login = useCallback(
    async (rollNumber: string, password: string) => {
      const result = await api.login(rollNumber, password, await getInstallId());
      if (result.status === 'first-login-required') {
        setPendingFirstLogin({ rollNumber: rollNumber.trim(), temporaryPassword: password });
      } else if (result.status === 'signed-in') {
        await saveSession(result.session);
        await enter(result.session);
      }
      return result;
    },
    [enter],
  );

  const completeFirstLogin = useCallback(
    async (rollNumber: string, newPassword: string) => {
      const result = await login(rollNumber, newPassword);
      if (result.status === 'signed-in') setPendingFirstLogin(null);
      return result;
    },
    [login],
  );

  const refreshConsent = useCallback(async () => {
    const current = sessionRef.current;
    if (current) await enter(current);
  }, [enter]);

  const signOut = useCallback(async () => {
    const current = sessionRef.current;
    await stopShiftTracking('signed-out');
    if (current) {
      try {
        await api.signOut(current.accessToken);
      } catch {
        // Signing out locally is enough; the token expires on the server.
      }
    }
    await reset();
  }, [reset]);

  const handleAuthError = useCallback(
    async (error: unknown) => {
      if (error instanceof ApiError && error.code === 'unauthorized') {
        await reset();
        return true;
      }
      return false;
    },
    [reset],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      consent,
      pendingFirstLogin,
      login,
      completeFirstLogin,
      cancelFirstLogin: () => setPendingFirstLogin(null),
      refreshConsent,
      signOut,
      handleAuthError,
    }),
    [status, session, consent, pendingFirstLogin, login, completeFirstLogin, refreshConsent, signOut, handleAuthError],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
