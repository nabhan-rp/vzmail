/**
 * Cloudflare Worker Akun VZ OIDC (ES256/RS256) JWT, HttpOnly Session Cookie & Relay Token Middleware.
 * Strict JWKS + session verification in production, with automatic local-dev fallback
 * strictly limited to localhost / 127.0.0.1 / *.run.app preview hosts when no token/session is sent.
 */

import {
  DEFAULT_AUTH0_CLIENT_IDS,
  assertCanonicalUserOwnership,
  buildBearerAuthChallengeHeader,
  classifyApiRouteAuthPolicy,
  isLocalDevHostname,
  isSameOriginMutationRequest,
  normalizeOidcDomain,
  resolveEcosystemAuth0ClientIds,
  verifyApiRequestAuth,
  type ApiRouteAuthPolicy,
  type ServiceBindingFetcher,
  type VerifiedApiAuth,
  type VerifiedAuth0Identity,
} from './auth0JwtVerify.ts';

export interface WorkerAuthMiddlewareEnv {
  VZ_OIDC_ISSUER?: string;
  VZ_OIDC_CLIENT_ID?: string;
  VZ_ECOSYSTEM_CLIENT_IDS?: string;
  VZACCOUNTS?: ServiceBindingFetcher;
  AUTH0_DOMAIN?: string;
  AUTH0_MAIL_CLIENT_ID?: string;
  AUTH0_LINKS_CLIENT_ID?: string;
  AUTH0_ECOSYSTEM_CLIENT_IDS?: string;
  RELAY_AUTH_TOKEN?: string;
  ALLOW_LOCAL_DEV_AUTH?: string;
}

export interface RequireAuthCheckOptions {
  /** Allow the explicit VZ Ecosystem Client IDs + VZ_ECOSYSTEM_CLIENT_IDS CSV. */
  allowEcosystemClientIds?: boolean;
  /** Allow verifying opaque/access tokens via https://accounts.vz.gay/oauth/userinfo. */
  allowOpaqueUserinfoFallback?: boolean;
}

export type WorkerJsonResponder = (
  body: Record<string, unknown>,
  status?: number,
  extraHeaders?: Record<string, string>
) => Response;

export interface WorkerAuthContext {
  policy: ApiRouteAuthPolicy;
  auth: VerifiedApiAuth | null;
  requireAuthenticatedUser: (
    targetUser?: string,
    options?: RequireAuthCheckOptions
  ) => Promise<{ ok: true; auth: VerifiedApiAuth } | { ok: false; response: Response }>;
  requireOwnership: (targetUser: string) => Response | null;
}

