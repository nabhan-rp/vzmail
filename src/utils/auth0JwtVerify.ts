/**
 * Zero-dependency OIDC ID Token (ES256 / RS256) JWT verifier using Web Crypto (`crypto.subtle`).
 * Runs identically in Cloudflare Workers and Node.js 22+ (Express `server.ts`).
 * Supports Akun VZ (`https://accounts.vz.gay`) ECDSA P-256 (`ES256`) JWKS + `/oauth/userinfo`,
 * as well as legacy RS256 tokens during phased migration.
 */

import { sanitizeHandle } from './mailIdentity.ts';

export interface VerifiedAuth0Identity {
  sub: string;
  email: string | null;
  canonicalUsername: string;
  aud: string;
  iss: string;
  exp: number;
  vzMail?: string | null;
  vzMailActivated?: boolean;
  oneTimeUsernameEligible?: boolean;
  legacyAuth0Sub?: string | null;
  name?: string | null;
  birthdate?: string | null;
  gender?: string | null;
}

export type VerifiedVzIdentity = VerifiedAuth0Identity;

export interface ServiceBindingFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export type ApiAuthResult =
  | {
      ok: true;
      mode: 'auth0_jwt';
      user: VerifiedAuth0Identity;
      isPrivileged: false;
    }
  | {
      ok: true;
      mode: 'auth0_userinfo';
      user: VerifiedAuth0Identity;
      isPrivileged: false;
    }
  | {
      ok: true;
      mode: 'session_cookie';
      user: VerifiedAuth0Identity;
      isPrivileged: false;
    }
  | {
      ok: true;
      mode: 'relay_token';
      user: null;
      isPrivileged: true;
    }
  | {
      ok: true;
      mode: 'local_dev_fallback';
      user: null;
      isPrivileged: true;
    }
  | {
      ok: false;
      status: 401 | 403;
      error: string;
    };

export interface VerifyApiAuthOptions {
  authorizationHeader?: string | null;
  relayTokenHeader?: string | null;
  expectedRelayToken?: string | null;
  auth0Domain?: string | null;
  allowedClientIds?: readonly string[];
  allowOpaqueUserinfoFallback?: boolean;
  allowLocalDevFallback?: boolean;
  serviceFetcher?: ServiceBindingFetcher | null;
  sessionIdentity?: VerifiedAuth0Identity | null;
}

