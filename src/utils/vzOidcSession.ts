/**
 * Shared Akun VZ (`https://accounts.vz.gay`) OIDC Authorization Code + PKCE (S256)
 * session, HttpOnly cookie, Service Binding RPC, and Dual-Identity Lookup utilities.
 * Uses only Web Crypto & Fetch APIs so it runs identically on Cloudflare Workers and Node.js 22+.
 */

import {
  normalizeOidcDomain,
  verifyAuth0IdTokenJwt,
  verifyAuth0OpaqueUserinfoToken,
  type ServiceBindingFetcher,
  type VerifiedAuth0Identity,
} from './auth0JwtVerify.ts';
import { sanitizeHandle } from './mailIdentity.ts';

export const VZ_SESSION_COOKIE_NAME = 'vzmail_session';
export const VZ_SESSION_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days
export const VZ_PKCE_TTL_SECONDS = 10 * 60; // 10 minutes
export const VZ_DEFAULT_OIDC_CLIENT_ID = 'vzmail';
export const VZ_DEFAULT_OIDC_SCOPE = 'openid profile email vz.mail';

export interface VzStoredSession {
  user: VerifiedAuth0Identity;
  idToken?: string | null;
  accessToken?: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface VzPkceTransaction {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  returnTo: string;
  createdAt: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateRandomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function computePkceChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function parseCookieHeader(cookieHeader?: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function readSessionTokenFromCookieHeader(cookieHeader?: string | null): string | null {
  const cookies = parseCookieHeader(cookieHeader);
  const raw = (cookies[VZ_SESSION_COOKIE_NAME] || '').trim();
  if (!raw || raw.length < 16 || raw.length > 256 || /[\s;,]/.test(raw)) {
    return null;
  }
  return raw;
}

export function buildSessionCookieHeader(
  rawToken: string,
  options: {
    isHttps: boolean;
    isPreviewHost?: boolean;
    maxAgeSeconds?: number;
  }
): string {
  const maxAge = Math.max(0, Math.floor(options.maxAgeSeconds ?? VZ_SESSION_TTL_SECONDS));
  const parts = [
    `${VZ_SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (options.isHttps && options.isPreviewHost) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else if (options.isHttps) {
    parts.push('SameSite=Lax', 'Secure');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(options: {
  isHttps: boolean;
  isPreviewHost?: boolean;
}): string {
  return buildSessionCookieHeader('', {
    isHttps: options.isHttps,
    isPreviewHost: options.isPreviewHost,
    maxAgeSeconds: 0,
  });
}

/**
 * Strictly validates a post-login redirect target so it is always a safe relative path on
 * the current host (prevents Open Redirects).
 */
export function sanitizeReturnToPath(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || !trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || /[\r\n]/.test(trimmed)) {
    return '/';
  }
  try {
    const parsed = new URL(trimmed, 'https://local.invalid');
    if (parsed.origin !== 'https://local.invalid') return '/';
    return `${parsed.pathname}${parsed.search}${parsed.hash}`.slice(0, 512) || '/';
  } catch {
    return '/';
  }
}

export function buildVzAuthorizeUrl(params: {
  oidcDomain: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope?: string;
  screenHint?: 'login' | 'signup';
}): string {
  const domain = normalizeOidcDomain(params.oidcDomain);
  const url = new URL(`https://${domain}/oauth/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.scope || VZ_DEFAULT_OIDC_SCOPE);
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (params.screenHint === 'signup') {
    url.searchParams.set('screen_hint', 'signup');
  }
  return url.toString();
}

export function buildVzLogoutUrl(oidcDomain: string, postLogoutRedirectUri: string): string {
  const domain = normalizeOidcDomain(oidcDomain);
  const url = new URL(`https://${domain}/oauth/logout`);
  url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri);
  return url.toString();
}

async function fetchVzAccountsEndpoint(
  oidcDomain: string,
  path: string,
  init: RequestInit,
  serviceFetcher?: ServiceBindingFetcher | null
): Promise<Response> {
  const domain = normalizeOidcDomain(oidcDomain);
  if (serviceFetcher && domain === 'accounts.vz.gay') {
    try {
      const internalRes = await serviceFetcher.fetch(
        `https://vzaccounts.internal${path}`,
        init
      );
      if (internalRes.ok || internalRes.status < 500) {
        return internalRes;
      }
    } catch {
      // Fall through to public HTTPS endpoint if Service Binding fails
    }
  }
  return fetch(`https://${domain}${path}`, init);
}

export async function exchangeVzAuthorizationCode(params: {
  oidcDomain: string;
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  allowedClientIds?: readonly string[];
  serviceFetcher?: ServiceBindingFetcher | null;
}): Promise<
  | {
      ok: true;
      user: VerifiedAuth0Identity;
      accessToken: string;
      idToken: string | null;
    }
  | { ok: false; error: string }
> {
  const domain = normalizeOidcDomain(params.oidcDomain);
  const form = new URLSearchParams();
  form.set('grant_type', 'authorization_code');
  form.set('client_id', params.clientId);
  form.set('code', params.code);
  form.set('redirect_uri', params.redirectUri);
  form.set('code_verifier', params.codeVerifier);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const tokenRes = await fetchVzAccountsEndpoint(
      domain,
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: form.toString(),
        signal: controller.signal,
      },
      params.serviceFetcher
    );

    const tokenJson = (await tokenRes.json().catch(() => null)) as {
      access_token?: string;
      id_token?: string;
      error?: string;
      error_description?: string;
    } | null;

    if (!tokenRes.ok || !tokenJson?.access_token) {
      return {
        ok: false,
        error:
          tokenJson?.error_description ||
          tokenJson?.error ||
          `Penukaran kode sesi gagal (HTTP ${tokenRes.status}).`,
      };
    }

    const accessToken = tokenJson.access_token;
    const idToken = typeof tokenJson.id_token === 'string' ? tokenJson.id_token : null;

    // Fetch authoritative profile from `/oauth/userinfo` and also verify `id_token` if present
    const [userinfoIdentity, idTokenIdentity] = await Promise.all([
      verifyAuth0OpaqueUserinfoToken(accessToken, {
        auth0Domain: domain,
        serviceFetcher: params.serviceFetcher,
      }),
      idToken
        ? verifyAuth0IdTokenJwt(idToken, {
            auth0Domain: domain,
            allowedClientIds: params.allowedClientIds || [params.clientId],
            serviceFetcher: params.serviceFetcher,
          })
        : Promise.resolve(null),
    ]);

    const mergedBase = userinfoIdentity || idTokenIdentity;
    if (!mergedBase) {
      return {
        ok: false,
        error: 'Gagal memverifikasi profil Akun VZ dari token yang diterima.',
      };
    }

    const mergedUser: VerifiedAuth0Identity = {
      ...mergedBase,
      email: userinfoIdentity?.email ?? idTokenIdentity?.email ?? null,
      vzMail:
        userinfoIdentity?.vzMail ??
        idTokenIdentity?.vzMail ??
        `${mergedBase.canonicalUsername}@imy.li`,
      vzMailActivated:
        userinfoIdentity?.vzMailActivated ?? idTokenIdentity?.vzMailActivated ?? false,
      oneTimeUsernameEligible:
        userinfoIdentity?.oneTimeUsernameEligible ??
        idTokenIdentity?.oneTimeUsernameEligible ??
        false,
      legacyAuth0Sub:
        userinfoIdentity?.legacyAuth0Sub ?? idTokenIdentity?.legacyAuth0Sub ?? null,
      name: userinfoIdentity?.name ?? idTokenIdentity?.name ?? null,
      birthdate: userinfoIdentity?.birthdate ?? idTokenIdentity?.birthdate ?? null,
      gender: userinfoIdentity?.gender ?? idTokenIdentity?.gender ?? null,
    };

    return {
      ok: true,
      user: mergedUser,
      accessToken,
      idToken,
    };
  } catch {
    return {
      ok: false,
      error: 'Layanan autentikasi Akun VZ sedang tidak dapat dijangkau. Coba lagi sesaat lagi.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function callVzAccountsActivateMail(params: {
  oidcDomain: string;
  internalRpcSecret?: string | null;
  userId: string;
  acceptTerms: true;
  serviceFetcher?: ServiceBindingFetcher | null;
}): Promise<
  | {
      ok: true;
      vzMail?: string;
      vzMailActivated: true;
      vzMailActivatedAt?: string;
      remoteSynced: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const secret = (params.internalRpcSecret || '').trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: 'Sinkronisasi aktivasi Akun VZ belum dikonfigurasi di server.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetchVzAccountsEndpoint(
      params.oidcDomain,
      '/internal/v1/mail/activate',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-VZ-Internal-Secret': secret,
        },
        body: JSON.stringify({
          userId: params.userId,
          acceptTerms: params.acceptTerms,
        }),
        signal: controller.signal,
      },
      params.serviceFetcher
    );

    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      vz_mail?: string;
      vzMail?: string;
      vz_mail_activated?: boolean;
      vzMailActivated?: boolean;
      vz_mail_activated_at?: string;
      vzMailActivatedAt?: string;
    } | null;

    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        status: res.status >= 400 && res.status < 600 ? res.status : 502,
        error:
          payload?.error ||
          'Gagal mengaktifkan alamat VZ Mail pada Akun VZ. Silakan coba lagi.',
      };
    }

    return {
      ok: true,
      vzMail: payload.vz_mail || payload.vzMail,
      vzMailActivated: true,
      vzMailActivatedAt:
        payload.vz_mail_activated_at || payload.vzMailActivatedAt || new Date().toISOString(),
      remoteSynced: true,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Gagal menghubungi Akun VZ untuk menyimpan aktivasi VZ Mail.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function callVzAccountsSecurityOverview(params: {
  oidcDomain: string;
  internalRpcSecret?: string | null;
  userId: string;
  serviceFetcher?: ServiceBindingFetcher | null;
}): Promise<{
  username?: string;
  vzMail?: string;
  vzMailActivated?: boolean;
  oneTimeUsernameEligible?: boolean;
} | null> {
  const secret = (params.internalRpcSecret || '').trim();
  if (!secret || !params.userId.trim()) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetchVzAccountsEndpoint(
      params.oidcDomain,
      `/internal/v1/security/overview?userId=${encodeURIComponent(params.userId)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-VZ-Internal-Secret': secret,
        },
        signal: controller.signal,
      },
      params.serviceFetcher
    );
    if (!res.ok) return null;

    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      account?: {
        username?: string;
        vzMail?: string;
        vz_mail?: string;
        vzMailActivated?: boolean;
        vz_mail_activated?: boolean;
        oneTimeUsernameEligible?: boolean;
        one_time_username_eligible?: boolean;
      };
      username?: string;
      vzMail?: string;
      vz_mail?: string;
      vzMailActivated?: boolean;
      vz_mail_activated?: boolean;
      oneTimeUsernameEligible?: boolean;
      one_time_username_eligible?: boolean;
    } | null;

    if (!payload) return null;
    const src = payload.account || payload;
    const username = typeof src.username === 'string' && src.username.trim()
      ? sanitizeHandle(src.username)
      : undefined;
    const vzMail =
      typeof (src.vzMail ?? src.vz_mail) === 'string'
        ? String(src.vzMail ?? src.vz_mail).trim().toLowerCase()
        : undefined;
    const vzMailActivated =
      typeof (src.vzMailActivated ?? src.vz_mail_activated) === 'boolean'
        ? Boolean(src.vzMailActivated ?? src.vz_mail_activated)
        : undefined;
    const oneTimeUsernameEligible =
      typeof (src.oneTimeUsernameEligible ?? src.one_time_username_eligible) === 'boolean'
        ? Boolean(src.oneTimeUsernameEligible ?? src.one_time_username_eligible)
        : undefined;

    return { username, vzMail, vzMailActivated, oneTimeUsernameEligible };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface DualIdentityLookupKeys {
  subs: string[];
  emails: string[];
  handles: string[];
  primaryHandle: string | null;
  vzMail: string | null;
}

export function extractInternalRpcIdentity(
  getHeader: (name: string) => string | null | undefined
): DualIdentityLookupKeys {
  const sub = (getHeader('X-VZ-User-Sub') || '').trim();
  const legacySub = (getHeader('X-VZ-Legacy-Sub') || '').trim();
  const email = (getHeader('X-VZ-User-Email') || '').trim().toLowerCase();
  const vzMail = (
    getHeader('X-VZ-User-VzMail') ||
    getHeader('X-VZ-Mail') ||
    ''
  )
    .trim()
    .toLowerCase();
  const explicitUsername = (getHeader('X-VZ-Username') || '').trim();

  const subs = Array.from(new Set([sub, legacySub].filter((v) => v.length > 0 && v.length <= 180)));
  const emails = Array.from(
    new Set([email, vzMail].filter((v) => v.includes('@') && v.length <= 254))
  );

  const handleCandidates: string[] = [];
  if (explicitUsername) {
    handleCandidates.push(sanitizeHandle(explicitUsername));
  }
  if (vzMail.includes('@')) {
    handleCandidates.push(sanitizeHandle(vzMail.split('@')[0]));
  }
  if (email.includes('@')) {
    handleCandidates.push(sanitizeHandle(email.split('@')[0]));
  }

  const handles = Array.from(new Set(handleCandidates.filter((h) => h.length >= 2)));
  return {
    subs,
    emails,
    handles,
    primaryHandle: handles[0] || null,
    vzMail: vzMail || (handles[0] ? `${handles[0]}@imy.li` : null),
  };
}

export interface EcosystemSummaryHighlight {
  labelId: string;
  labelEn: string;
  value: string;
}

export interface EcosystemUserSummaryPayload {
  ok: true;
  serviceId: string;
  hasActivity: boolean;
  summaryId: string;
  summaryEn: string;
  highlights: EcosystemSummaryHighlight[];
  lastActivityAt: string | null;
}