export function resolveWorkerAllowedAuth0ClientIds(env: WorkerAuthMiddlewareEnv): string[] {
  const configured = [
    env.VZ_OIDC_CLIENT_ID,
    env.AUTH0_MAIL_CLIENT_ID,
    env.AUTH0_LINKS_CLIENT_ID,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  return configured.length > 0
    ? Array.from(new Set([...configured, ...DEFAULT_AUTH0_CLIENT_IDS]))
    : [...DEFAULT_AUTH0_CLIENT_IDS];
}

export function resolveWorkerEcosystemAuth0ClientIds(env: WorkerAuthMiddlewareEnv): string[] {
  const extraCsv = [env.VZ_ECOSYSTEM_CLIENT_IDS, env.AUTH0_ECOSYSTEM_CLIENT_IDS]
    .filter(Boolean)
    .join(',');
  return resolveEcosystemAuth0ClientIds(extraCsv, resolveWorkerAllowedAuth0ClientIds(env));
}

export async function runWorkerAuthMiddleware(
  request: Request,
  url: URL,
  env: WorkerAuthMiddlewareEnv,
  jsonResponder: WorkerJsonResponder,
  resolveSessionCookie?: (request: Request) => Promise<VerifiedAuth0Identity | null>
): Promise<{ ok: true; context: WorkerAuthContext } | { ok: false; response: Response }> {
  const hasOwnerParam = Boolean(url.searchParams.get('owner')?.trim());
  const policy = classifyApiRouteAuthPolicy(url.pathname, request.method, hasOwnerParam);

  const authHeader = request.headers.get('Authorization');
  const relayHeader = request.headers.get('X-VZ-Relay-Token');
  const hasCredentials = Boolean(
    (authHeader && authHeader.trim()) || (relayHeader && relayHeader.trim())
  );
  const oidcDomain = normalizeOidcDomain(env.VZ_OIDC_ISSUER || env.AUTH0_DOMAIN);

  let sessionResolved = false;
  let cachedSessionIdentity: VerifiedAuth0Identity | null = null;

  const loadSessionOnce = async (): Promise<VerifiedAuth0Identity | null> => {
    if (sessionResolved) return cachedSessionIdentity;
    sessionResolved = true;
    if (!resolveSessionCookie) return null;
    try {
      cachedSessionIdentity = await resolveSessionCookie(request);
    } catch {
      cachedSessionIdentity = null;
    }
    return cachedSessionIdentity;
  };

  const authenticate = async (checkOptions?: RequireAuthCheckOptions) => {
    const sessionIdentity = !hasCredentials ? await loadSessionOnce() : null;
    const result = await verifyApiRequestAuth({
      authorizationHeader: authHeader,
      relayTokenHeader: relayHeader,
      expectedRelayToken: env.RELAY_AUTH_TOKEN,
      auth0Domain: oidcDomain,
      allowedClientIds: checkOptions?.allowEcosystemClientIds
        ? resolveWorkerEcosystemAuth0ClientIds(env)
        : resolveWorkerAllowedAuth0ClientIds(env),
      allowOpaqueUserinfoFallback: Boolean(checkOptions?.allowOpaqueUserinfoFallback),
      allowLocalDevFallback:
        isLocalDevHostname(url.hostname) || env.ALLOW_LOCAL_DEV_AUTH === 'true',
      serviceFetcher: env.VZACCOUNTS || null,
      sessionIdentity,
    });

    if (
      result.ok &&
      result.mode === 'session_cookie' &&
      !isSameOriginMutationRequest(
        request.method,
        url.origin,
        request.headers.get('Origin'),
        request.headers.get('Referer')
      )
    ) {
      return {
        ok: false as const,
        status: 403 as const,
        error: 'Permintaan lintas asal ditolak demi keamanan sesi Akun VZ.',
      };
    }

    return result;
  };

  let cachedAuth: VerifiedApiAuth | null = null;

  if (policy === 'protected') {
    const authResult = await authenticate();
    if (!authResult.ok) {
      return {
        ok: false,
        response: jsonResponder(
          { ok: false, error: authResult.error },
          authResult.status,
          { 'WWW-Authenticate': buildBearerAuthChallengeHeader(hasCredentials) }
        ),
      };
    }
    cachedAuth = authResult;
  }

  const requireAuthenticatedUser = async (
    targetUser?: string,
    checkOptions?: RequireAuthCheckOptions
  ): Promise<{ ok: true; auth: VerifiedApiAuth } | { ok: false; response: Response }> => {
    let activeAuth = cachedAuth;
    if (!activeAuth) {
      const authResult = await authenticate(checkOptions);
      if (!authResult.ok) {
        return {
          ok: false,
          response: jsonResponder(
            { ok: false, error: authResult.error },
            authResult.status,
            { 'WWW-Authenticate': buildBearerAuthChallengeHeader(hasCredentials) }
          ),
        };
      }
      cachedAuth = authResult;
      activeAuth = authResult;
    }

    if (targetUser) {
      const check = assertCanonicalUserOwnership(activeAuth, targetUser);
      if (!check.ok) {
        return {
          ok: false,
          response: jsonResponder({ ok: false, error: check.error }, check.status),
        };
      }
    }

    return { ok: true, auth: activeAuth };
  };

  const requireOwnership = (targetUser: string): Response | null => {
    if (!cachedAuth) {
      return jsonResponder(
        { ok: false, error: 'Autentikasi Akun VZ diperlukan.' },
        401,
        { 'WWW-Authenticate': buildBearerAuthChallengeHeader(hasCredentials) }
      );
    }
    const check = assertCanonicalUserOwnership(cachedAuth, targetUser);
    if (!check.ok) {
      return jsonResponder({ ok: false, error: check.error }, check.status);
    }
    return null;
  };

  return {
    ok: true,
    context: {
      policy,
      auth: cachedAuth,
      requireAuthenticatedUser,
      requireOwnership,
    },
  };
}