interface JwkKeyEntry extends JsonWebKey {
  kid?: string;
  use?: string;
  alg?: string;
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

interface ImportedJwkKey {
  alg: 'ES256' | 'RS256';
  key: CryptoKey;
}

interface JwksCacheEntry {
  fetchedAt: number;
  keys: Map<string, ImportedJwkKey>;
}

const DEFAULT_OIDC_DOMAIN = 'accounts.vz.gay';
export const DEFAULT_ADMIN_OWNER_EMAIL = 'nabhanraflipratama.id@gmail.com';

/**
 * Primary Akun VZ OIDC client IDs for VZ Mail & VZ Links (plus legacy transition IDs).
 */
export const DEFAULT_AUTH0_CLIENT_IDS = [
  'vzmail',
  'sn75KSPt8iU8RlhI5lCC6MY53yt85jy3',
  'BVT8uaChXUDLjuCDhtfPYXeSSWn6yuGa',
] as const;

/**
 * Seeded First-Party Client IDs registered in `accounts.vz.gay` (`vzaccounts`).
 */
export const VZ_FIRST_PARTY_CLIENT_IDS = [
  'vzmail',
  'vzportal',
  'vzmyaccount',
  'vzprofile',
  'vzforum',
  'vzmenfess',
  'vzrtc',
  'vzdesk',
  'vzbuilder',
  'vzjournal',
  'vzsupport',
  'vzwork',
  'vznurdb',
] as const;

/**
 * Explicit allowlist of official VZ Ecosystem Client IDs on `accounts.vz.gay`.
 * Used strictly on cross-ecosystem shortlink creation (`POST /api/links/shortlinks`) so sibling
 * VZ apps can authenticate users cleanly while Mail/Bio/Vault/PATCH/DELETE stay restricted to
 * VZ Mail & VZ Links Client IDs.
 */
export const VZ_ECOSYSTEM_AUTH0_CLIENT_IDS = [
  ...VZ_FIRST_PARTY_CLIENT_IDS,
  'BVT8uaChXUDLjuCDhtfPYXeSSWn6yuGa',
  'sn75KSPt8iU8RlhI5lCC6MY53yt85jy3',
  '4IL73jyKVqyeEjCDCNwFppA1wPHbftsf',
  'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im',
  'SD97tiMzc5D7oIrpVVWf6UN5xX0xjLBO',
  'wxhySCLqtKPGy53uEVWvH2RumGdIp1DP',
  'wiYoK9oMli0JtMDpRGiDmBWch0AY5rOz',
  'bhUmdBGTt9Tw39USPrbjhmnfR2f0zaJt',
  'BJn7iSsrE0vYFCXr0MubzG0x3RZ4tqxx',
] as const;

export function normalizeOidcDomain(issuerOrDomain?: string | null): string {
  const raw = (issuerOrDomain || DEFAULT_OIDC_DOMAIN).trim();
  if (!raw) return DEFAULT_OIDC_DOMAIN;
  try {
    const withScheme = raw.includes('://') ? raw : `https://${raw}`;
    const parsed = new URL(withScheme);
    const host = parsed.hostname.toLowerCase();
    return /^[a-z0-9.-]+$/.test(host) ? host : DEFAULT_OIDC_DOMAIN;
  } catch {
    const stripped = raw.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
    return /^[a-z0-9.-]+$/.test(stripped) ? stripped : DEFAULT_OIDC_DOMAIN;
  }
}

export function resolveEcosystemAuth0ClientIds(
  extraClientIdsCsv?: string | null,
  primaryClientIds: readonly string[] = DEFAULT_AUTH0_CLIENT_IDS
): string[] {
  const extra = (extraClientIdsCsv || '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^[A-Za-z0-9_-]{3,128}$/.test(id));
  const primary = primaryClientIds.map((id) => id.trim()).filter(Boolean);
  return Array.from(new Set([...VZ_ECOSYSTEM_AUTH0_CLIENT_IDS, ...primary, ...extra]));
}

const JWKS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const USERINFO_CACHE_TTL_MS = 60 * 1000; // 60 seconds
const USERINFO_CACHE_MAX_ENTRIES = 128;
const USERINFO_FETCH_TIMEOUT_MS = 5000;
const CLOCK_SKEW_SECONDS = 60;
const jwksCache = new Map<string, JwksCacheEntry>();
const userinfoCache = new Map<string, { fetchedAt: number; identity: VerifiedAuth0Identity }>();

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const normalized = padded + '='.repeat(padLen);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function deriveCanonicalUsernameFromClaims(claims: {
  preferred_username?: unknown;
  vz_mail?: unknown;
  nickname?: unknown;
  email?: unknown;
  name?: unknown;
  sub?: unknown;
}): string {
  const preferred =
    typeof claims.preferred_username === 'string' ? claims.preferred_username : '';
  const vzMail = typeof claims.vz_mail === 'string' ? claims.vz_mail : '';
  const vzMailLocal = vzMail.includes('@') ? vzMail.split('@')[0] : '';
  const nickname = typeof claims.nickname === 'string' ? claims.nickname : '';
  const email = typeof claims.email === 'string' ? claims.email : '';
  const name = typeof claims.name === 'string' ? claims.name : '';
  const sub = typeof claims.sub === 'string' ? claims.sub : '';

  const candidate =
    preferred ||
    vzMailLocal ||
    nickname ||
    (email ? email.split('@')[0] : '') ||
    name ||
    sub.split('|').pop() ||
    'user';
  return sanitizeHandle(candidate);
}

export async function constantTimeSecretMatch(
  provided: string,
  expected: string
): Promise<boolean> {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);

  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (
      a: ArrayBuffer | ArrayBufferView,
      b: ArrayBuffer | ArrayBufferView
    ) => boolean;
  };
  if (typeof subtle.timingSafeEqual === 'function') {
    return subtle.timingSafeEqual(providedHash, expectedHash);
  }

  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Guards cookie-authenticated mutating requests against cross-site request forgery
 * by ensuring `Origin` (or `Referer`) matches the current request origin.
 */
export function isSameOriginMutationRequest(
  method: string,
  expectedOrigin: string,
  originHeader?: string | null,
  refererHeader?: string | null
): boolean {
  const upper = method.toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') {
    return true;
  }
  const normalizedExpected = expectedOrigin.trim().replace(/\/+$/, '').toLowerCase();
  if (!normalizedExpected) return false;

  const trimmedOrigin = (originHeader || '').trim().replace(/\/+$/, '').toLowerCase();
  if (trimmedOrigin) {
    return trimmedOrigin === normalizedExpected;
  }

