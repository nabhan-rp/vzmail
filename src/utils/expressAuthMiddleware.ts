/**
 * Express Akun VZ OIDC (ES256/RS256) JWT, HttpOnly Session Cookie & Relay Token Middleware.
 * Runs globally on `/api/*`:
 *  - Public routes pass through cleanly.
 *  - Protected routes strictly verify OIDC JWT, HttpOnly PKCE session cookie, or Relay Token
 *    before route handlers execute, with automatic local-dev fallback strictly limited to
 *    local/preview hosts when no credentials are provided.
 *  - Conditional routes (guest vs owned shortlinks) expose `requireAuthenticatedUser(req, res, targetUser?)`.
 */

import type express from 'express';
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
  type VerifiedApiAuth,
  type VerifiedAuth0Identity,
} from './auth0JwtVerify.ts';

export interface ExpressAuthMiddlewareConfig {
  oidcIssuer?: string;
  oidcClientId?: string;
  auth0Domain?: string;
  mailClientId?: string;
  linksClientId?: string;
  ecosystemClientIdsCsv?: string;
  relayAuthToken?: string;
  allowLocalDevAuthEnv?: boolean;
  resolveSessionCookie?: (
    req: express.Request
  ) => Promise<VerifiedAuth0Identity | null> | VerifiedAuth0Identity | null;
}

export interface ExpressRequireAuthOptions {
  allowEcosystemClientIds?: boolean;
  allowOpaqueUserinfoFallback?: boolean;
}

const RES_AUTH_LOCAL_KEY = 'vzVerifiedAuth';

function resolveAllowedClientIds(config: ExpressAuthMiddlewareConfig): string[] {
  const configured = [config.oidcClientId, config.mailClientId, config.linksClientId]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  return configured.length > 0
    ? Array.from(new Set([...configured, ...DEFAULT_AUTH0_CLIENT_IDS]))
    : [...DEFAULT_AUTH0_CLIENT_IDS];
}

export function createExpressAuthMiddleware(config: ExpressAuthMiddlewareConfig) {
  const allowedClientIds = resolveAllowedClientIds(config);
  const ecosystemClientIds = resolveEcosystemAuth0ClientIds(
    config.ecosystemClientIdsCsv,
    allowedClientIds
  );
  const oidcDomain = normalizeOidcDomain(config.oidcIssuer || config.auth0Domain);

  const hasRequestCredentials = (req: express.Request): boolean =>
    Boolean(req.header('authorization')?.trim() || req.header('x-vz-relay-token')?.trim());

  const authenticateRequest = async (
    req: express.Request,
    checkOptions?: ExpressRequireAuthOptions
  ) => {
    const reqHost = (req.hostname || 'localhost').toLowerCase();
    const hasBearerOrRelay = hasRequestCredentials(req);
    const sessionIdentity =
      !hasBearerOrRelay && config.resolveSessionCookie
        ? await config.resolveSessionCookie(req)
        : null;

    const result = await verifyApiRequestAuth({
      authorizationHeader: req.header('authorization'),
      relayTokenHeader: req.header('x-vz-relay-token'),
      expectedRelayToken: config.relayAuthToken,
      auth0Domain: oidcDomain,
      allowedClientIds: checkOptions?.allowEcosystemClientIds
        ? ecosystemClientIds
        : allowedClientIds,
      allowOpaqueUserinfoFallback: Boolean(checkOptions?.allowOpaqueUserinfoFallback),
      allowLocalDevFallback:
        isLocalDevHostname(reqHost) || Boolean(config.allowLocalDevAuthEnv),
      sessionIdentity,
    });

    if (result.ok && result.mode === 'session_cookie') {
      const forwardedProto = (req.header('x-forwarded-proto') || req.protocol || 'http')
        .split(',')[0]
        .trim();
      const hostHeader = (req.header('x-forwarded-host') || req.get('host') || reqHost)
        .split(',')[0]
        .trim();
      const expectedOrigin = `${forwardedProto}://${hostHeader}`;
      if (
        !isSameOriginMutationRequest(
          req.method,
          expectedOrigin,
          req.header('origin'),
          req.header('referer')
        )
      ) {
        return {
          ok: false as const,
          status: 403 as const,
          error: 'Permintaan lintas asal ditolak demi keamanan sesi Akun VZ.',
        };
      }
    }

    return result;
  };

  /**
   * Global `/api` middleware enforcing Akun VZ verification on all protected routes
   * before entering downstream Express route handlers.
   */
  const apiGuardMiddleware: express.RequestHandler = async (req, res, next) => {
    const fullPath = `${req.baseUrl || ''}${req.path || ''}`;
    const hasOwnerParam = typeof req.query.owner === 'string' && req.query.owner.trim().length > 0;
    const policy = classifyApiRouteAuthPolicy(fullPath, req.method, hasOwnerParam);

    if (policy !== 'protected') {
      next();
      return;
    }

    const auth = await authenticateRequest(req);
    if (!auth.ok) {
      res.setHeader(
        'WWW-Authenticate',
        buildBearerAuthChallengeHeader(hasRequestCredentials(req))
      );
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    res.locals[RES_AUTH_LOCAL_KEY] = auth;
    next();
  };

  /**
   * Verifies authentication (reusing `res.locals` when already validated by `apiGuardMiddleware`)
   * and enforces canonical username ownership when `targetUser` is supplied.
   */
  const requireAuthenticatedUser = async (
    req: express.Request,
    res: express.Response,
    targetUser?: string,
    checkOptions?: ExpressRequireAuthOptions
  ): Promise<VerifiedApiAuth | null> => {
    let activeAuth = res.locals[RES_AUTH_LOCAL_KEY] as VerifiedApiAuth | undefined;
    if (!activeAuth) {
      const auth = await authenticateRequest(req, checkOptions);
      if (!auth.ok) {
        res.setHeader(
          'WWW-Authenticate',
          buildBearerAuthChallengeHeader(hasRequestCredentials(req))
        );
        res.status(auth.status).json({ ok: false, error: auth.error });
        return null;
      }
      res.locals[RES_AUTH_LOCAL_KEY] = auth;
      activeAuth = auth;
    }

    if (targetUser) {
      const check = assertCanonicalUserOwnership(activeAuth, targetUser);
      if (!check.ok) {
        res.status(check.status).json({ ok: false, error: check.error });
        return null;
      }
    }

    return activeAuth;
  };

  return {
    apiGuardMiddleware,
    authenticateRequest,
    requireAuthenticatedUser,
    ecosystemClientIds,
  };
}
