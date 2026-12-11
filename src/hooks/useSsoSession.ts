import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, setApiAuthTokenProvider } from '../utils/apiAuthClient';
import { LINKS_CANONICAL_ORIGIN, resolveAuth0Config } from '../utils/auth0Config';
import { sanitizeHandle } from '../utils/mailIdentity';

export type CrossServiceOffer =
  | 'offer_links_after_mail'
  | 'offer_mail_after_links'
  | null;

export interface SsoSession {
  isAuthenticated: boolean;
  authProvider: 'vzaccounts' | 'auth0' | 'local';
  username: string;
  birthDate: string; // YYYY-MM-DD
  mailActivated: boolean;
  vzMailActivated: boolean;
  vzMail?: string;
  oneTimeUsernameEligible: boolean;
  linksActivated: boolean;
  primaryDomain: string;
  email?: string;
  name?: string;
  picture?: string;
  sub?: string;
}

interface ServerAuthMeUser {
  sub: string;
  email: string | null;
  username: string;
  displayName?: string | null;
  vzMail?: string | null;
  vzMailActivated?: boolean;
  oneTimeUsernameEligible?: boolean;
  legacyAuth0Sub?: string | null;
  birthdate?: string | null;
  gender?: string | null;
  picture?: string | null;
}

interface UserModulePrefs {
  birthDate: string;
  mailHiddenLocally: boolean;
  linksActivated: boolean;
  primaryDomain: string;
}

const MODULE_PREFS_KEY = 'vz_sso_module_prefs_v4';
export const ADMIN_OWNER_EMAIL = 'nabhanraflipratama.id@gmail.com';

const DEFAULT_PREFS: UserModulePrefs = {
  birthDate: '2001-05-14',
  mailHiddenLocally: false,
  linksActivated: false,
  primaryDomain: 'imy.li',
};

const SIGNED_OUT_SESSION: SsoSession = {
  isAuthenticated: false,
  authProvider: 'vzaccounts',
  username: '',
  birthDate: '',
  mailActivated: false,
  vzMailActivated: false,
  oneTimeUsernameEligible: false,
  linksActivated: false,
  primaryDomain: 'imy.li',
};

export function calculateAgeFromDob(birthDate: string): number | null {
  if (!birthDate) return null;
  const parts = birthDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;

  const [year, month, day] = parts;
  const today = new Date();
  const dob = new Date(year, month - 1, day);
  if (Number.isNaN(dob.getTime()) || dob > today) return null;

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age -= 1;
  }
  return age;
}