  const trimmedReferer = (refererHeader || '').trim();
  if (trimmedReferer) {
    try {
      return new URL(trimmedReferer).origin.toLowerCase() === normalizedExpected;
    } catch {
      return false;
    }
  }

  // Reject mutating cookie requests with neither Origin nor Referer
  return false;
}

async function fetchFromIdentityHost(
  domain: string,
  path: string,
  init: RequestInit,
  serviceFetcher?: ServiceBindingFetcher | null
): Promise<Response> {
  if (serviceFetcher && domain === DEFAULT_OIDC_DOMAIN) {
    try {
      const internalRes = await serviceFetcher.fetch(
        `https://vzaccounts.internal${path}`,
        init
      );
      if (internalRes.ok || internalRes.status < 500) {
        return internalRes;
      }
    } catch {
      // Fall through to HTTPS origin when Service Binding is unreachable
    }
  }
  return fetch(`https://${domain}${path}`, init);
}

async function loadJwksForDomain(
  domain: string,
  forceRefresh = false,
  serviceFetcher?: ServiceBindingFetcher | null
): Promise<Map<string, ImportedJwkKey>> {
  const now = Date.now();
  const cacheKey = `${domain}:${serviceFetcher ? 'rpc' : 'http'}`;
  const cached = jwksCache.get(cacheKey);
  if (!forceRefresh && cached && now - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }

  const res = await fetchFromIdentityHost(
    domain,
    '/.well-known/jwks.json',
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
    serviceFetcher
  );
  if (!res.ok) {
    if (cached) return cached.keys;
    throw new Error(`JWKS fetch failed (HTTP ${res.status})`);
  }

  const body = (await res.json().catch(() => null)) as { keys?: JwkKeyEntry[] } | null;
  const rawKeys = Array.isArray(body?.keys) ? body.keys : [];
  const keyMap = new Map<string, ImportedJwkKey>();

  for (const jwk of rawKeys) {
    if (!jwk.kid) continue;
    if (jwk.use && jwk.use !== 'sig') continue;

    // 1. ECDSA P-256 (ES256) — Primary signing key used by Akun VZ (`accounts.vz.gay`)
    if (jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.x && jwk.y) {
      try {
        const imported = await crypto.subtle.importKey(
          'jwk',
          {
            kty: 'EC',
            crv: 'P-256',
            x: jwk.x,
            y: jwk.y,
            ext: true,
          },
          {
            name: 'ECDSA',
            namedCurve: 'P-256',
          },
          false,
          ['verify']
        );
        keyMap.set(jwk.kid, { alg: 'ES256', key: imported });
      } catch {
        // Skip malformed EC JWK entry safely
      }
      continue;
    }

    // 2. RSA (RS256) — Legacy fallback during phased migration
    if (jwk.kty === 'RSA' && jwk.n && jwk.e) {
      try {
        const imported = await crypto.subtle.importKey(
          'jwk',
          {
            kty: 'RSA',
            n: jwk.n,
            e: jwk.e,
            alg: 'RS256',
            ext: true,
          },
          {
            name: 'RSASSA-PKCS1-v1_5',
            hash: 'SHA-256',
          },
          false,
          ['verify']
        );
        keyMap.set(jwk.kid, { alg: 'RS256', key: imported });
      } catch {
        // Skip malformed RSA JWK entry safely
      }
    }
  }

  jwksCache.set(cacheKey, { fetchedAt: now, keys: keyMap });
  return keyMap;
}

interface RawOidcClaims {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  azp?: string;
  exp?: number;
  nbf?: number;
  email?: string;
  nickname?: string;
  preferred_username?: string;
  name?: string;
  vz_mail?: string;
  vz_mail_activated?: boolean;
  one_time_username_eligible?: boolean;
  legacy_auth0_sub?: string;
  birthdate?: string;
  gender?: string;
}

