export type Auth0ServiceId = 'mail' | 'links';

export interface Auth0ResolvedConfig {
  service: Auth0ServiceId;
  appName: string;
  serviceDomain: string;
  issuer: string;
  domain: string;
  clientId: string;
  scope: string;
  redirectUri: string;
  logoutReturnTo: string;
  accountPortalUrl: string;
  isPreviewHost: boolean;
  isImyExternalHost: boolean;
  isStandaloneBioHost: boolean;
}

const DEFAULT_VZ_OIDC_ISSUER = 'https://accounts.vz.gay';
const DEFAULT_VZ_OIDC_CLIENT_ID = 'vzmail';
const DEFAULT_VZ_OIDC_SCOPE = 'openid profile email vz.mail';
export const LINKS_CANONICAL_ORIGIN = 'https://links.vz.gay';
export const MAIL_CANONICAL_ORIGIN = 'https://mail.vz.gay';
export const ACCOUNT_PORTAL_URL = 'https://myaccount.vz.gay';

export function isStandaloneBioSubdomainHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.imy.li') &&
    host !== 'www.imy.li' &&
    host !== 'mail.imy.li'
  );
}

export function isImyExternalHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'imy.li' || host.endsWith('.imy.li');
}

export function isPreviewOrIframeHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  const isLocalOrEphemeral =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app') ||
    host.endsWith('.webcontainer.io') ||
    host.endsWith('.stackblitz.io');

  let isFramed = false;
  try {
    isFramed = window.self !== window.top;
  } catch {
    isFramed = true;
  }

  return isLocalOrEphemeral || isFramed;
}

export function detectAuth0Service(): Auth0ServiceId {
  if (typeof window === 'undefined') return 'mail';
  const host = window.location.hostname.toLowerCase();
  const pathname = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const hostMode = params.get('host_mode');

  if (
    host === 'links.vz.gay' ||
    host.startsWith('links.') ||
    host === 'imy.li' ||
    host.endsWith('.imy.li') ||
    hostMode === 'links' ||
    hostMode === 'shortlinks' ||
    pathname.startsWith('/links') ||
    pathname.startsWith('/s/')
  ) {
    return 'links';
  }

  return 'mail';
}

export function resolveAuth0Config(): Auth0ResolvedConfig {
  const service = detectAuth0Service();
  const isPreviewHost = isPreviewOrIframeHost();
  const imyExternal = isImyExternalHost();
  const standaloneBio = isStandaloneBioSubdomainHost();

  const rawIssuer =
    (import.meta.env.VITE_VZ_OIDC_ISSUER as string | undefined) ||
    (import.meta.env.VITE_AUTH0_DOMAIN
      ? `https://${String(import.meta.env.VITE_AUTH0_DOMAIN).replace(/^https?:\/\//i, '')}`
      : DEFAULT_VZ_OIDC_ISSUER);
  const issuer = rawIssuer.replace(/\/+$/, '');
  const domain = issuer.replace(/^https?:\/\//i, '');

  const clientId =
    (import.meta.env.VITE_VZ_OIDC_CLIENT_ID as string | undefined)?.trim() ||
    DEFAULT_VZ_OIDC_CLIENT_ID;

  const accountPortalUrl =
    (import.meta.env.VITE_ACCOUNT_PORTAL_URL as string | undefined)?.trim() ||
    ACCOUNT_PORTAL_URL;

  const appName = service === 'links' ? 'VZ Links' : 'VZ Mail';
  const serviceDomain = service === 'links' ? 'links.vz.gay' : 'mail.vz.gay';

  let redirectUri = `${service === 'links' ? LINKS_CANONICAL_ORIGIN : MAIL_CANONICAL_ORIGIN}/auth/callback`;
  let logoutReturnTo = service === 'links' ? LINKS_CANONICAL_ORIGIN : MAIL_CANONICAL_ORIGIN;

  if (typeof window !== 'undefined') {
    if (imyExternal) {
      redirectUri = `${LINKS_CANONICAL_ORIGIN}/auth/callback`;
      logoutReturnTo = LINKS_CANONICAL_ORIGIN;
    } else {
      redirectUri = `${window.location.origin}/auth/callback`;
      logoutReturnTo = window.location.origin;
    }
  }

  return {
    service,
    appName,
    serviceDomain,
    issuer,
    domain,
    clientId,
    scope: DEFAULT_VZ_OIDC_SCOPE,
    redirectUri,
    logoutReturnTo,
    accountPortalUrl,
    isPreviewHost,
    isImyExternalHost: imyExternal,
    isStandaloneBioHost: standaloneBio,
  };
}

export const resolveVzOidcConfig = resolveAuth0Config;