function readAllPrefs(): Record<string, UserModulePrefs> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MODULE_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<UserModulePrefs>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, UserModulePrefs> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object') {
        out[k] = {
          birthDate:
            typeof v.birthDate === 'string' ? v.birthDate : DEFAULT_PREFS.birthDate,
          mailHiddenLocally: Boolean(v.mailHiddenLocally),
          linksActivated: Boolean(v.linksActivated),
          primaryDomain:
            typeof v.primaryDomain === 'string' && v.primaryDomain
              ? v.primaryDomain
              : DEFAULT_PREFS.primaryDomain,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function useSsoSession() {
  const oidcConfig = useMemo(() => resolveAuth0Config(), []);
  const auth0Domain = oidcConfig.domain;

  const [isLoading, setIsLoading] = useState(true);
  const [serverUser, setServerUser] = useState<ServerAuthMeUser | null>(null);
  const [authError, setAuthError] = useState<Error | null>(null);
  const [isActivatingMail, setIsActivatingMail] = useState(false);
  const [mailActivationError, setMailActivationError] = useState<string | null>(null);
  const bearerTokenRef = useRef<string | null>(null);

  const [prefsMap, setPrefsMap] = useState<Record<string, UserModulePrefs>>(() =>
    readAllPrefs()
  );
  const [crossOffer, setCrossOffer] = useState<CrossServiceOffer>(null);

  // Hydrate Akun VZ session from server HttpOnly PKCE cookie (`/api/auth/me`)
  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        bearerTokenRef.current = null;
        setServerUser(null);
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        authenticated?: boolean;
        user?: ServerAuthMeUser | null;
        bearerToken?: string | null;
      } | null;

      if (data?.authenticated && data.user && data.user.sub) {
        bearerTokenRef.current = data.bearerToken || null;
        setServerUser(data.user);
      } else {
        bearerTokenRef.current = null;
        setServerUser(null);
      }
    } catch {
      bearerTokenRef.current = null;
      setServerUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const errParam = url.searchParams.get('auth_error');
      if (errParam) {
        setAuthError(new Error(errParam));
        url.searchParams.delete('auth_error');
        window.history.replaceState({}, document.title, url.toString());
      }
    }
    void refreshSession();
  }, [refreshSession]);

  // Register in-memory Bearer token provider for same-origin `/api/*` calls
  useEffect(() => {
    if (!serverUser) {
      setApiAuthTokenProvider(null);
      return;
    }
    setApiAuthTokenProvider(async () => bearerTokenRef.current);
    return () => {
      setApiAuthTokenProvider(null);
    };
  }, [serverUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(MODULE_PREFS_KEY, JSON.stringify(prefsMap));
    } catch {
      // Ignore storage errors
    }
  }, [prefsMap]);

  const userKey = useMemo(() => {
    if (!serverUser) return null;
    return serverUser.sub || sanitizeHandle(serverUser.username || 'user');
  }, [serverUser]);

  const session: SsoSession = useMemo(() => {
    if (serverUser && userKey) {
      const prefs = prefsMap[userKey] || DEFAULT_PREFS;
      const username = sanitizeHandle(serverUser.username || 'user');
      const primaryDomain = prefs.primaryDomain || 'imy.li';
      const vzMailActivated = Boolean(serverUser.vzMailActivated);
      return {
        isAuthenticated: true,
        authProvider: 'vzaccounts',
        username,
        birthDate: serverUser.birthdate || prefs.birthDate,
        mailActivated: vzMailActivated && !prefs.mailHiddenLocally,
        vzMailActivated,
        vzMail: serverUser.vzMail || `${username}@${primaryDomain}`,
        oneTimeUsernameEligible: Boolean(serverUser.oneTimeUsernameEligible),
        linksActivated: prefs.linksActivated,
        primaryDomain,
        email: serverUser.email || undefined,
        name: serverUser.displayName || username,
        picture: serverUser.picture || undefined,
        sub: serverUser.sub,
      };
    }

    return SIGNED_OUT_SESSION;
  }, [serverUser, userKey, prefsMap]);

  const isAdminOwner = useMemo(() => {
    return Boolean(
      serverUser?.email && serverUser.email.toLowerCase() === ADMIN_OWNER_EMAIL
    );
  }, [serverUser]);

  const age = session.isAuthenticated ? calculateAgeFromDob(session.birthDate) : null;
  const isVerifiedAdult21 = Boolean(session.isAuthenticated && age !== null && age >= 21);

  const startOidcRedirect = useCallback(
    async (screenHint?: 'signup') => {
      if (typeof window === 'undefined') return;
      if (oidcConfig.isImyExternalHost) {
        window.location.assign(`${LINKS_CANONICAL_ORIGIN}/`);
        return;
      }
      setAuthError(null);
      try {
        const returnTo = `${window.location.pathname}${window.location.search}`;
        const params = new URLSearchParams({ returnTo });
        if (screenHint === 'signup') {
          params.set('screen_hint', 'signup');
        }
        const res = await fetch(`/api/auth/login-url?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          authorizeUrl?: string;
          error?: string;
        } | null;
        if (!res.ok || !data?.authorizeUrl) {
          throw new Error(
            data?.error || 'Tidak dapat memulai sesi masuk Akun VZ saat ini.'
          );
        }
        window.location.assign(data.authorizeUrl);
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err
            : new Error('Gagal menghubungkan ke halaman masuk Akun VZ.')
        );
      }
    },
    [oidcConfig.isImyExternalHost]
  );

  const loginWithAuth0 = useCallback(() => {
    void startOidcRedirect();
  }, [startOidcRedirect]);

  const signupWithAuth0 = useCallback(() => {
    void startOidcRedirect('signup');
  }, [startOidcRedirect]);

  const signOut = useCallback(() => {
    setCrossOffer(null);
    setMailActivationError(null);
    void (async () => {
      try {
        const res = await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          logoutUrl?: string;
        } | null;
        bearerTokenRef.current = null;
        setServerUser(null);
        setApiAuthTokenProvider(null);
        if (
          typeof window !== 'undefined' &&
          data?.logoutUrl &&
          !window.location.hostname.includes('localhost') &&
          !window.location.hostname.includes('127.0.0.1') &&
          !window.location.hostname.endsWith('.run.app')
        ) {
          window.location.assign(data.logoutUrl);
        }
      } catch {
        bearerTokenRef.current = null;
        setServerUser(null);
        setApiAuthTokenProvider(null);
      }
    })();
  }, []);

  const updateActivePrefs = useCallback(
    (updater: (prev: UserModulePrefs) => UserModulePrefs) => {
      if (serverUser && userKey) {
        setPrefsMap((prevMap) => {
          const current = prevMap[userKey] || DEFAULT_PREFS;
          return {
            ...prevMap,
            [userKey]: updater(current),
          };
        });
      }
    },
    [serverUser, userKey]
  );

  /**
   * Explicitly opts in and activates the user's reserved `@imy.li` mailbox
   * by syncing with Akun VZ (`POST /api/mail/activate-opt-in`).
   */
  const activateMail = useCallback(
    async (
      triggerCrossOffer = true,
      acceptTerms = true
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!serverUser) {
        return { ok: false, error: 'Silakan masuk dengan Akun VZ terlebih dahulu.' };
      }

      // If already activated in Akun VZ and merely hidden locally, unhide cleanly
      if (serverUser.vzMailActivated) {
        updateActivePrefs((prev) => ({ ...prev, mailHiddenLocally: false }));
        const currentPrefs = userKey ? prefsMap[userKey] || DEFAULT_PREFS : DEFAULT_PREFS;
        if (triggerCrossOffer && !currentPrefs.linksActivated) {
          setCrossOffer('offer_links_after_mail');
        } else {
          setCrossOffer(null);
        }
        return { ok: true };
      }

      if (!acceptTerms) {
        const msg =
          'Anda harus menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum mengaktifkan VZ Mail.';
        setMailActivationError(msg);
        return { ok: false, error: msg };
      }

      setIsActivatingMail(true);
      setMailActivationError(null);

      try {
        const res = await apiFetch('/api/mail/activate-opt-in', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            acceptTerms: true,
            username: session.username,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          vzMail?: string;
          vzMailActivated?: boolean;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          const msg =
            data?.error ||
            'Gagal mengaktifkan alamat VZ Mail. Silakan coba beberapa saat lagi.';
          setMailActivationError(msg);
          return { ok: false, error: msg };
        }

        setServerUser((prev) =>
          prev
            ? {
                ...prev,
                vzMail: data.vzMail || prev.vzMail,
                vzMailActivated: true,
                oneTimeUsernameEligible: false,
              }
            : prev
        );
        updateActivePrefs((prev) => ({ ...prev, mailHiddenLocally: false }));

        const currentPrefs = userKey ? prefsMap[userKey] || DEFAULT_PREFS : DEFAULT_PREFS;
        if (triggerCrossOffer && !currentPrefs.linksActivated) {
          setCrossOffer('offer_links_after_mail');
        } else {
          setCrossOffer(null);
        }
        return { ok: true };
      } catch {
        const msg = 'Koneksi terganggu saat mengaktifkan VZ Mail. Silakan coba lagi.';
        setMailActivationError(msg);
        return { ok: false, error: msg };
      } finally {
        setIsActivatingMail(false);
      }
    },
    [serverUser, session.username, userKey, prefsMap, updateActivePrefs]
  );

  const deactivateMail = useCallback(() => {
    updateActivePrefs((prev) => ({ ...prev, mailHiddenLocally: true }));
    setCrossOffer(null);
  }, [updateActivePrefs]);

  const activateLinks = useCallback(
    (triggerCrossOffer = true) => {
      updateActivePrefs((prev) => ({ ...prev, linksActivated: true }));
      if (triggerCrossOffer && !session.mailActivated) {
        setCrossOffer('offer_mail_after_links');
      } else {
        setCrossOffer(null);
      }
    },
    [session.mailActivated, updateActivePrefs]
  );

  const deactivateLinks = useCallback(() => {
    updateActivePrefs((prev) => ({ ...prev, linksActivated: false }));
    setCrossOffer(null);
  }, [updateActivePrefs]);

  const dismissCrossOffer = useCallback(() => {
    setCrossOffer(null);
  }, []);

  return {
    session,
    isAdminOwner,
    isLoading,
    authError,
    isActivatingMail,
    mailActivationError,
    auth0Domain,
    auth0ClientId: oidcConfig.clientId,
    auth0AppName: oidcConfig.appName,
    auth0Service: oidcConfig.service,
    age,
    isVerifiedAdult21,
    crossOffer,
    refreshSession,
    loginWithAuth0,
    signupWithAuth0,
    signOut,
    activateMail,
    deactivateMail,
    activateLinks,
    deactivateLinks,
    dismissCrossOffer,
  };
}