function mapClaimsToIdentity(
  claims: RawOidcClaims,
  matchedAud: string,
  iss: string,
  exp: number
): VerifiedAuth0Identity {
  const canonicalUsername = deriveCanonicalUsernameFromClaims(claims);
  const vzMail =
    typeof claims.vz_mail === 'string' && claims.vz_mail.includes('@')
      ? claims.vz_mail.trim().toLowerCase()
      : `${canonicalUsername}@imy.li`;

  return {
    sub: (claims.sub || '').trim(),
    email: typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null,
    canonicalUsername,
    aud: matchedAud,
    iss,
    exp,
    vzMail,
    vzMailActivated:
      typeof claims.vz_mail_activated === 'boolean' ? claims.vz_mail_activated : undefined,
    oneTimeUsernameEligible:
      typeof claims.one_time_username_eligible === 'boolean'
        ? claims.one_time_username_eligible
        : undefined,
    legacyAuth0Sub:
      typeof claims.legacy_auth0_sub === 'string' && claims.legacy_auth0_sub.trim()
        ? claims.legacy_auth0_sub.trim()
        : null,
    name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : null,
    birthdate:
      typeof claims.birthdate === 'string' && claims.birthdate.trim()
        ? claims.birthdate.trim()
        : null,
    gender:
      typeof claims.gender === 'string' && claims.gender.trim() ? claims.gender.trim() : null,
  };
}

export async function verifyAuth0IdTokenJwt(
  token: string,
  options: {
    auth0Domain?: string | null;
    allowedClientIds?: readonly string[];
    serviceFetcher?: ServiceBindingFetcher | null;
  } = {}
): Promise<VerifiedAuth0Identity | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string; typ?: string }>(headerB64);
  const payload = decodeBase64UrlJson<RawOidcClaims>(payloadB64);

  if (!header || !payload) return null;
  if (
    (header.alg !== 'ES256' && header.alg !== 'RS256') ||
    typeof header.kid !== 'string' ||
    !header.kid
  ) {
    return null;
  }

  const domain = normalizeOidcDomain(options.auth0Domain);

  // Validate issuer strictly
  const expectedIss = `https://${domain}`;
  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  if (iss !== expectedIss && iss !== `${expectedIss}/`) {
    return null;
  }

  // Validate audience against allowed Client IDs
  const allowedAud = new Set<string>(
    (options.allowedClientIds && options.allowedClientIds.length > 0
      ? options.allowedClientIds
      : DEFAULT_AUTH0_CLIENT_IDS
    )
      .map((c) => c.trim())
      .filter(Boolean)
  );
  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  const matchedAud = audList.find((a) => typeof a === 'string' && allowedAud.has(a));
  if (!matchedAud) {
    return null;
  }
  // OIDC Core 1.0 §3.1.3.7: if multiple audiences exist, `azp` must match an allowed Client ID
  if (audList.length > 1) {
    const azp = typeof payload.azp === 'string' ? payload.azp.trim() : '';
    if (!azp || !allowedAud.has(azp)) {
      return null;
    }
  }

  // Validate temporal claims
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SECONDS < nowSec) {
    return null;
  }
  if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_SKEW_SECONDS > nowSec) {
    return null;
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
    return null;
  }

  // Resolve public signing key from JWKS (with 1x refresh on key rotation)
  let keys = await loadJwksForDomain(domain, false, options.serviceFetcher);
  let signingEntry = keys.get(header.kid);
  if (!signingEntry) {
    keys = await loadJwksForDomain(domain, true, options.serviceFetcher);
    signingEntry = keys.get(header.kid);
  }
  if (!signingEntry || signingEntry.alg !== header.alg) {
    return null;
  }

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = base64UrlToUint8Array(sigB64);
  const verifyAlg =
    signingEntry.alg === 'ES256'
      ? { name: 'ECDSA', hash: 'SHA-256' }
      : { name: 'RSASSA-PKCS1-v1_5' };

  const verified = await crypto.subtle.verify(
    verifyAlg,
    signingEntry.key,
    signatureBytes.buffer as ArrayBuffer,
    signingInput
  );
  if (!verified) {
    return null;
  }

  return mapClaimsToIdentity(payload, matchedAud, iss, payload.exp);
}

/**
 * Verifies an OIDC Access Token against the server-configured Akun VZ
 * `/oauth/userinfo` endpoint (with `/userinfo` fallback during transition).
 * Never accepts a client-supplied domain to prevent SSRF.
 */
export async function verifyAuth0OpaqueUserinfoToken(
  token: string,
  options: {
    auth0Domain?: string | null;
    serviceFetcher?: ServiceBindingFetcher | null;
  } = {}
): Promise<VerifiedAuth0Identity | null> {
  const trimmed = token.trim();
  if (trimmed.length < 16 || trimmed.length > 4096 || /[\s\r\n]/.test(trimmed)) {
    return null;
  }

  const domain = normalizeOidcDomain(options.auth0Domain);

  const cacheKey = await sha256Hex(`${domain}:${trimmed}`);
  const now = Date.now();
  const cached = userinfoCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < USERINFO_CACHE_TTL_MS) {
    return cached.identity;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), USERINFO_FETCH_TIMEOUT_MS);

  try {
    const requestInit: RequestInit = {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    };

    let res = await fetchFromIdentityHost(
      domain,
      '/oauth/userinfo',
      requestInit,
      options.serviceFetcher
    );
    if (res.status === 404 || res.status === 405) {
      res = await fetchFromIdentityHost(domain, '/userinfo', requestInit, options.serviceFetcher);
    }
    if (!res.ok) {
      return null;
    }

    const profile = (await res.json().catch(() => null)) as RawOidcClaims | null;
    if (!profile || typeof profile.sub !== 'string' || !profile.sub.trim()) {
      return null;
    }

    const identity = mapClaimsToIdentity(
      profile,
      'vz_userinfo',
      `https://${domain}`,
      Math.floor(now / 1000) + Math.floor(USERINFO_CACHE_TTL_MS / 1000)
    );

    if (userinfoCache.size >= USERINFO_CACHE_MAX_ENTRIES) {
      const oldestKey = userinfoCache.keys().next().value;
      if (oldestKey) userinfoCache.delete(oldestKey);
    }
    userinfoCache.set(cacheKey, { fetchedAt: now, identity });
    return identity;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyApiRequestAuth(
  options: VerifyApiAuthOptions
): Promise<ApiAuthResult> {
  const authHeader = (options.authorizationHeader || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const relayHeaderToken = (options.relayTokenHeader || '').trim();
  const expectedRelay = (options.expectedRelayToken || '').trim();

  // 1a. Explicit X-VZ-Relay-Token header (constant-time)
  if (expectedRelay && relayHeaderToken) {
    const matched = await constantTimeSecretMatch(relayHeaderToken, expectedRelay);
    if (matched) {
      return { ok: true, mode: 'relay_token', user: null, isPrivileged: true };
    }
    return {
      ok: false,
      status: 401,
      error: 'Token autentikasi relay tidak valid.',
    };
  }

  // 1b. Non-JWT Bearer token matching shared relay secret
  if (expectedRelay && bearerToken && !bearerToken.includes('.')) {
    const matched = await constantTimeSecretMatch(bearerToken, expectedRelay);
    if (matched) {
      return { ok: true, mode: 'relay_token', user: null, isPrivileged: true };
    }
    if (!options.allowOpaqueUserinfoFallback) {
      return {
        ok: false,
        status: 401,
        error: 'Token autentikasi relay tidak valid.',
      };
    }
  }

  // 2. OIDC ID Token / Access Token JWT verification (ES256 + RS256)
  if (bearerToken && bearerToken.split('.').length === 3) {
    try {
      const identity = await verifyAuth0IdTokenJwt(bearerToken, {
        auth0Domain: options.auth0Domain,
        allowedClientIds: options.allowedClientIds,
        serviceFetcher: options.serviceFetcher,
      });
      if (identity) {
        return {
          ok: true,
          mode: 'auth0_jwt',
          user: identity,
          isPrivileged: false,
        };
      }
    } catch {
      if (!options.allowOpaqueUserinfoFallback) {
        return {
          ok: false,
          status: 401,
          error: 'Gagal memverifikasi sesi Akun VZ. Silakan masuk ulang.',
        };
      }
    }
    if (!options.allowOpaqueUserinfoFallback) {
      return {
        ok: false,
        status: 401,
        error: 'Token sesi Akun VZ tidak valid atau sudah kedaluwarsa. Silakan masuk ulang.',
      };
    }
  }

  // 2b. Optional `/oauth/userinfo` verification for opaque / access tokens on ecosystem endpoints
  if (bearerToken && options.allowOpaqueUserinfoFallback) {
    const userinfoIdentity = await verifyAuth0OpaqueUserinfoToken(bearerToken, {
      auth0Domain: options.auth0Domain,
      serviceFetcher: options.serviceFetcher,
    });
    if (userinfoIdentity) {
      return {
        ok: true,
        mode: 'auth0_userinfo',
        user: userinfoIdentity,
        isPrivileged: false,
      };
    }
    return {
      ok: false,
      status: 401,
      error: 'Token sesi Akun VZ tidak valid atau sudah kedaluwarsa. Silakan masuk ulang.',
    };
  }

  // 2c. Verified HttpOnly server-side PKCE session cookie (`vzmail_session`)
  if (!bearerToken && !relayHeaderToken && options.sessionIdentity) {
    return {
      ok: true,
      mode: 'session_cookie',
      user: options.sessionIdentity,
      isPrivileged: false,
    };
  }

  // 3. Controlled local-dev / preview fallback (never active on production vz.gay / imy.li hosts)
  if (options.allowLocalDevFallback && !bearerToken && !relayHeaderToken) {
    return {
      ok: true,
      mode: 'local_dev_fallback',
      user: null,
      isPrivileged: true,
    };
  }

  return {
    ok: false,
    status: 401,
    error: 'Autentikasi Akun VZ diperlukan untuk mengakses endpoint ini.',
  };
}

/**
 * Verifies that an authenticated Akun VZ user owns the target canonical handle.
 * Privileged relay tokens and local dev preview mode pass through cleanly.
 */
export function assertCanonicalUserOwnership(
  auth: Extract<ApiAuthResult, { ok: true }>,
  targetUsername: string
): { ok: true } | { ok: false; status: 403; error: string } {
  if (auth.isPrivileged || !auth.user) {
    return { ok: true };
  }
  const normalizedTarget = sanitizeHandle(targetUsername);
  if (auth.user.canonicalUsername !== normalizedTarget) {
    return {
      ok: false,
      status: 403,
      error: `Akses ditolak: sesi aktif (@${auth.user.canonicalUsername}) tidak berhak mengakses data milik @${normalizedTarget}.`,
    };
  }
  return { ok: true };
}

/**
 * Verifies whether an authenticated request belongs to the designated VZ platform admin.
 */
export function isVerifiedAdminAuth(
  auth: Extract<ApiAuthResult, { ok: true }>,
  configuredAdminEmail?: string | null
): boolean {
  if (auth.isPrivileged) {
    return true;
  }
  const expectedEmail = (configuredAdminEmail || DEFAULT_ADMIN_OWNER_EMAIL)
    .trim()
    .toLowerCase();
  if (!expectedEmail) return false;
  return Boolean(auth.user?.email && auth.user.email.toLowerCase() === expectedEmail);
}

export type VerifiedApiAuth = Extract<ApiAuthResult, { ok: true }>;

export type ApiRouteAuthPolicy = 'public' | 'conditional' | 'protected';

/**
 * Shared route-level authentication policy used identically by both Cloudflare Worker
 * and Express authentication middleware.
 */
export function classifyApiRouteAuthPolicy(
  pathname: string,
  method: string,
  hasOwnerQueryParam: boolean
): ApiRouteAuthPolicy {
  const upperMethod = method.toUpperCase();

  if (pathname === '/api/health' && upperMethod === 'GET') {
    return 'public';
  }
  if (
    pathname === '/api/auth/login-url' ||
    pathname === '/api/auth/me' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/auth/preview-signin'
  ) {
    return 'public';
  }
  if (pathname === '/api/links/bio-click' && upperMethod === 'POST') {
    return 'public';
  }
  if (pathname.startsWith('/api/links/bio/') && upperMethod === 'GET') {
    return 'public';
  }
  if (
    pathname.startsWith('/api/links/avatar/') &&
    (upperMethod === 'GET' || upperMethod === 'HEAD')
  ) {
    return 'public';
  }
  if (pathname === '/api/links/shortlinks' && upperMethod === 'GET' && !hasOwnerQueryParam) {
    return 'public';
  }
  if (pathname === '/api/reports' && upperMethod === 'POST') {
    return 'conditional';
  }
  if (
    (pathname === '/api/links/shortlinks' && upperMethod === 'POST') ||
    (pathname.startsWith('/api/links/shortlinks/') && upperMethod === 'DELETE')
  ) {
    return 'conditional';
  }
  if (
    pathname.startsWith('/api/mail/') ||
    pathname.startsWith('/api/vzfiles/') ||
    pathname.startsWith('/api/links/') ||
    pathname.startsWith('/api/admin/')
  ) {
    return 'protected';
  }
  return 'public';
}

export function buildBearerAuthChallengeHeader(hasCredentials: boolean): string {
  return hasCredentials
    ? 'Bearer realm="vz-platform", error="invalid_token"'
    : 'Bearer realm="vz-platform"';
}

export function isLocalDevHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.run.app') ||
    host.endsWith('.webcontainer.io') ||
    host.endsWith('.stackblitz.io')
  );
}
