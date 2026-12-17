import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SUPPORTED_DOMAINS,
  resolveCanonicalEmail,
  sanitizeHandle,
} from './src/utils/mailIdentity.ts';
import { createExpressAuthMiddleware } from './src/utils/expressAuthMiddleware.ts';
import {
  generateSecureId,
  isValidEmailAddress,
  sanitizeDisplayName,
  sanitizeExternalUrl,
  sanitizeSlug,
  stripHeaderInjection,
} from './src/utils/mailSecurity.ts';
import {
  buildOutboundEmailPayload,
  isAllowedVikingPartUrl,
  isAllowedVikingServerUrl,
  normalizeOutboundEmailFormat,
  sanitizeExternalLinksArray,
  type MailExternalLink,
} from './src/utils/mailExternalLinks.ts';
import {
  htmlToPlainText,
  sanitizeEmailHtml,
} from './src/utils/emailHtmlEngine.ts';
import {
  AVATAR_RAW_UPLOAD_MAX_BYTES,
  BIO_DELETE_COOLDOWN_MS,
  MAIL_ATTACHMENT_MAX_COUNT,
  MAIL_ATTACHMENT_MAX_TOTAL_BYTES,
  MAIL_ATTACHMENT_TTL_MS,
  RECYCLE_BIN_RETENTION_MS,
  buildShortlinkDisplayUrl,
  buildShortlinkFullUrl,
  buildShortlinkNotFoundHtml,
  canReclaimRetiredSlug,
  detectRawImageMime,
  detectValidatedAvatarMime,
  extractRootShortlinkSlug,
  generateShortlinkCode,
  isValidBioThemeId,
  isValidButtonStyle,
  resolveShortlinkPathMode,
  sanitizeBioAvatarUrl,
  sanitizeBioIndexingMode,
  sanitizeBioWorkspaceInput,
  sanitizePageSlug,
  sanitizeShortlinkSlugInput,
  type BioDeleteCooldownInfo,
  type BioLinkItem,
  type BioPageRecord,
  type BioWorkspaceData,
  type RecycleBinItemType,
  type RecycleBinRecord,
  type RetiredShortlinkReason,
  type RetiredShortlinkRecord,
  type ShortlinkPathMode,
  type ShortlinkRecord,
} from './src/utils/linksModel.ts';
import { checkReservedUsername } from './src/utils/reservedUsernames.ts';
import { verifyDomainAtEdge } from './src/utils/domainVerify.ts';
import {
  buildHostRobotsTxt,
  buildHostSitemapXml,
  buildLlmsFullTxt,
  buildLlmsTxt,
} from './src/utils/seoConfig.ts';
import {
  constantTimeSecretMatch,
  isLocalDevHostname,
  isSameOriginMutationRequest,
  isVerifiedAdminAuth,
  normalizeOidcDomain,
  sha256Hex,
  type VerifiedAuth0Identity,
} from './src/utils/auth0JwtVerify.ts';
import {
  VZ_DEFAULT_OIDC_CLIENT_ID,
  VZ_DEFAULT_OIDC_SCOPE,
  VZ_PKCE_TTL_SECONDS,
  VZ_SESSION_TTL_SECONDS,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  buildVzAuthorizeUrl,
  buildVzLogoutUrl,
  callVzAccountsActivateMail,
  computePkceChallengeS256,
  exchangeVzAuthorizationCode,
  extractInternalRpcIdentity,
  generateRandomBase64Url,
  readSessionTokenFromCookieHeader,
  sanitizeReturnToPath,
  type EcosystemUserSummaryPayload,
  type VzPkceTransaction,
  type VzStoredSession,
} from './src/utils/vzOidcSession.ts';
import {
  buildVzEcosystemCorsHeaders,
  resolveTurnstileSecretKey,
  verifyShortlinkAntiBotGuard,
} from './src/utils/turnstileVerify.ts';
import {
  MAX_BLOCKLIST_RULES_PER_USER,
  MAX_REPORT_DETAILS_CHARS,
  computeAbuseReportCounts,
  doesSenderMatchAnyBlockRule,
  hashReporterIp,
  isValidReportCategory,
  isValidReportService,
  isValidReportStatus,
  normalizeAbuseReportTarget,
  normalizeBlockPattern,
  type AbuseReportCategory,
  type AbuseReportRecord,
  type AbuseReportService,
  type AbuseReportStatus,
  type BlockMatchType,
  type MailBlockRule,
} from './src/utils/blockReportModel.ts';
import {
  SAFE_BROWSING_CACHE_TTL_SECONDS,
  classifyRedirectVisitor,
  evaluateShortlinkTargetSafety,
  validateCustomShortlinkSlug,
  validateRedirectShortlinkSlug,
  type SafeBrowsingCacheEntry,
} from './src/utils/shortlinkGuard.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface EphemeralPacketAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  ephemeralId: string;
  ephemeralOwner: string;
  expiresAt: string;
}

interface EphemeralMailPacket {
  id: string;
  rfcMessageId: string;
  canonicalUser: string;
  fromName: string;
  fromAddress: string;
  toAddress: string;
  plusTag: string | null;
  dotNormalized: boolean;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  receivedAt: string;
  expiresAt: string;
  attachments?: EphemeralPacketAttachment[];
  externalLinks?: MailExternalLink[];
}

interface StoredEphemeralAttachment {
  id: string;
  ownerUser: string;
  filename: string;
  mimeType: string;
  bytes: Buffer;
  uploadedAt: string;
  expiresAt: string;
}

const MAX_QUEUE_PACKETS = 500;
const MAX_EMAIL_BODY_CHARS = 512 * 1024;
const MAX_JSON_BODY_BYTES = 1024 * 1024;
const MAX_RAW_EMAIL_SCAN_BYTES = 1024 * 1024;
const DAILY_OUTBOUND_LIMIT = 25;

// Ephemeral in-memory local dev buffer (Zero permanent retention: purged immediately upon client ACK)
const ephemeralQueue: Map<string, EphemeralMailPacket> = new Map();
const seededLocalUsers: Set<string> = new Set();
const recentlyAckedLocal: Map<string, number> = new Map(); // key: `${user}:${packetId}` -> expiresAt ms
const lastLocalInboundMeta: Map<string, { receivedAt: string; fromDomain: string }> = new Map();
const localEphemeralAttachments: Map<string, StoredEphemeralAttachment> = new Map();
const outboundQuotaCounter: Map<string, { date: string; count: number }> = new Map();
const localShortlinks: Map<string, ShortlinkRecord> = new Map();
const localRetiredShortlinks: Map<string, RetiredShortlinkRecord> = new Map();
const localSafeBrowsingCache: Map<
  string,
  { verdict: SafeBrowsingCacheEntry; expiresAtMs: number }
> = new Map();
const localMailBlocklists: Map<string, MailBlockRule[]> = new Map();
const localAbuseReports: Map<string, AbuseReportRecord> = new Map();
const localReportRateLimit: Map<string, { hourBucket: string; count: number }> = new Map();
const localBioWorkspaces: Map<string, BioWorkspaceData> = new Map();
const localBioAvatars: Map<
  string,
  { bytes: Buffer; contentType: string; updatedAt: string }
> = new Map();
const localRecycleBin: Map<string, RecycleBinRecord> = new Map();
const localBioDeleteCooldowns: Map<string, { deletedAt: string; unlockAt: string }> = new Map();
const localShortlinkOriginBurst: Map<string, { minute: number; count: number }> = new Map();
const localOidcPkceStore: Map<string, { tx: VzPkceTransaction; expiresAtMs: number }> = new Map();
const localOidcSessionStore: Map<string, VzStoredSession> = new Map();

function recordLocalRetiredSlug(
  slug: string,
  ownerUser: string | null,
  reason: RetiredShortlinkReason
): void {
  const existing = localRetiredShortlinks.get(slug);
  const keepTakedown = existing?.reason === 'admin_takedown' && reason !== 'admin_takedown';
  localRetiredShortlinks.set(slug, {
    slug,
    ownerUser: keepTakedown || reason === 'admin_takedown' ? null : ownerUser,
    reason: keepTakedown ? 'admin_takedown' : reason,
    retiredAt: new Date().toISOString(),
  });
}

function generateFreshLocalShortlinkSlug(startLength: 6 | 7 = 6): string {
  const lengths = startLength === 6 ? [6, 6, 6, 6, 7, 7, 7, 8, 8] : [7, 7, 7, 8, 8, 8];
  for (const len of lengths) {
    const candidate = generateShortlinkCode(len);
    if (!validateCustomShortlinkSlug(candidate).ok) {
      continue;
    }
    if (!localShortlinks.has(candidate) && !localRetiredShortlinks.has(candidate)) {
      return candidate;
    }
  }
  return generateShortlinkCode(9);
}

function checkLocalShortlinkOriginBurstLimit(clientIp: string): boolean {
  const ip = (clientIp || 'unknown').trim().slice(0, 64);
  const currentMinute = Math.floor(Date.now() / 60000);
  if (localShortlinkOriginBurst.size > 500) {
    for (const [key, entry] of localShortlinkOriginBurst.entries()) {
      if (entry.minute < currentMinute) {
        localShortlinkOriginBurst.delete(key);
      }
    }
  }
  const existing = localShortlinkOriginBurst.get(ip);
  if (!existing || existing.minute !== currentMinute) {
    localShortlinkOriginBurst.set(ip, { minute: currentMinute, count: 1 });
    return true;
  }
  if (existing.count >= 60) {
    return false;
  }
  existing.count += 1;
  return true;
}

function sanitizeLocalFilename(raw: string): string {
  const cleaned = stripHeaderInjection(raw, 120)
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || 'attachment.bin';
}

function buildLocalAttachmentKey(ownerUser: string, attId: string): string {
  return `${sanitizeHandle(ownerUser)}:${attId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function pruneExpiredLocalAttachments(): void {
  const now = Date.now();
  for (const [key, item] of localEphemeralAttachments.entries()) {
    if (new Date(item.expiresAt).getTime() <= now) {
      localEphemeralAttachments.delete(key);
    }
  }
}

function pruneExpiredLocalRecycleBin(): void {
  const now = Date.now();
  for (const [id, rec] of localRecycleBin.entries()) {
    if (new Date(rec.expiresAt).getTime() <= now) {
      localRecycleBin.delete(id);
    }
  }
}

function getLocalBioCooldown(username: string): BioDeleteCooldownInfo {
  const rec = localBioDeleteCooldowns.get(username);
  if (!rec) {
    return { active: false, deletedAt: null, unlockAt: null, remainingMs: 0 };
  }
  const remainingMs = new Date(rec.unlockAt).getTime() - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    localBioDeleteCooldowns.delete(username);
    return { active: false, deletedAt: null, unlockAt: null, remainingMs: 0 };
  }
  return {
    active: true,
    deletedAt: rec.deletedAt,
    unlockAt: rec.unlockAt,
    remainingMs,
  };
}

let totalPurgedSinceBoot = 0;

function pruneExpiredAndBoundQueue(): void {
  const now = Date.now();
  for (const [id, pkt] of ephemeralQueue.entries()) {
    if (new Date(pkt.expiresAt).getTime() <= now) {
      ephemeralQueue.delete(id);
    }
  }
  while (ephemeralQueue.size >= MAX_QUEUE_PACKETS) {
    const oldestKey = ephemeralQueue.keys().next().value;
    if (!oldestKey) break;
    ephemeralQueue.delete(oldestKey);
  }
}

function pruneStaleQuotas(today: string): void {
  for (const [user, rec] of outboundQuotaCounter.entries()) {
    if (rec.date !== today) {
      outboundQuotaCounter.delete(user);
    }
  }
}

function pruneExpiredLocalAcks(): void {
  const now = Date.now();
  for (const [key, expiresAt] of recentlyAckedLocal.entries()) {
    if (expiresAt <= now) {
      recentlyAckedLocal.delete(key);
    }
  }
}

function seedInitialEphemeralPacketForUser(rawUser: string): {
  seeded: boolean;
  alreadySeeded: boolean;
} {
  pruneExpiredAndBoundQueue();
  const user = sanitizeHandle(rawUser);
  if (seededLocalUsers.has(user)) {
    return { seeded: false, alreadySeeded: true };
  }
  const existingForUser = Array.from(ephemeralQueue.values()).some(
    (p) => p.canonicalUser === user
  );
  seededLocalUsers.add(user);
  if (existingForUser) {
    return { seeded: false, alreadySeeded: false };
  }

  const packetId = `cf-q-${user}-init`;
  if (!ephemeralQueue.has(packetId)) {
    ephemeralQueue.set(packetId, {
      id: packetId,
      rfcMessageId: `<cf-edge-routing-${Date.now()}@imy.li>`,
      canonicalUser: user,
      fromName: 'Cloudflare Email Routing Edge',
      fromAddress: 'routing-daemon@mail.vz.gay',
      toAddress: `${user}+edge-verify@imy.li`,
      plusTag: 'edge-verify',
      dotNormalized: false,
      subject: `[Transit Queue Ready] Paket masuk untuk ${user}+edge-verify@imy.li siap ditarik ke lokal`,
      bodyText: `Paket ini tertahan sementara di Ephemeral Transit Buffer Cloudflare Worker sambil menunggu perangkat ${user}@imy.li online.\n\nBegitu Anda menekan tombol "Tarik & Hapus dari Server (Pop & Purge)", pesan ini disimpan ke IndexedDB browser Anda dan langsung dihapus permanen dari memori Worker (Zero Server Mailbox Retention).`,
      receivedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    });
    return { seeded: true, alreadySeeded: false };
  }
  return { seeded: false, alreadySeeded: false };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const SAFE_STORED_AVATAR_MIMES = new Set([
    'image/avif',
    'image/webp',
    'image/png',
    'image/jpeg',
    'image/gif',
  ]);

  const UNSAFE_INLINE_ATTACHMENT_MIMES = new Set([
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
    'text/javascript',
    'application/javascript',
    'application/x-javascript',
    'text/xml',
    'application/xml',
  ]);

  const getSafeAttachmentDownloadMime = (rawMime: string | undefined): string => {
    const clean = (rawMime || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    if (!clean || UNSAFE_INLINE_ATTACHMENT_MIMES.has(clean)) {
      return 'application/octet-stream';
    }
    return clean;
  };

  const oidcDomain = normalizeOidcDomain(
    process.env.VZ_OIDC_ISSUER ||
      process.env.VITE_VZ_OIDC_ISSUER ||
      process.env.AUTH0_DOMAIN ||
      'accounts.vz.gay'
  );
  const oidcClientId =
    (
      process.env.VZ_OIDC_CLIENT_ID ||
      process.env.VITE_VZ_OIDC_CLIENT_ID ||
      VZ_DEFAULT_OIDC_CLIENT_ID
    ).trim() || VZ_DEFAULT_OIDC_CLIENT_ID;

  const getExpressOrigin = (req: express.Request): { origin: string; isHttps: boolean; host: string } => {
    const proto = (req.header('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const hostHeader = (req.header('x-forwarded-host') || req.get('host') || 'localhost:3000')
      .split(',')[0]
      .trim();
    const hostOnly = hostHeader.split(':')[0].toLowerCase();
    return {
      origin: `${proto}://${hostHeader}`,
      isHttps: proto === 'https',
      host: hostOnly,
    };
  };

  const loadLocalSessionRecord = async (
    req: express.Request
  ): Promise<{ sessionKey: string; session: VzStoredSession } | null> => {
    const rawToken = readSessionTokenFromCookieHeader(req.header('cookie'));
    if (!rawToken) return null;
    const sessionKey = await sha256Hex(rawToken);
    const stored = localOidcSessionStore.get(sessionKey);
    if (!stored) return null;
    if (new Date(stored.expiresAt).getTime() <= Date.now()) {
      localOidcSessionStore.delete(sessionKey);
      return null;
    }
    return { sessionKey, session: stored };
  };

  const {
    apiGuardMiddleware,
    authenticateRequest,
    requireAuthenticatedUser,
    ecosystemClientIds,
  } = createExpressAuthMiddleware({
    oidcIssuer: oidcDomain,
    oidcClientId,
    auth0Domain: oidcDomain,
    mailClientId: process.env.AUTH0_MAIL_CLIENT_ID,
    linksClientId: process.env.AUTH0_LINKS_CLIENT_ID,
    ecosystemClientIdsCsv:
      process.env.VZ_ECOSYSTEM_CLIENT_IDS || process.env.AUTH0_ECOSYSTEM_CLIENT_IDS,
    relayAuthToken: process.env.RELAY_AUTH_TOKEN,
    allowLocalDevAuthEnv: process.env.ALLOW_LOCAL_DEV_AUTH === 'true',
    resolveSessionCookie: async (req): Promise<VerifiedAuth0Identity | null> => {
      const rec = await loadLocalSessionRecord(req);
      return rec ? rec.session.user : null;
    },
  });

  // Baseline security headers for local dev & Cloud Run preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=()'
    );
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-VZ-Zero-Retention', 'EPHEMERAL_POP_AND_PURGE');
    next();
  });

  // Scoped CORS for sibling VZ ecosystem web apps on /api/links/shortlinks (never wildcard *)
  app.use('/api/links/shortlinks', (req, res, next) => {
    const corsHeaders = buildVzEcosystemCorsHeaders(
      req.header('origin'),
      process.env.VZ_ECOSYSTEM_ALLOWED_ORIGINS
    );
    for (const [headerName, headerValue] of Object.entries(corsHeaders)) {
      res.setHeader(headerName, headerValue);
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Strictly read-only internal Service Binding RPC endpoints (Express parity for local testing)
  const verifyInternalRpcSecret = async (
    req: express.Request,
    res: express.Response
  ): Promise<boolean> => {
    const expected = (process.env.INTERNAL_RPC_SECRET || '').trim();
    const provided = (
      req.header('x-vz-internal-secret') ||
      req.header('x-vz-service-secret') ||
      ''
    ).trim();
    if (!expected || !provided) {
      res.status(401).json({ ok: false, error: 'Unauthorized internal RPC request.' });
      return false;
    }
    const ok = await constantTimeSecretMatch(provided, expected);
    if (!ok) {
      res.status(401).json({ ok: false, error: 'Unauthorized internal RPC request.' });
      return false;
    }
    return true;
  };

  app.get('/internal/v1/user-summary', async (req, res) => {
    if (!(await verifyInternalRpcSecret(req, res))) return;
    const identity = extractInternalRpcIdentity((name) => req.header(name));
    const rawServiceId = String(req.query.serviceId || '').trim().toLowerCase();
    const rawDomain = String(req.query.domain || '').trim().toLowerCase();
    const isMail =
      rawServiceId === 'mail' ||
      rawServiceId === 'vzmail' ||
      rawServiceId === 'vz-mail' ||
      rawDomain.startsWith('mail.');

    if (isMail) {
      const handle = identity.primaryHandle;
      const pendingCount = handle
        ? Array.from(ephemeralQueue.values()).filter((p) => p.canonicalUser === handle).length
        : 0;
      const blockCount = handle ? (localMailBlocklists.get(handle) || []).length : 0;
      const primaryAddress = identity.vzMail || (handle ? `${handle}@imy.li` : null);
      const hasActivity = Boolean(
        (handle && seededLocalUsers.has(handle)) || pendingCount > 0 || blockCount > 0
      );
      const payload: EcosystemUserSummaryPayload = {
        ok: true,
        serviceId: rawServiceId || 'mail',
        hasActivity,
        summaryId: primaryAddress
          ? hasActivity
            ? `Kotak masuk ${primaryAddress} aktif (${pendingCount} pesan menunggu sinkronisasi).`
            : `Alamat ${primaryAddress} siap diaktifkan di mail.vz.gay.`
          : 'VZ Mail siap digunakan.',
        summaryEn: primaryAddress
          ? hasActivity
            ? `Inbox ${primaryAddress} active (${pendingCount} packets awaiting sync).`
            : `Address ${primaryAddress} is ready to activate on mail.vz.gay.`
          : 'VZ Mail is ready.',
        highlights: [
          ...(primaryAddress
            ? [{ labelId: 'Alamat email', labelEn: 'Email address', value: primaryAddress }]
            : []),
          { labelId: 'Antrean transit', labelEn: 'Transit queue', value: String(pendingCount) },
          { labelId: 'Aturan blokir', labelEn: 'Blocklist rules', value: String(blockCount) },
        ],
        lastActivityAt: null,
      };
      res.json(payload);
      return;
    }

    const handleSet = new Set(identity.handles);
    const matchingLinks = Array.from(localShortlinks.values()).filter(
      (r) => r.ownerUser && handleSet.has(r.ownerUser)
    );
    const totalClicks = matchingLinks.reduce((acc, item) => acc + item.clicks, 0);
    const bioWs = identity.primaryHandle ? localBioWorkspaces.get(identity.primaryHandle) : null;
    const bioActive = Boolean(bioWs && bioWs.configured && !bioWs.isDeactivated);
    const bioPageCount = bioWs ? bioWs.pages.length : 0;
    const hasActivity = matchingLinks.length > 0 || bioActive || bioPageCount > 0;
    const payload: EcosystemUserSummaryPayload = {
      ok: true,
      serviceId: rawServiceId || 'links',
      hasActivity,
      summaryId: hasActivity
        ? `${matchingLinks.length} tautan singkat (${totalClicks} klik) & ${bioPageCount} halaman bio.`
        : 'Belum ada tautan singkat atau halaman bio aktif.',
      summaryEn: hasActivity
        ? `${matchingLinks.length} shortlinks (${totalClicks} clicks) & ${bioPageCount} bio pages.`
        : 'No active shortlinks or bio pages yet.',
      highlights: [
        { labelId: 'Tautan singkat', labelEn: 'Shortlinks', value: String(matchingLinks.length) },
        { labelId: 'Total klik', labelEn: 'Total clicks', value: String(totalClicks) },
      ],
      lastActivityAt: bioWs?.updatedAt || matchingLinks[0]?.createdAt || null,
    };
    res.json(payload);
  });

  app.get('/internal/v1/mail/aliases-summary', async (req, res) => {
    if (!(await verifyInternalRpcSecret(req, res))) return;
    const identity = extractInternalRpcIdentity((name) => req.header(name));
    const handle = identity.primaryHandle;
    const primaryAddress = identity.vzMail || (handle ? `${handle}@imy.li` : null);
    const blocklistRuleCount = handle ? (localMailBlocklists.get(handle) || []).length : 0;
    const pendingTransitCount = handle
      ? Array.from(ephemeralQueue.values()).filter((p) => p.canonicalUser === handle).length
      : 0;
    res.json({
      ok: true,
      canonicalUsername: handle,
      primaryAddress,
      primaryDomain: 'imy.li',
      pairedBioDomain: handle ? `${handle}.imy.li` : null,
      aliasRouting: {
        dotInsensitive: true,
        plusAddressing: true,
        examples: handle
          ? [
              `${handle}+tag@imy.li`,
              handle.length >= 3 ? `${handle.slice(0, 2)}.${handle.slice(2)}@imy.li` : null,
            ].filter(Boolean)
          : [],
      },
      blocklistRuleCount,
      pendingTransitCount,
      retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
    });
  });

  // Akun VZ OIDC Authorization Code + PKCE callback
  app.get('/auth/callback', async (req, res) => {
    const { origin, isHttps, host } = getExpressOrigin(req);
    const errParam = String(req.query.error || '').trim();
    if (errParam) {
      const desc = String(req.query.error_description || errParam).slice(0, 180);
      res.redirect(302, `${origin}/?auth_error=${encodeURIComponent(desc)}`);
      return;
    }

    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();
    if (!code || !state) {
      res.redirect(
        302,
        `${origin}/?auth_error=${encodeURIComponent('Parameter sesi Akun VZ tidak lengkap.')}`
      );
      return;
    }

    const pkceKey = await sha256Hex(state);
    const entry = localOidcPkceStore.get(pkceKey);
    localOidcPkceStore.delete(pkceKey);
    if (!entry || entry.expiresAtMs <= Date.now() || entry.tx.state !== state) {
      res.redirect(
        302,
        `${origin}/?auth_error=${encodeURIComponent('Sesi login Akun VZ telah kedaluwarsa. Silakan coba masuk kembali.')}`
      );
      return;
    }

    const exchanged = await exchangeVzAuthorizationCode({
      oidcDomain,
      clientId: oidcClientId,
      code,
      redirectUri: entry.tx.redirectUri,
      codeVerifier: entry.tx.codeVerifier,
      allowedClientIds: [oidcClientId],
    });
    if (!exchanged.ok) {
      res.redirect(302, `${origin}/?auth_error=${encodeURIComponent(exchanged.error)}`);
      return;
    }

    const rawSessionToken = generateRandomBase64Url(32);
    const sessionKey = await sha256Hex(rawSessionToken);
    const now = new Date();
    localOidcSessionStore.set(sessionKey, {
      user: exchanged.user,
      idToken: exchanged.idToken,
      accessToken: exchanged.accessToken,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + VZ_SESSION_TTL_SECONDS * 1000).toISOString(),
    });

    res.setHeader(
      'Set-Cookie',
      buildSessionCookieHeader(rawSessionToken, {
        isHttps,
        isPreviewHost: isLocalDevHostname(host),
        maxAgeSeconds: VZ_SESSION_TTL_SECONDS,
      })
    );
    res.redirect(302, `${origin}${sanitizeReturnToPath(entry.tx.returnTo)}`);
  });

  // Dedicated Express Akun VZ OIDC JWT, Session Cookie & Relay Token Verification Middleware
  app.use('/api', apiGuardMiddleware);

  // Public Akun VZ OIDC PKCE Session Endpoints
  app.get('/api/auth/login-url', async (req, res) => {
    const { origin } = getExpressOrigin(req);
    const redirectUri = `${origin}/auth/callback`;
    const returnTo = sanitizeReturnToPath(String(req.query.returnTo || '/'));
    const screenHint =
      String(req.query.screen_hint || '') === 'signup' ? ('signup' as const) : undefined;

    const state = generateRandomBase64Url(24);
    const codeVerifier = generateRandomBase64Url(48);
    const codeChallenge = await computePkceChallengeS256(codeVerifier);
    const pkceKey = await sha256Hex(state);

    localOidcPkceStore.set(pkceKey, {
      tx: {
        state,
        codeVerifier,
        redirectUri,
        returnTo,
        createdAt: new Date().toISOString(),
      },
      expiresAtMs: Date.now() + VZ_PKCE_TTL_SECONDS * 1000,
    });

    const authorizeUrl = buildVzAuthorizeUrl({
      oidcDomain,
      clientId: oidcClientId,
      redirectUri,
      state,
      codeChallenge,
      scope: VZ_DEFAULT_OIDC_SCOPE,
      screenHint,
    });

    res.json({ ok: true, authorizeUrl, redirectUri, clientId: oidcClientId });
  });

  app.get('/api/auth/me', async (req, res) => {
    const rec = await loadLocalSessionRecord(req);
    if (!rec) {
      res.json({ ok: true, authenticated: false, user: null, bearerToken: null });
      return;
    }
    const u = rec.session.user;
    res.json({
      ok: true,
      authenticated: true,
      user: {
        sub: u.sub,
        email: u.email,
        username: u.canonicalUsername,
        displayName: u.name || u.canonicalUsername,
        vzMail: u.vzMail || `${u.canonicalUsername}@imy.li`,
        vzMailActivated: Boolean(u.vzMailActivated),
        oneTimeUsernameEligible: Boolean(u.oneTimeUsernameEligible),
        legacyAuth0Sub: u.legacyAuth0Sub || null,
        birthdate: u.birthdate || null,
        gender: u.gender || null,
      },
      bearerToken: rec.session.idToken || rec.session.accessToken || null,
    });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const { origin, isHttps, host } = getExpressOrigin(req);
    if (
      !isSameOriginMutationRequest(
        req.method,
        origin,
        req.header('origin'),
        req.header('referer')
      )
    ) {
      res.status(403).json({ ok: false, error: 'Permintaan lintas asal ditolak.' });
      return;
    }
    const rec = await loadLocalSessionRecord(req);
    if (rec) {
      localOidcSessionStore.delete(rec.sessionKey);
    }
    res.setHeader(
      'Set-Cookie',
      buildClearSessionCookieHeader({
        isHttps,
        isPreviewHost: isLocalDevHostname(host),
      })
    );
    res.json({ ok: true, logoutUrl: buildVzLogoutUrl(oidcDomain, origin) });
  });

  // 0. GET /api/health
  app.get('/api/health', (_req, res) => {
    pruneExpiredAndBoundQueue();
    const hasCpanel = Boolean(process.env.CPANEL_RELAY_URL && process.env.CPANEL_RELAY_SECRET);
    const hasResend = Boolean(process.env.RESEND_API_KEY);
    const hasBrevo = Boolean(process.env.BREVO_API_KEY);
    const activeOutboundProvider = hasCpanel
      ? 'cpanel_relay'
      : hasResend
        ? 'resend'
        : hasBrevo
          ? 'brevo'
          : 'none';

    res.json({
      ok: true,
      service: 'vzmail-local-dev',
      primaryDomain: 'imy.li',
      oidcIssuer: `https://${oidcDomain}`,
      oidcClientId,
      retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
      outboundProviderMode: (process.env.OUTBOUND_PROVIDER || 'auto').toLowerCase(),
      activeOutboundProvider,
      brevoKeyFormat: !process.env.BREVO_API_KEY
        ? 'missing'
        : process.env.BREVO_API_KEY.trim().startsWith('xkeysib-')
          ? 'v3_ready'
          : 'mcp_token_warning',
      linksStorageEngine: 'local-dev-memory',
      mediaStorageEngine: 'local-dev-memory',
      bindings: {
        vzAccountsBinding: false,
        internalRpcSecretConfigured: Boolean((process.env.INTERNAL_RPC_SECRET || '').trim()),
        mailTransitKv: true,
        linksKv: true,
        linksDb: false,
        linksMediaR2: false,
        imagesBinding: false,
        sendEmail: false,
        cpanelRelay: hasCpanel,
        resendApi: hasResend,
        brevoApi: hasBrevo,
        assets: true,
        relayAuthProtected: Boolean(process.env.RELAY_AUTH_TOKEN),
        turnstileProtected: Boolean(
          resolveTurnstileSecretKey(
            process.env.TURNSTILE_SECRET_KEY,
            process.env.TURNSTILE_SECRET
          )
        ),
        turnstileHostnamesConfigured: Boolean(
          (process.env.TURNSTILE_HOSTNAMES || '').trim()
        ),
        safeBrowsingProtected: Boolean((process.env.SAFE_BROWSING_API_KEY || '').trim()),
        analyticsEngineBound: false,
        vzEcosystemApiKeyConfigured: Boolean(
          (process.env.VZ_ECOSYSTEM_API_KEY || '').trim() ||
            (process.env.VZ_ECOSYSTEM_API_KEYS || '').trim()
        ),
        vzEcosystemSsoCrossAppEnabled: true,
        vzEcosystemAuth0ClientCount: ecosystemClientIds.length,
      },
      workersPaidOptimizations: {
        cpuLimitMs: 30_000,
        edgeCacheEnabled: false,
        shortlinkEdgeCacheTtlSeconds: 300,
        shortlinkNegativeCacheTtlSeconds: 60,
        shortlinkKvReadCacheTtlSeconds: 3600,
        bioEdgeCacheTtlSeconds: 60,
        cronMaintenanceEnabled: false,
        maxEmailBodyChars: MAX_EMAIL_BODY_CHARS,
        maxJsonBodyBytes: MAX_JSON_BODY_BYTES,
        maxRawEmailScanBytes: MAX_RAW_EMAIL_SCAN_BYTES,
        dailyOutboundLimit: DAILY_OUTBOUND_LIMIT,
      },
      pendingInMemoryPackets: ephemeralQueue.size,
      timestamp: new Date().toISOString(),
    });
  });

  // 1. GET /api/mail/queue?username=fadhil[&metaOnly=1]
  app.get('/api/mail/queue', async (req, res) => {
    pruneExpiredAndBoundQueue();
    pruneExpiredLocalAcks();
    const rawUser = String(req.query.username || 'fadhil');
    const user = sanitizeHandle(rawUser);
    if (!(await requireAuthenticatedUser(req, res, user))) return;
    const metaOnly =
      req.query.metaOnly === '1' || req.query.metaOnly === 'true';

    const pending = Array.from(ephemeralQueue.values())
      .filter(
        (pkt) =>
          pkt.canonicalUser === user &&
          !recentlyAckedLocal.has(`${user}:${pkt.id}`)
      )
      .sort(
        (a, b) =>
          new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
      );

    const today = new Date().toISOString().slice(0, 10);
    pruneStaleQuotas(today);
    const quotaRec = outboundQuotaCounter.get(user);
    const usedToday = quotaRec && quotaRec.date === today ? quotaRec.count : 0;

    if (metaOnly) {
      res.json({
        ok: true,
        kvBound: true,
        metaOnly: true,
        mode: 'local-dev-ephemeral',
        canonicalUser: user,
        primaryEmail: `${user}@imy.li`,
        pairedBioDomain: `${user}.imy.li`,
        pendingCount: pending.length,
        packetIds: pending.map((p) => p.id),
        outboundQuota: {
          usedToday,
          dailyLimit: DAILY_OUTBOUND_LIMIT,
        },
      });
      return;
    }

    res.json({
      ok: true,
      kvBound: true,
      mode: 'local-dev-ephemeral',
      canonicalUser: user,
      primaryEmail: `${user}@imy.li`,
      pairedBioDomain: `${user}.imy.li`,
      pendingCount: pending.length,
      packetIds: pending.map((p) => p.id),
      packets: pending,
      zeroRetentionStatus: {
        retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
        serverPermanentMailboxBytes: 0,
        totalPurgedReceipts: totalPurgedSinceBoot,
      },
      outboundQuota: {
        usedToday,
        dailyLimit: DAILY_OUTBOUND_LIMIT,
      },
    });
  });

  // 1.5 GET /api/mail/diagnostics?username=fadhil — Lightweight inbound queue, binding & quota diagnostics
  app.get('/api/mail/diagnostics', async (req, res) => {
    pruneExpiredAndBoundQueue();
    pruneExpiredLocalAcks();
    const user = sanitizeHandle(String(req.query.username || 'fadhil'));
    if (!(await requireAuthenticatedUser(req, res, user))) return;

    const pendingQueueCount = Array.from(ephemeralQueue.values()).filter(
      (pkt) =>
        pkt.canonicalUser === user &&
        !recentlyAckedLocal.has(`${user}:${pkt.id}`)
    ).length;

    const today = new Date().toISOString().slice(0, 10);
    pruneStaleQuotas(today);
    const quotaRec = outboundQuotaCounter.get(user);
    const usedToday = quotaRec && quotaRec.date === today ? quotaRec.count : 0;

    const hasCpanel = Boolean(process.env.CPANEL_RELAY_URL && process.env.CPANEL_RELAY_SECRET);
    const hasResend = Boolean(process.env.RESEND_API_KEY);
    const hasBrevo = Boolean(process.env.BREVO_API_KEY);
    const activeOutboundProvider = hasCpanel
      ? 'cpanel_relay'
      : hasResend
        ? 'resend'
        : hasBrevo
          ? 'brevo'
          : 'none';
    const lastIn = lastLocalInboundMeta.get(user);

    res.json({
      ok: true,
      canonicalUser: user,
      primaryEmail: `${user}@imy.li`,
      primaryDomain: 'imy.li',
      kvBound: true,
      r2Bound: true,
      failClosedInboundReject: true,
      activeOutboundProvider,
      outboundProviderMode: (process.env.OUTBOUND_PROVIDER || 'auto').toLowerCase(),
      brevoKeyFormat: !process.env.BREVO_API_KEY
        ? 'missing'
        : process.env.BREVO_API_KEY.trim().startsWith('xkeysib-')
          ? 'v3_ready'
          : 'mcp_token_warning',
      pendingQueueCount,
      seededOnce: seededLocalUsers.has(user),
      lastInboundAt: lastIn?.receivedAt || null,
      lastInboundFromDomain: lastIn?.fromDomain || null,
      outboundQuota: {
        usedToday,
        dailyLimit: DAILY_OUTBOUND_LIMIT,
      },
      authSource: 'local_dev_fallback',
      timestamp: new Date().toISOString(),
    });
  });

  // 2. POST /api/mail/ack — Immediately purges pulled packet IDs owned by the requesting user + 90s tombstone
  app.post('/api/mail/ack', async (req, res) => {
    const user = sanitizeHandle(String(req.body?.username || 'fadhil'));
    if (!(await requireAuthenticatedUser(req, res, user))) return;
    const packetIds: string[] = Array.isArray(req.body?.packetIds)
      ? req.body.packetIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    const purgedIds: string[] = [];
    const tombstoneExpiry = Date.now() + 90_000;

    for (const id of packetIds.slice(0, 100)) {
      const existing = ephemeralQueue.get(id);
      if (existing && existing.canonicalUser === user) {
        ephemeralQueue.delete(id);
        purgedIds.push(id);
        totalPurgedSinceBoot += 1;
      }
      recentlyAckedLocal.set(`${user}:${id}`, tombstoneExpiry);
      if (id === `cf-q-${user}-init`) {
        seededLocalUsers.add(user);
      }
    }

    const receiptCode = `PURGED-CF-${Date.now().toString(36).toUpperCase()}-${purgedIds.length}`;
    res.json({
      ok: true,
      kvBound: true,
      purgedCount: purgedIds.length,
      purgedIds,
      remainingInServerQueue: ephemeralQueue.size,
      receiptCode,
      purgedAt: new Date().toISOString(),
    });
  });

  // 3. POST /api/mail/simulate-inbound — Simulate an incoming email via Cloudflare Email Routing
  app.post('/api/mail/simulate-inbound', async (req, res) => {
    pruneExpiredAndBoundQueue();

    const toAddress = stripHeaderInjection(
      String(req.body?.toAddress || 'fadhil@imy.li'),
      254
    ).toLowerCase();
    const fromAddress = stripHeaderInjection(
      String(req.body?.fromAddress || 'dimas@proton.me'),
      254
    ).toLowerCase();

    if (!isValidEmailAddress(toAddress) || !isValidEmailAddress(fromAddress)) {
      res.status(400).json({
        ok: false,
        error: 'Format alamat email pengirim atau tujuan tidak valid.',
      });
      return;
    }

    const fromName = sanitizeDisplayName(
      String(req.body?.fromName || 'Dimas Aditya'),
      fromAddress.split('@')[0]
    );
    const subject =
      stripHeaderInjection(
        String(
          req.body?.subject ||
            'Pengujian Cloudflare Email Routing + Alias Normalizer'
        ),
        250
      ) || '(Tanpa Subjek)';
    const bodyText = String(
      req.body?.bodyText ||
        `Halo!\n\nPesan ini dikirim ke ${toAddress} untuk menguji normalisasi alias (+ / .) dan antrean transit tanpa penyimpanan server permanen.`
    )
      .trim()
      .slice(0, MAX_EMAIL_BODY_CHARS);

    const resolved = resolveCanonicalEmail(toAddress, DEFAULT_SUPPORTED_DOMAINS);
    if (!(await requireAuthenticatedUser(req, res, resolved.canonicalUsername))) return;

    const ownerRules = localMailBlocklists.get(resolved.canonicalUsername) || [];
    const matchedBlock = doesSenderMatchAnyBlockRule(fromAddress, ownerRules);
    if (matchedBlock) {
      res.status(403).json({
        ok: false,
        blocked: true,
        matchedRule: matchedBlock,
        error: `Pengirim ${fromAddress} diblokir oleh aturan ${matchedBlock.matchType === 'domain' ? `domain @${matchedBlock.pattern}` : matchedBlock.pattern} (SMTP 550).`,
      });
      return;
    }

    const packetId = generateSecureId('cf-pkt');
    const packet: EphemeralMailPacket = {
      id: packetId,
      rfcMessageId: `<${packetId}@${resolved.domain}>`,
      canonicalUser: resolved.canonicalUsername,
      fromName,
      fromAddress,
      toAddress,
      plusTag: resolved.plusTag,
      dotNormalized: resolved.dotCount > 0,
      subject,
      bodyText,
      receivedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    };

    ephemeralQueue.set(packetId, packet);
    lastLocalInboundMeta.set(resolved.canonicalUsername, {
      receivedAt: packet.receivedAt,
      fromDomain: fromAddress.split('@')[1] || '',
    });

    res.json({
      ok: true,
      kvBound: true,
      queuedPacket: packet,
      resolvedIdentity: resolved,
    });
  });

  // 3.5 Ephemeral Email Attachment Upload & WhatsApp-Style One-Time Download (max 10 MB, 7-day TTL)
  const attachmentRawParser = express.raw({
    type: () => true,
    limit: '10mb',
  });

  app.post('/api/mail/attachments/upload', attachmentRawParser, async (req, res) => {
    pruneExpiredLocalAttachments();
    const ownerUser = sanitizeHandle(String(req.query.ownerUser || 'fadhil'));
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    const filename = sanitizeLocalFilename(String(req.query.filename || 'attachment.bin'));
    const mimeType = stripHeaderInjection(
      String(req.headers['content-type'] || 'application/octet-stream'),
      120
    )
      .split(';')[0]
      .trim()
      .toLowerCase();
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    if (buf.byteLength === 0) {
      res.status(400).json({ ok: false, error: 'File lampiran kosong.' });
      return;
    }
    if (buf.byteLength > MAIL_ATTACHMENT_MAX_TOTAL_BYTES) {
      res.status(413).json({
        ok: false,
        error: 'Ukuran lampiran melebihi batas maksimal 10 MB per email.',
      });
      return;
    }

    const attId = generateSecureId('att');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + MAIL_ATTACHMENT_TTL_MS).toISOString();
    localEphemeralAttachments.set(buildLocalAttachmentKey(ownerUser, attId), {
      id: attId,
      ownerUser,
      filename,
      mimeType: mimeType || 'application/octet-stream',
      bytes: buf,
      uploadedAt: now.toISOString(),
      expiresAt,
    });

    res.json({
      ok: true,
      id: attId,
      ephemeralId: attId,
      ephemeralOwner: ownerUser,
      filename,
      mimeType: mimeType || 'application/octet-stream',
      sizeBytes: buf.byteLength,
      expiresAt,
      storageEngine: 'local-dev-ephemeral',
    });
  });

  app.get('/api/mail/attachments/:ownerUser/:attId', async (req, res) => {
    pruneExpiredLocalAttachments();
    const ownerUser = sanitizeHandle(String(req.params.ownerUser || ''));
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    const attId = String(req.params.attId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const key = buildLocalAttachmentKey(ownerUser, attId);
    const stored = localEphemeralAttachments.get(key);
    if (!stored) {
      res.status(410).json({
        ok: false,
        code: 'EXPIRED_OR_PURGED',
        error:
          'Media ini sudah tidak ada di server (otomatis terhapus setelah diunduh atau melewati batas 7 hari). Minta pengirim untuk mengirim ulang.',
      });
      return;
    }
    // WhatsApp-style one-time download: purge immediately on serve
    localEphemeralAttachments.delete(key);
    res.setHeader('Content-Type', getSafeAttachmentDownloadMime(stored.mimeType));
    res.setHeader('Content-Disposition', `attachment; filename="${stored.filename}"`);
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-VZ-R2-Purged', 'true');
    res.status(200).send(stored.bytes);
  });

  // 3.6 VZ Files (https://files.vz.gay / VikingFile) Same-Origin Proxy for Large Files (>10 MB)
  const VIKING_API_BASE = 'https://vikingfile.com/api';
  const vzFilesPartRawParser = express.raw({
    type: () => true,
    limit: '25mb',
  });
  const vzFilesLegacyRawParser = express.raw({
    type: () => true,
    limit: '20mb',
  });

  async function fetchLocalVikingServer(): Promise<string> {
    const srvRes = await fetch(`${VIKING_API_BASE}/get-server`, {
      headers: { Accept: 'application/json' },
    });
    if (!srvRes.ok) {
      throw new Error(`VikingFile get-server HTTP ${srvRes.status}`);
    }
    const srvData = (await srvRes.json()) as { server?: string };
    if (!srvData.server || !isAllowedVikingServerUrl(srvData.server)) {
      throw new Error('Server unggahan VikingFile tidak valid.');
    }
    return srvData.server.replace(/\/+$/, '');
  }

  app.get('/api/vzfiles/get-server', async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    try {
      const server = await fetchLocalVikingServer();
      res.json({ ok: true, server });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menghubungi VikingFile.',
      });
    }
  });

  app.post('/api/vzfiles/get-upload-url', async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    try {
      const size = Number(req.body?.size);
      if (!Number.isFinite(size) || size <= 0) {
        res.status(400).json({ ok: false, error: 'Ukuran file (bytes) tidak valid.' });
        return;
      }
      const params = new URLSearchParams();
      params.set('size', String(Math.floor(size)));
      const upstream = await fetch(`${VIKING_API_BASE}/get-upload-url`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
        },
        body: params.toString(),
      });
      const text = await upstream.text();
      try {
        res.status(upstream.status).json(JSON.parse(text));
      } catch {
        res.status(upstream.status || 502).json({ ok: false, error: text || 'Respons tidak valid.' });
      }
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal meminta URL unggahan VZ Files.',
      });
    }
  });

  app.put('/api/vzfiles/upload-part', vzFilesPartRawParser, async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    try {
      const targetUrl = String(req.headers['x-target-url'] || '').trim();
      if (!targetUrl || !isAllowedVikingPartUrl(targetUrl)) {
        res.status(400).json({ ok: false, error: 'Target URL part VZ Files tidak diizinkan.' });
        return;
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.byteLength === 0) {
        res.status(400).json({ ok: false, error: 'Part unggahan kosong.' });
        return;
      }
      const upstream = await fetch(targetUrl, {
        method: 'PUT',
        headers: { 'Content-Length': String(buf.byteLength) },
        body: new Uint8Array(buf),
      });
      const rawEtag = upstream.headers.get('etag') || upstream.headers.get('ETag') || '';
      const etag = rawEtag.replace(/^"|"$/g, '');
      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => '');
        res.status(upstream.status).json({
          ok: false,
          error: errText || `Upload part gagal (HTTP ${upstream.status}).`,
        });
        return;
      }
      res.json({ ok: true, etag });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal meneruskan part unggahan.',
      });
    }
  });

  app.post('/api/vzfiles/complete-upload', async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    try {
      const { key, uploadId, name, user = '', parts } = req.body || {};
      if (!key || !uploadId || !name || !Array.isArray(parts) || parts.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Parameter key, uploadId, name, dan parts wajib diisi.',
        });
        return;
      }
      const params = new URLSearchParams();
      params.set('key', String(key));
      params.set('uploadId', String(uploadId));
      params.set('name', String(name));
      params.set('user', String(user));
      parts.slice(0, 1000).forEach((part: { PartNumber: number; ETag: string }, index: number) => {
        params.set(`parts[${index}][PartNumber]`, String(part.PartNumber));
        params.set(`parts[${index}][ETag]`, String(part.ETag).replace(/^"|"$/g, ''));
      });
      const upstream = await fetch(`${VIKING_API_BASE}/complete-upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
        },
        body: params.toString(),
      });
      const text = await upstream.text();
      try {
        res.status(upstream.status).json(JSON.parse(text));
      } catch {
        res.status(upstream.status || 502).json({ ok: false, error: text || 'Complete upload gagal.' });
      }
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menyelesaikan unggahan VZ Files.',
      });
    }
  });

  app.post('/api/vzfiles/legacy-upload', vzFilesLegacyRawParser, async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    try {
      const filenameHeader = String(req.headers['x-file-name'] || 'upload.bin');
      let filename = 'upload.bin';
      try {
        filename = decodeURIComponent(filenameHeader).slice(0, 180) || 'upload.bin';
      } catch {
        filename = 'upload.bin';
      }
      const contentType = String(req.headers['content-type'] || 'application/octet-stream');
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.byteLength === 0) {
        res.status(400).json({ ok: false, error: 'File kosong.' });
        return;
      }
      const serverUrl = await fetchLocalVikingServer();
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(buf)], { type: contentType }), filename);
      form.append('user', '');
      const upstream = await fetch(serverUrl, { method: 'POST', body: form });
      const text = await upstream.text();
      try {
        res.status(upstream.status).json(JSON.parse(text));
      } catch {
        res.status(upstream.status || 502).json({ ok: false, error: text || 'Upload VZ Files gagal.' });
      }
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengunggah ke VZ Files.',
      });
    }
  });

  // 4. POST /api/mail/send — Dispatch outbound email via Cloudflare Email Sending relay (dev simulation)
  app.post('/api/mail/send', async (req, res) => {
    pruneExpiredAndBoundQueue();
    pruneExpiredLocalAttachments();

    const senderUser = sanitizeHandle(String(req.body?.senderUser || 'fadhil'));
    if (!(await requireAuthenticatedUser(req, res, senderUser))) return;
    const senderReserved = checkReservedUsername(senderUser);
    if (senderReserved.isReserved) {
      res.status(403).json({
        ok: false,
        error: `Username "${senderReserved.canonical}" dicadangkan untuk sistem resmi @imy.li.`,
      });
      return;
    }
    const rawFrom = stripHeaderInjection(
      String(req.body?.fromAddress || `${senderUser}@imy.li`),
      254
    ).toLowerCase();
    const toAddress = stripHeaderInjection(
      String(req.body?.toAddress || ''),
      254
    ).toLowerCase();
    const subject =
      stripHeaderInjection(String(req.body?.subject || '(Tanpa Subjek)'), 250) ||
      '(Tanpa Subjek)';
    const rawBodyHtml =
      typeof req.body?.bodyHtml === 'string'
        ? req.body.bodyHtml.slice(0, MAX_EMAIL_BODY_CHARS)
        : '';
    const sanitizedBodyHtml = rawBodyHtml ? sanitizeEmailHtml(rawBodyHtml).html : '';
    const bodyText = (
      String(req.body?.bodyText || '').trim() ||
      (sanitizedBodyHtml ? htmlToPlainText(sanitizedBodyHtml) : '')
    ).slice(0, MAX_EMAIL_BODY_CHARS);

    if (!isValidEmailAddress(toAddress)) {
      res.status(400).json({
        ok: false,
        error: 'Alamat tujuan email tidak valid.',
      });
      return;
    }

    if (!bodyText && !sanitizedBodyHtml) {
      res.status(400).json({
        ok: false,
        error: 'Isi pesan email tidak boleh kosong.',
      });
      return;
    }

    const resolvedFrom = resolveCanonicalEmail(rawFrom, DEFAULT_SUPPORTED_DOMAINS);
    const safeFromAddress =
      resolvedFrom.isValid &&
      resolvedFrom.isSupportedDomain &&
      resolvedFrom.canonicalUsername === senderUser
        ? rawFrom
        : `${senderUser}@imy.li`;

    const today = new Date().toISOString().slice(0, 10);
    pruneStaleQuotas(today);
    const existingQuota = outboundQuotaCounter.get(senderUser);
    const currentCount =
      existingQuota && existingQuota.date === today ? existingQuota.count : 0;

    if (currentCount >= DAILY_OUTBOUND_LIMIT) {
      res.status(429).json({
        ok: false,
        error: `Kuota kirim harian (${DAILY_OUTBOUND_LIMIT}/hari) tercapai untuk menjaga reputasi domain @imy.li.`,
      });
      return;
    }

    // Resolve & validate attached temporary files (max 5 files, 10 MB total)
    const rawAttRefs = Array.isArray(req.body?.attachments)
      ? (req.body.attachments as Array<{ id?: string; ephemeralId?: string; filename?: string }>).slice(
          0,
          MAIL_ATTACHMENT_MAX_COUNT
        )
      : [];
    const loadedLocalAttachments: Array<{ key: string; item: StoredEphemeralAttachment }> = [];
    let totalBytes = 0;
    for (const ref of rawAttRefs) {
      const attId = String(ref.ephemeralId || ref.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!attId) continue;
      const key = buildLocalAttachmentKey(senderUser, attId);
      const item = localEphemeralAttachments.get(key);
      if (!item) {
        res.status(410).json({
          ok: false,
          error: `Lampiran "${ref.filename || attId}" sudah kedaluwarsa. Unggah ulang file sebelum mengirim.`,
        });
        return;
      }
      totalBytes += item.bytes.byteLength;
      if (totalBytes > MAIL_ATTACHMENT_MAX_TOTAL_BYTES) {
        res.status(413).json({
          ok: false,
          error: 'Total ukuran seluruh lampiran melebihi batas maksimal 10 MB per email.',
        });
        return;
      }
      loadedLocalAttachments.push({ key, item });
    }

    outboundQuotaCounter.set(senderUser, {
      date: today,
      count: currentCount + 1,
    });

    const safeExternalLinks = sanitizeExternalLinksArray(req.body?.externalLinks);
    const outboundFormat = normalizeOutboundEmailFormat(req.body?.format);
    const renderedOutbound = buildOutboundEmailPayload(
      bodyText,
      safeExternalLinks,
      outboundFormat,
      sanitizedBodyHtml || undefined
    );

    const rfcMessageId = `<${generateSecureId('out')}@imy.li>`;
    const resolvedRecipient = resolveCanonicalEmail(toAddress, DEFAULT_SUPPORTED_DOMAINS);
    let routedLoopbackPacket: EphemeralMailPacket | null = null;

    if (resolvedRecipient.isValid && resolvedRecipient.isSupportedDomain) {
      const pktId = generateSecureId('cf-loop');
      const now = new Date();
      const recipientAttachments: EphemeralPacketAttachment[] = [];
      const expiresAt = new Date(now.getTime() + MAIL_ATTACHMENT_TTL_MS).toISOString();

      for (const { item } of loadedLocalAttachments) {
        const recAttId = generateSecureId('att');
        const recKey = buildLocalAttachmentKey(resolvedRecipient.canonicalUsername, recAttId);
        localEphemeralAttachments.set(recKey, {
          ...item,
          id: recAttId,
          ownerUser: resolvedRecipient.canonicalUsername,
          uploadedAt: now.toISOString(),
          expiresAt,
        });
        recipientAttachments.push({
          id: recAttId,
          filename: item.filename,
          mimeType: item.mimeType,
          sizeBytes: item.bytes.byteLength,
          ephemeralId: recAttId,
          ephemeralOwner: resolvedRecipient.canonicalUsername,
          expiresAt,
        });
      }

      routedLoopbackPacket = {
        id: pktId,
        rfcMessageId,
        canonicalUser: resolvedRecipient.canonicalUsername,
        fromName: senderUser,
        fromAddress: safeFromAddress,
        toAddress,
        plusTag: resolvedRecipient.plusTag,
        dotNormalized: resolvedRecipient.dotCount > 0,
        subject,
        bodyText: renderedOutbound.textContent || bodyText,
        ...(renderedOutbound.htmlContent ? { bodyHtml: renderedOutbound.htmlContent } : {}),
        receivedAt: now.toISOString(),
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        attachments: recipientAttachments,
        externalLinks: safeExternalLinks,
      };
      ephemeralQueue.set(pktId, routedLoopbackPacket);
      lastLocalInboundMeta.set(resolvedRecipient.canonicalUsername, {
        receivedAt: now.toISOString(),
        fromDomain: safeFromAddress.split('@')[1] || 'imy.li',
      });
    }

    // Purge sender's temporary uploads immediately after dispatch
    for (const { key } of loadedLocalAttachments) {
      localEphemeralAttachments.delete(key);
    }

    res.json({
      ok: true,
      kvBound: true,
      liveEmailDispatched: false,
      providerUsed: 'none',
      dispatchedVia: 'Local Dev Relay (simulasi pengiriman email & lampiran sementara)',
      formatUsed: renderedOutbound.format,
      rfcMessageId,
      sentAt: new Date().toISOString(),
      serverStoredCopy: false,
      r2AttachmentsPurged: loadedLocalAttachments.length,
      externalLinksCount: safeExternalLinks.length,
      htmlLength: renderedOutbound.htmlContent?.length ?? 0,
      renderedHtml: renderedOutbound.htmlContent || null,
      quota: {
        usedToday: currentCount + 1,
        dailyLimit: DAILY_OUTBOUND_LIMIT,
      },
      routedToImyQueue: Boolean(routedLoopbackPacket),
      resolvedRecipient,
    });
  });

  // 5. POST /api/mail/seed-transit — One-time onboarding packet (never re-seeds after purge!)
  app.post('/api/mail/seed-transit', async (req, res) => {
    const user = sanitizeHandle(String(req.body?.username || 'fadhil'));
    if (!(await requireAuthenticatedUser(req, res, user))) return;
    const { seeded, alreadySeeded } = seedInitialEphemeralPacketForUser(user);
    res.json({ ok: true, kvBound: true, username: user, seeded, alreadySeeded });
  });

  // 5.1 POST /api/mail/activate-opt-in — Explicit user consent gate to activate reserved @imy.li mailbox
  app.post('/api/mail/activate-opt-in', async (req, res) => {
    if (req.body?.acceptTerms !== true) {
      res.status(400).json({
        ok: false,
        error:
          'Anda harus menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum mengaktifkan VZ Mail.',
      });
      return;
    }

    const verifiedAuth = await requireAuthenticatedUser(req, res);
    if (!verifiedAuth) return;

    const activeUser = verifiedAuth.user;
    const targetUsername = sanitizeHandle(
      activeUser?.canonicalUsername || String(req.body?.username || 'fadhil')
    );
    const reservedCheck = checkReservedUsername(targetUsername);
    if (reservedCheck.isReserved) {
      res.status(403).json({
        ok: false,
        error: `Nama pengguna "${targetUsername}" dicadangkan oleh sistem dan tidak dapat diaktifkan sebagai alamat VZ Mail.`,
      });
      return;
    }

    let vzMail = activeUser?.vzMail || `${targetUsername}@imy.li`;
    let vzMailActivatedAt = new Date().toISOString();

    if (activeUser && activeUser.sub && (process.env.INTERNAL_RPC_SECRET || '').trim()) {
      const activation = await callVzAccountsActivateMail({
        oidcDomain,
        internalRpcSecret: process.env.INTERNAL_RPC_SECRET,
        userId: activeUser.sub,
        acceptTerms: true,
      });
      if (!activation.ok) {
        res.status(activation.status).json({ ok: false, error: activation.error });
        return;
      }
      vzMail = activation.vzMail || vzMail;
      vzMailActivatedAt = activation.vzMailActivatedAt || vzMailActivatedAt;
    }

    const sessionRec = await loadLocalSessionRecord(req);
    if (sessionRec) {
      localOidcSessionStore.set(sessionRec.sessionKey, {
        ...sessionRec.session,
        user: {
          ...sessionRec.session.user,
          vzMail,
          vzMailActivated: true,
          oneTimeUsernameEligible: false,
        },
        updatedAt: new Date().toISOString(),
      });
    }

    const { seeded } = seedInitialEphemeralPacketForUser(targetUsername);
    res.json({
      ok: true,
      username: targetUsername,
      vzMail,
      vzMailActivated: true,
      vzMailActivatedAt,
      seeded,
    });
  });

  // 6. Standalone Shortlinks & Multi-Page Bio APIs (parity with Cloudflare Worker)
  app.get('/api/links/shortlinks', async (req, res) => {
    const ownerParam = String(req.query.owner || '').trim();
    const slugsParam = String(req.query.slugs || '').trim();

    if (ownerParam) {
      const owner = sanitizeHandle(ownerParam);
      if (!(await requireAuthenticatedUser(req, res, owner))) return;
      const items = Array.from(localShortlinks.values())
        .filter((r) => r.ownerUser === owner)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      res.json({ ok: true, storageEngine: 'local-dev-memory', items });
      return;
    }

    if (slugsParam) {
      const slugs = slugsParam
        .split(',')
        .map((s) => sanitizeSlug(s))
        .filter(Boolean)
        .slice(0, 50);
      const items = slugs
        .map((s) => localShortlinks.get(s))
        .filter((r): r is ShortlinkRecord => Boolean(r));
      res.json({ ok: true, storageEngine: 'local-dev-memory', items });
      return;
    }

    res.json({ ok: true, storageEngine: 'local-dev-memory', items: [] });
  });

  app.post('/api/links/shortlinks', async (req, res) => {
    const requestedOwnerUser =
      typeof req.body?.ownerUser === 'string' && req.body.ownerUser.trim()
        ? sanitizeHandle(req.body.ownerUser)
        : null;
    let ownerUser: string | null = requestedOwnerUser;

    let hasVerifiedAuth0Sso = false;
    let verifiedReclaimOwner: string | null = null;
    const rawAuthHeader = (req.header('authorization') || '').trim();
    const hasBearerHeader = /^bearer\s+/i.test(rawAuthHeader);
    const hasSessionCookie = Boolean(readSessionTokenFromCookieHeader(req.header('cookie')));
    const ecosystemAuthOptions = {
      allowEcosystemClientIds: true,
      allowOpaqueUserinfoFallback: true,
    };

    if (requestedOwnerUser) {
      const verifiedAuth = await requireAuthenticatedUser(
        req,
        res,
        requestedOwnerUser,
        ecosystemAuthOptions
      );
      if (!verifiedAuth) return;
      hasVerifiedAuth0Sso =
        verifiedAuth.mode === 'auth0_jwt' ||
        verifiedAuth.mode === 'auth0_userinfo' ||
        verifiedAuth.mode === 'session_cookie' ||
        verifiedAuth.mode === 'relay_token';
      if (!ownerUser && verifiedAuth.user?.canonicalUsername) {
        ownerUser = verifiedAuth.user.canonicalUsername;
      }
      if (hasVerifiedAuth0Sso || verifiedAuth.mode === 'local_dev_fallback') {
        verifiedReclaimOwner = verifiedAuth.user?.canonicalUsername || ownerUser;
      }
    } else if (hasBearerHeader || hasSessionCookie) {
      const authResult = await authenticateRequest(req, ecosystemAuthOptions);
      if (authResult.ok) {
        hasVerifiedAuth0Sso =
          authResult.mode === 'auth0_jwt' ||
          authResult.mode === 'auth0_userinfo' ||
          authResult.mode === 'session_cookie' ||
          authResult.mode === 'relay_token';
        if (!ownerUser && authResult.user?.canonicalUsername) {
          ownerUser = authResult.user.canonicalUsername;
        }
        if (hasVerifiedAuth0Sso || authResult.mode === 'local_dev_fallback') {
          verifiedReclaimOwner = authResult.user?.canonicalUsername || ownerUser;
        }
      }
    }

    const reqHost = (req.hostname || 'localhost').toLowerCase();
    const clientIp =
      req.header('cf-connecting-ip') ||
      req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.ip ||
      null;

    const rawTargetForGuard = String(req.body?.targetUrl || '').trim();
    const antiBot = await verifyShortlinkAntiBotGuard({
      hasVerifiedAuth0Sso,
      ecosystemKeyHeader: req.header('x-vz-ecosystem-key'),
      expectedEcosystemApiKey: process.env.VZ_ECOSYSTEM_API_KEY,
      expectedEcosystemApiKeysCsv: process.env.VZ_ECOSYSTEM_API_KEYS,
      relayTokenHeader: req.header('x-vz-relay-token'),
      expectedRelayToken: process.env.RELAY_AUTH_TOKEN,
      originHeader: req.header('origin'),
      refererHeader: req.header('referer'),
      cfWorkerHeader: req.header('cf-worker'),
      targetUrl: rawTargetForGuard,
      extraAllowedOriginsCsv: process.env.VZ_ECOSYSTEM_ALLOWED_ORIGINS,
      turnstileToken: String(
        req.body?.turnstileToken ?? req.body?.['cf-turnstile-response'] ?? ''
      ).trim(),
      turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY,
      turnstileSecretAlias: process.env.TURNSTILE_SECRET,
      expectedHostnamesCsv: process.env.TURNSTILE_HOSTNAMES,
      clientIp,
      requestHostname: reqHost,
      allowLocalDevFallback:
        isLocalDevHostname(reqHost) || process.env.ALLOW_LOCAL_DEV_AUTH === 'true',
    });

    if (!antiBot.ok) {
      res.status(antiBot.status).json({
        ok: false,
        error: antiBot.error,
        errorCodes: antiBot.errorCodes,
      });
      return;
    }

    if (
      !ownerUser &&
      (antiBot.mode === 'vz_ecosystem_api_key' ||
        antiBot.mode === 'vz_ecosystem_origin' ||
        antiBot.mode === 'vz_ecosystem_referer' ||
        antiBot.mode === 'vz_ecosystem_worker')
    ) {
      const forwardedActorEmail = (req.header('x-vz-actor-email') || '').trim().toLowerCase();
      if (forwardedActorEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forwardedActorEmail)) {
        const handleCandidate = sanitizeHandle(forwardedActorEmail.split('@')[0] || '');
        if (handleCandidate) {
          ownerUser = handleCandidate;
        }
      }
    }

    if (
      (antiBot.mode === 'vz_ecosystem_origin' ||
        antiBot.mode === 'vz_ecosystem_referer' ||
        antiBot.mode === 'vz_ecosystem_worker') &&
      clientIp
    ) {
      if (!checkLocalShortlinkOriginBurstLimit(clientIp)) {
        res.status(429).json({
          ok: false,
          error:
            'Terlalu banyak permintaan pembuatan shortlink dari IP ini. Coba lagi dalam 1 menit atau gunakan API Key ekosistem VZ.',
        });
        return;
      }
    }

    const targetSafety = await evaluateShortlinkTargetSafety(
      String(req.body?.targetUrl || ''),
      {
        primaryDomain: 'imy.li',
        linksDomain: 'links.vz.gay',
        safeBrowsingApiKey: (process.env.SAFE_BROWSING_API_KEY || '').trim(),
        readSafeBrowsingCache: async (hashKey) => {
          const hit = localSafeBrowsingCache.get(hashKey);
          if (!hit) return null;
          if (hit.expiresAtMs <= Date.now()) {
            localSafeBrowsingCache.delete(hashKey);
            return null;
          }
          return hit.verdict;
        },
        writeSafeBrowsingCache: (hashKey, verdict) => {
          if (localSafeBrowsingCache.size >= 500) {
            const oldest = localSafeBrowsingCache.keys().next().value;
            if (typeof oldest === 'string') localSafeBrowsingCache.delete(oldest);
          }
          localSafeBrowsingCache.set(hashKey, {
            verdict,
            expiresAtMs: Date.now() + SAFE_BROWSING_CACHE_TTL_SECONDS * 1000,
          });
        },
      }
    );
    if (!targetSafety.ok || !targetSafety.safeTarget) {
      res.status(400).json({
        ok: false,
        error:
          targetSafety.error ||
          'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
      });
      return;
    }
    const safeTarget = targetSafety.safeTarget;

    const rawCustom = String(req.body?.customSlug ?? req.body?.slug ?? '').trim();
    let finalSlug = '';
    let isCustomSlug = false;
    let reclaimedRetiredSlug = false;

    if (rawCustom) {
      const customSlugCheck = validateCustomShortlinkSlug(rawCustom);
      if (!customSlugCheck.ok) {
        res.status(400).json({
          ok: false,
          error: customSlugCheck.error,
        });
        return;
      }
      const cleanCustom = customSlugCheck.slug;
      const retired = localRetiredShortlinks.get(cleanCustom) || null;
      if (
        localShortlinks.has(cleanCustom) ||
        (retired && !canReclaimRetiredSlug(retired, verifiedReclaimOwner))
      ) {
        res.status(409).json({
          ok: false,
          error: `Slug "${cleanCustom}" tidak tersedia. Pilih slug lain atau kosongkan untuk kode acak.`,
        });
        return;
      }
      finalSlug = cleanCustom;
      isCustomSlug = true;
      reclaimedRetiredSlug = Boolean(retired);
    } else {
      finalSlug = generateFreshLocalShortlinkSlug(6);
    }

    const title = stripHeaderInjection(String(req.body?.title || ''), 120);

    const record: ShortlinkRecord = {
      slug: finalSlug,
      ownerUser,
      title,
      targetUrl: safeTarget,
      isCustomSlug,
      clicks: 0,
      createdAt: new Date().toISOString(),
      lastClickedAt: null,
      pathMode: 'root',
    };
    localShortlinks.set(finalSlug, record);
    if (reclaimedRetiredSlug) {
      localRetiredShortlinks.delete(finalSlug);
    }
    res.status(201).json({
      ok: true,
      storageEngine: 'local-dev-memory',
      antiBotMode: antiBot.mode,
      shortUrl: buildShortlinkFullUrl('imy.li', record.slug, 'root'),
      record,
    });
  });

  app.patch('/api/links/shortlinks/:slug', async (req, res) => {
    const oldSlug = sanitizeSlug(String(req.params.slug || ''));
    if (!oldSlug) {
      res.status(400).json({ ok: false, error: 'Slug shortlink tidak valid.' });
      return;
    }

    const existing = localShortlinks.get(oldSlug);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Shortlink tidak ditemukan.' });
      return;
    }

    if (!existing.ownerUser) {
      res.status(403).json({
        ok: false,
        error:
          'Shortlink tamu (non-SSO) tidak dapat diedit. Masuk dengan SSO untuk mengelola shortlink akun.',
      });
      return;
    }

    const verifiedAuth = await requireAuthenticatedUser(req, res, existing.ownerUser);
    if (!verifiedAuth) return;

    const rawNextSlug = String(req.body?.newSlug ?? req.body?.slug ?? oldSlug).trim();
    const isSlugChanging = rawNextSlug.toLowerCase() !== oldSlug;
    let finalSlug = oldSlug;

    if (isSlugChanging) {
      const nextSlugCheck = validateCustomShortlinkSlug(rawNextSlug);
      if (!nextSlugCheck.ok) {
        res.status(400).json({
          ok: false,
          error: nextSlugCheck.error,
        });
        return;
      }
      const cleanNextSlug = nextSlugCheck.slug;
      if (cleanNextSlug !== oldSlug) {
        const retired = localRetiredShortlinks.get(cleanNextSlug) || null;
        if (
          localShortlinks.has(cleanNextSlug) ||
          (retired && !canReclaimRetiredSlug(retired, existing.ownerUser))
        ) {
          res.status(409).json({
            ok: false,
            error: `Slug "${cleanNextSlug}" tidak tersedia. Silakan pilih slug lain.`,
          });
          return;
        }
      }
      finalSlug = cleanNextSlug;
    }

    const targetSafety = await evaluateShortlinkTargetSafety(
      String(req.body?.targetUrl ?? existing.targetUrl),
      {
        primaryDomain: 'imy.li',
        linksDomain: 'links.vz.gay',
        safeBrowsingApiKey: (process.env.SAFE_BROWSING_API_KEY || '').trim(),
        readSafeBrowsingCache: async (hashKey) => {
          const hit = localSafeBrowsingCache.get(hashKey);
          if (!hit) return null;
          if (hit.expiresAtMs <= Date.now()) {
            localSafeBrowsingCache.delete(hashKey);
            return null;
          }
          return hit.verdict;
        },
        writeSafeBrowsingCache: (hashKey, verdict) => {
          if (localSafeBrowsingCache.size >= 500) {
            const oldest = localSafeBrowsingCache.keys().next().value;
            if (typeof oldest === 'string') localSafeBrowsingCache.delete(oldest);
          }
          localSafeBrowsingCache.set(hashKey, {
            verdict,
            expiresAtMs: Date.now() + SAFE_BROWSING_CACHE_TTL_SECONDS * 1000,
          });
        },
      }
    );
    if (!targetSafety.ok || !targetSafety.safeTarget) {
      res.status(400).json({
        ok: false,
        error:
          targetSafety.error ||
          'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
      });
      return;
    }
    const safeTarget = targetSafety.safeTarget;

    const nextTitle =
      req.body?.title !== undefined
        ? stripHeaderInjection(String(req.body.title || ''), 120)
        : existing.title;

    const oldSlugAction: 'disable' | 'keep_alias' =
      req.body?.oldSlugAction === 'keep_alias' ? 'keep_alias' : 'disable';
    const slugChanged = finalSlug !== oldSlug;
    const requestedPathMode: ShortlinkPathMode | undefined =
      req.body?.pathMode === 'root' || req.body?.pathMode === 'legacy_s'
        ? req.body.pathMode
        : undefined;
    const resolvedPathMode: ShortlinkPathMode =
      requestedPathMode ?? (slugChanged ? 'root' : resolveShortlinkPathMode(existing.pathMode, 'root'));

    const updatedRecord: ShortlinkRecord = {
      slug: finalSlug,
      ownerUser: existing.ownerUser,
      title: nextTitle,
      targetUrl: safeTarget,
      isCustomSlug: slugChanged ? true : existing.isCustomSlug,
      clicks: existing.clicks,
      createdAt: existing.createdAt,
      lastClickedAt: existing.lastClickedAt,
      pathMode: resolvedPathMode,
    };

    let aliasRecord: ShortlinkRecord | null = null;
    if (slugChanged) {
      if (oldSlugAction === 'keep_alias') {
        aliasRecord = {
          slug: oldSlug,
          ownerUser: existing.ownerUser,
          title: stripHeaderInjection(
            `Alias → /${finalSlug}${nextTitle ? ` (${nextTitle})` : ''}`,
            120
          ),
          targetUrl: safeTarget,
          isCustomSlug: existing.isCustomSlug,
          clicks: 0,
          createdAt: existing.createdAt,
          lastClickedAt: null,
          pathMode: resolveShortlinkPathMode(existing.pathMode, 'root'),
        };
        localShortlinks.set(oldSlug, aliasRecord);
      } else {
        localShortlinks.delete(oldSlug);
        recordLocalRetiredSlug(oldSlug, existing.ownerUser, 'renamed');
      }
      localRetiredShortlinks.delete(finalSlug);
    }

    localShortlinks.set(finalSlug, updatedRecord);
    res.json({
      ok: true,
      storageEngine: 'local-dev-memory',
      previousSlug: oldSlug,
      oldSlugAction: slugChanged ? oldSlugAction : 'disable',
      shortUrl: buildShortlinkFullUrl('imy.li', updatedRecord.slug, updatedRecord.pathMode),
      record: updatedRecord,
      aliasRecord,
    });
  });

  app.delete('/api/links/shortlinks/:slug', async (req, res) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const existing = localShortlinks.get(slug);
    const ownerParam = String(req.query.owner || '').trim();
    let ownerUser = ownerParam ? sanitizeHandle(ownerParam) : null;
    const mode = req.query.mode === 'recycle' ? 'recycle' : 'permanent';
    if (existing && existing.ownerUser) {
      const auth = await requireAuthenticatedUser(req, res, existing.ownerUser);
      if (!auth) return;
      ownerUser = auth.user ? auth.user.canonicalUsername : ownerUser || existing.ownerUser;
    } else if (ownerUser) {
      if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    }
    if (existing && existing.ownerUser && (!ownerUser || existing.ownerUser !== ownerUser)) {
      res.status(403).json({
        ok: false,
        error: 'Anda tidak memiliki izin menghapus shortlink milik akun lain.',
      });
      return;
    }
    const deleted = localShortlinks.delete(slug);
    if (deleted && existing) {
      recordLocalRetiredSlug(slug, existing.ownerUser, mode === 'recycle' ? 'recycled' : 'deleted');
    }
    let recycleId: string | null = null;
    if (deleted && existing && mode === 'recycle' && ownerUser) {
      pruneExpiredLocalRecycleBin();
      const now = new Date();
      const rec: RecycleBinRecord = {
        id: generateSecureId('rb'),
        ownerUser,
        itemType: 'shortlink',
        label: buildShortlinkDisplayUrl('imy.li', existing.slug, existing.pathMode),
        summary: existing.title || existing.targetUrl,
        payload: existing as unknown as Record<string, unknown>,
        deletedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + RECYCLE_BIN_RETENTION_MS).toISOString(),
      };
      localRecycleBin.set(rec.id, rec);
      recycleId = rec.id;
    }
    res.json({
      ok: true,
      storageEngine: 'local-dev-memory',
      deletedSlug: slug,
      deleted,
      mode,
      movedToRecycleBin: Boolean(recycleId),
      recycleId,
    });
  });

  // Recycle Bin API (14-Day Auto-Purge)
  app.get('/api/links/recycle-bin', async (req, res) => {
    pruneExpiredLocalRecycleBin();
    const ownerParam = String(req.query.owner || '').trim();
    if (!ownerParam) {
      res.status(400).json({ ok: false, error: 'Parameter owner diperlukan.' });
      return;
    }
    const ownerUser = sanitizeHandle(ownerParam);
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    const items = Array.from(localRecycleBin.values())
      .filter((r) => r.ownerUser === ownerUser)
      .sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime());
    res.json({
      ok: true,
      storageEngine: 'local-dev-memory',
      retentionDays: 14,
      items,
    });
  });

  app.post('/api/links/recycle-bin', async (req, res) => {
    pruneExpiredLocalRecycleBin();
    const ownerUser = sanitizeHandle(String(req.body?.ownerUser || ''));
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    const itemType = req.body?.itemType as RecycleBinItemType;
    if (itemType !== 'bio_link' && itemType !== 'bio_page' && itemType !== 'shortlink') {
      res.status(400).json({ ok: false, error: 'Tipe item Recycle Bin tidak valid.' });
      return;
    }
    const now = new Date();
    const record: RecycleBinRecord = {
      id: generateSecureId('rb'),
      ownerUser,
      itemType,
      label: String(req.body?.label || itemType).slice(0, 140),
      summary: String(req.body?.summary || '').slice(0, 260),
      payload:
        req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {},
      deletedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + RECYCLE_BIN_RETENTION_MS).toISOString(),
    };
    localRecycleBin.set(record.id, record);
    res.status(201).json({ ok: true, record });
  });

  app.post('/api/links/recycle-bin/restore', async (req, res) => {
    pruneExpiredLocalRecycleBin();
    const ownerUser = sanitizeHandle(String(req.body?.ownerUser || ''));
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    const id = String(req.body?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    const item = localRecycleBin.get(id);
    if (!item || item.ownerUser !== ownerUser) {
      res.status(404).json({
        ok: false,
        error: 'Item tidak ditemukan atau sudah kedaluwarsa (> 14 hari).',
      });
      return;
    }

    if (item.itemType === 'shortlink') {
      const rawPayload = item.payload as Partial<ShortlinkRecord>;
      const targetSafety = await evaluateShortlinkTargetSafety(
        String(rawPayload.targetUrl || ''),
        {
          primaryDomain: 'imy.li',
          linksDomain: 'links.vz.gay',
          safeBrowsingApiKey: (process.env.SAFE_BROWSING_API_KEY || '').trim(),
        }
      );
      if (!targetSafety.ok || !targetSafety.safeTarget) {
        localRecycleBin.delete(id);
        res.status(400).json({
          ok: false,
          error: targetSafety.error || 'URL shortlink tidak valid.',
        });
        return;
      }
      const safeTarget = targetSafety.safeTarget;
      const restoredSlugCheck = validateCustomShortlinkSlug(String(rawPayload.slug || ''));
      const candidateSlug = restoredSlugCheck.ok ? restoredSlugCheck.slug : null;
      let targetSlug = candidateSlug || generateFreshLocalShortlinkSlug(6);
      let replacedSlugDueToConflict = !candidateSlug;
      if (candidateSlug) {
        const retired = localRetiredShortlinks.get(targetSlug) || null;
        if (retired?.reason === 'admin_takedown') {
          localRecycleBin.delete(id);
          res.status(403).json({
            ok: false,
            error:
              'Shortlink ini telah dinonaktifkan oleh moderasi dan tidak dapat dipulihkan.',
          });
          return;
        }
        if (
          localShortlinks.has(targetSlug) ||
          (retired && !canReclaimRetiredSlug(retired, ownerUser))
        ) {
          targetSlug = generateFreshLocalShortlinkSlug(7);
          replacedSlugDueToConflict = true;
        }
      }
      const restored: ShortlinkRecord = {
        slug: targetSlug,
        ownerUser,
        title: stripHeaderInjection(String(rawPayload.title || ''), 120),
        targetUrl: safeTarget,
        isCustomSlug: Boolean(rawPayload.isCustomSlug && !replacedSlugDueToConflict),
        clicks: Math.max(0, Number(rawPayload.clicks) || 0),
        createdAt:
          typeof rawPayload.createdAt === 'string' && rawPayload.createdAt
            ? rawPayload.createdAt
            : new Date().toISOString(),
        lastClickedAt:
          typeof rawPayload.lastClickedAt === 'string' ? rawPayload.lastClickedAt : null,
        pathMode: resolveShortlinkPathMode(rawPayload.pathMode, 'root'),
      };
      localShortlinks.set(restored.slug, restored);
      localRetiredShortlinks.delete(restored.slug);
      localRecycleBin.delete(id);
      res.json({ ok: true, itemType: 'shortlink', restoredSlug: restored.slug, record: restored });
      return;
    }

    const cooldown = getLocalBioCooldown(ownerUser);
    if (cooldown.active) {
      res.status(429).json({
        ok: false,
        error: 'Profil Bio sedang dalam masa tunggu 3 hari pasca penghapusan permanen.',
        cooldown,
      });
      return;
    }

    const existing = localBioWorkspaces.get(ownerUser);
    if (!existing) {
      res.status(400).json({
        ok: false,
        error: 'Simpan profil Bio utama terlebih dahulu sebelum memulihkan item ini.',
      });
      return;
    }

    if (item.itemType === 'bio_page') {
      const pagePayload = item.payload as Partial<BioPageRecord>;
      const baseSlug =
        sanitizePageSlug(String(pagePayload.pageSlug || '')) ||
        `page-${Date.now().toString(36).slice(-4)}`;
      let finalSlug = baseSlug;
      if (existing.pages.some((p) => p.pageSlug === finalSlug)) {
        finalSlug = `${baseSlug.slice(0, 32)}-${Date.now().toString(36).slice(-4)}`;
      }
      const restoredPage: BioPageRecord = {
        id: `page-${ownerUser}-${finalSlug}-${Date.now().toString(36)}`,
        pageSlug: finalSlug,
        title: String(pagePayload.title || `/${finalSlug}`).slice(0, 80),
        description: String(pagePayload.description || '').slice(0, 260),
        avatarUrl: sanitizeBioAvatarUrl(pagePayload.avatarUrl || ''),
        themeId: isValidBioThemeId(pagePayload.themeId) ? pagePayload.themeId : 'midnight_slate',
        buttonStyle: isValidButtonStyle(pagePayload.buttonStyle) ? pagePayload.buttonStyle : 'rounded',
        showSocials: pagePayload.showSocials !== false,
        isPublished: true,
        links: Array.isArray(pagePayload.links) ? (pagePayload.links as BioLinkItem[]) : [],
        updatedAt: new Date().toISOString(),
      };
      const updated = sanitizeBioWorkspaceInput(ownerUser, {
        ...existing,
        pages: [...existing.pages, restoredPage],
      });
      localBioWorkspaces.set(ownerUser, updated);
      localRecycleBin.delete(id);
      res.json({ ok: true, itemType: 'bio_page', data: updated });
      return;
    }

    const linkPayload = item.payload as { pageSlug?: string; link?: Partial<BioLinkItem> };
    const desiredSlug = typeof linkPayload.pageSlug === 'string' ? linkPayload.pageSlug : '';
    const linkData = linkPayload.link || (item.payload as Partial<BioLinkItem>);
    const targetPage =
      existing.pages.find((p) => p.pageSlug === desiredSlug) || existing.pages[0];
    const restoredLink: BioLinkItem = {
      id: `lnk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: String(linkData.title || item.label || 'Tautan').slice(0, 100),
      subtitle: String(linkData.subtitle || '').slice(0, 140),
      url: String(linkData.url || ''),
      sortOrder: targetPage.links.length,
      enabled: true,
      clicks: Math.max(0, Number(linkData.clicks) || 0),
    };
    const nextPages = existing.pages.map((p) =>
      p.pageSlug === targetPage.pageSlug
        ? { ...p, links: [...p.links, restoredLink] }
        : p
    );
    const updated = sanitizeBioWorkspaceInput(ownerUser, { ...existing, pages: nextPages });
    localBioWorkspaces.set(ownerUser, updated);
    localRecycleBin.delete(id);
    res.json({ ok: true, itemType: 'bio_link', data: updated });
  });

  app.delete('/api/links/recycle-bin', async (req, res) => {
    const ownerParam = String(req.query.owner || '').trim();
    if (!ownerParam) {
      res.status(400).json({ ok: false, error: 'Parameter owner diperlukan.' });
      return;
    }
    const ownerUser = sanitizeHandle(ownerParam);
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    let purgedCount = 0;
    for (const [id, rec] of localRecycleBin.entries()) {
      if (rec.ownerUser === ownerUser) {
        localRecycleBin.delete(id);
        purgedCount += 1;
      }
    }
    res.json({ ok: true, purgedCount });
  });

  app.delete('/api/links/recycle-bin/:id', async (req, res) => {
    const ownerParam = String(req.query.owner || '').trim();
    if (!ownerParam) {
      res.status(400).json({ ok: false, error: 'Parameter owner diperlukan.' });
      return;
    }
    const ownerUser = sanitizeHandle(ownerParam);
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    const existing = localRecycleBin.get(id);
    if (existing && existing.ownerUser === ownerUser) {
      localRecycleBin.delete(id);
    }
    res.json({ ok: true, deletedId: id });
  });

  app.patch('/api/links/bio/:username/status', async (req, res) => {
    const username = sanitizeHandle(String(req.params.username || ''));
    if (!(await requireAuthenticatedUser(req, res, username))) return;
    const reserved = checkReservedUsername(username);
    if (reserved.isReserved) {
      res.status(403).json({
        ok: false,
        error: `Username "${reserved.canonical}" dicadangkan untuk sistem.`,
      });
      return;
    }
    const existing = localBioWorkspaces.get(username);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Profil Bio belum tersimpan di server.' });
      return;
    }
    const isDeactivated = req.body?.isDeactivated === true;
    const saved: BioWorkspaceData = {
      ...existing,
      isDeactivated,
      deactivatedAt: isDeactivated ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    };
    localBioWorkspaces.set(username, saved);
    res.json({ ok: true, storageEngine: 'local-dev-memory', data: saved });
  });

  app.get('/api/links/bio/:username', (req, res) => {
    const username = sanitizeHandle(String(req.params.username || ''));
    const reserved = checkReservedUsername(username);
    const data = localBioWorkspaces.get(username) || null;
    const cooldown = getLocalBioCooldown(username);
    res.json({
      ok: true,
      storageEngine: 'local-dev-memory',
      configured: Boolean(data),
      username,
      reserved: reserved.isReserved,
      cooldown,
      data,
    });
  });

  app.put('/api/links/bio/:username', async (req, res) => {
    const username = sanitizeHandle(String(req.params.username || ''));
    if (!(await requireAuthenticatedUser(req, res, username))) return;
    const reserved = checkReservedUsername(username);
    if (reserved.isReserved) {
      res.status(403).json({
        ok: false,
        error: `Username "${reserved.canonical}" dicadangkan untuk sistem resmi imy.li dan tidak dapat diklaim.`,
      });
      return;
    }
    const cooldown = getLocalBioCooldown(username);
    if (cooldown.active) {
      res.status(429).json({
        ok: false,
        error:
          'Profil Bio sedang dalam masa tunggu 3 hari pasca penghapusan permanen untuk mencegah penyalahgunaan database.',
        cooldown,
      });
      return;
    }
    const existing = localBioWorkspaces.get(username);
    const existingClicks = new Map<string, number>();
    if (existing) {
      for (const p of existing.pages) {
        for (const l of p.links) {
          existingClicks.set(l.id, l.clicks);
        }
      }
    }
    const saved = sanitizeBioWorkspaceInput(username, req.body, existingClicks);
    localBioWorkspaces.set(username, saved);
    res.json({
      ok: true,
      storageEngine: 'local-dev-memory',
      configured: true,
      cooldown: { active: false, deletedAt: null, unlockAt: null, remainingMs: 0 },
      data: saved,
    });
  });

  app.delete('/api/links/bio/:username', async (req, res) => {
    const username = sanitizeHandle(String(req.params.username || ''));
    if (!(await requireAuthenticatedUser(req, res, username))) return;
    localBioWorkspaces.delete(username);
    for (const key of Array.from(localBioAvatars.keys())) {
      if (key.startsWith(`avatars/${username}/`)) {
        localBioAvatars.delete(key);
      }
    }
    const now = new Date();
    const deletedAt = now.toISOString();
    const unlockAt = new Date(now.getTime() + BIO_DELETE_COOLDOWN_MS).toISOString();
    localBioDeleteCooldowns.set(username, { deletedAt, unlockAt });
    res.json({
      ok: true,
      storageEngine: 'local-dev-memory',
      deleted: true,
      username,
      cooldown: {
        active: true,
        deletedAt,
        unlockAt,
        remainingMs: BIO_DELETE_COOLDOWN_MS,
      },
    });
  });

  app.post('/api/links/bio-click', (req, res) => {
    const username = sanitizeHandle(String(req.body?.username || ''));
    const pageSlug = sanitizePageSlug(String(req.body?.pageSlug || '')) ?? '';
    const linkId = String(req.body?.linkId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 80);
    const workspace = localBioWorkspaces.get(username);
    if (!workspace || !linkId) {
      res.json({ ok: true, clicks: null });
      return;
    }
    let clicks: number | null = null;
    const nextPages = workspace.pages.map((p) => {
      if (p.pageSlug !== pageSlug) return p;
      return {
        ...p,
        links: p.links.map((l) => {
          if (l.id !== linkId) return l;
          clicks = l.clicks + 1;
          return { ...l, clicks };
        }),
      };
    });
    if (clicks !== null) {
      localBioWorkspaces.set(username, { ...workspace, pages: nextPages });
    }
    res.json({ ok: true, clicks });
  });

  // 7. Dedicated Bio Link Image-to-AVIF Avatar Endpoints (parity with Cloudflare Worker Images + R2)
  const avatarRawParser = express.raw({
    type: () => true,
    limit: '10mb',
  });

  const resolveAvatarKey = (rawUser: string, rawPage?: string) => {
    const username = sanitizeHandle(rawUser);
    const pageSlug = rawPage ? sanitizePageSlug(rawPage) : '';
    if (pageSlug === null) return null;
    const key = pageSlug ? `avatars/${username}/page-${pageSlug}` : `avatars/${username}/main`;
    return { username, pageSlug, key };
  };

  const handleGetAvatar: express.RequestHandler = (req, res) => {
    const resolved = resolveAvatarKey(String(req.params.username || ''), req.params.pageSlug);
    if (!resolved) {
      res.status(400).end();
      return;
    }
    const stored = localBioAvatars.get(resolved.key);
    if (!stored) {
      res.status(404).setHeader('Cache-Control', 'no-store').end();
      return;
    }
    res.setHeader('Content-Type', stored.contentType);
    res.setHeader(
      'Cache-Control',
      req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.status(200).send(stored.bytes);
  };

  const handlePutAvatar: express.RequestHandler = async (req, res) => {
    const resolved = resolveAvatarKey(String(req.params.username || ''), req.params.pageSlug);
    if (!resolved) {
      res.status(400).json({ ok: false, error: 'Parameter avatar tidak valid.' });
      return;
    }
    if (!(await requireAuthenticatedUser(req, res, resolved.username))) return;
    const reserved = checkReservedUsername(resolved.username);
    if (reserved.isReserved) {
      res.status(403).json({
        ok: false,
        error: `Username "${reserved.canonical}" dicadangkan untuk sistem.`,
      });
      return;
    }
    const cooldown = getLocalBioCooldown(resolved.username);
    if (cooldown.active) {
      res.status(429).json({
        ok: false,
        error: 'Profil Bio sedang dalam masa tunggu 3 hari pasca penghapusan permanen.',
        cooldown,
      });
      return;
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (buf.byteLength === 0 || buf.byteLength > AVATAR_RAW_UPLOAD_MAX_BYTES) {
      res.status(413).json({
        ok: false,
        error: 'Ukuran gambar sumber maksimal 10 MB.',
      });
      return;
    }
    const u8 = new Uint8Array(buf);
    const sourceMime = detectRawImageMime(u8);
    if (!sourceMime) {
      res.status(400).json({
        ok: false,
        error: 'Format berkas tidak dikenali sebagai gambar raster yang aman.',
      });
      return;
    }
    const compactMime = detectValidatedAvatarMime(u8);
    const finalMime = compactMime || sourceMime;
    if (!SAFE_STORED_AVATAR_MIMES.has(finalMime)) {
      res.status(422).json({
        ok: false,
        error: 'Gunakan format AVIF, WebP, PNG, JPEG, atau GIF (SVG tidak diizinkan).',
      });
      return;
    }
    const convertedBy =
      compactMime === 'image/avif'
        ? 'client-avif'
        : compactMime === 'image/webp'
          ? 'client-webp-fallback'
          : 'local-dev-raw';

    localBioAvatars.set(resolved.key, {
      bytes: buf,
      contentType: finalMime,
      updatedAt: new Date().toISOString(),
    });
    const version = Date.now().toString(36);
    const avatarUrl = resolved.pageSlug
      ? `/api/links/avatar/${encodeURIComponent(resolved.username)}/${encodeURIComponent(resolved.pageSlug)}?v=${version}`
      : `/api/links/avatar/${encodeURIComponent(resolved.username)}?v=${version}`;

    res.json({
      ok: true,
      avatarUrl,
      contentType: finalMime,
      sourceMime,
      sourceBytes: buf.byteLength,
      byteSize: buf.byteLength,
      convertedBy,
      mediaStorageEngine: 'local-dev-memory',
    });
  };

  const handleDeleteAvatar: express.RequestHandler = async (req, res) => {
    const resolved = resolveAvatarKey(String(req.params.username || ''), req.params.pageSlug);
    if (!resolved) {
      res.status(400).json({ ok: false, error: 'Parameter avatar tidak valid.' });
      return;
    }
    if (!(await requireAuthenticatedUser(req, res, resolved.username))) return;
    localBioAvatars.delete(resolved.key);
    res.json({
      ok: true,
      deleted: true,
      username: resolved.username,
      pageSlug: resolved.pageSlug,
    });
  };

  app.get('/api/links/avatar/:username', handleGetAvatar);
  app.get('/api/links/avatar/:username/:pageSlug', handleGetAvatar);
  app.put('/api/links/avatar/:username', avatarRawParser, handlePutAvatar);
  app.put('/api/links/avatar/:username/:pageSlug', avatarRawParser, handlePutAvatar);
  app.delete('/api/links/avatar/:username', handleDeleteAvatar);
  app.delete('/api/links/avatar/:username/:pageSlug', handleDeleteAvatar);

  // Same-Origin Domain Verification Proxy (`GET /api/mail/verify-domain?domain=...`)
  app.get('/api/mail/verify-domain', async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    const rawDomain = String(req.query.domain || '').trim().slice(0, 253);
    if (!rawDomain) {
      res.status(400).json({ ok: false, error: 'Parameter domain diperlukan.' });
      return;
    }
    const result = await verifyDomainAtEdge(rawDomain);
    if (!result) {
      res.status(400).json({ ok: false, error: 'Format domain tidak valid.' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(result);
  });

  // Non-AI VZ Search Grounding Proxy (`GET /api/mail/vz-search?q=...&page=...`)
  app.get('/api/mail/vz-search', async (req, res) => {
    if (!(await requireAuthenticatedUser(req, res))) return;
    const rawQ = String(req.query.q || '').trim().slice(0, 240);
    const rawPage = parseInt(String(req.query.page || '1'), 10);
    const page = Number.isFinite(rawPage) ? Math.min(20, Math.max(1, rawPage)) : 1;

    if (!rawQ) {
      res.status(400).json({ ok: false, error: 'Parameter pencarian q diperlukan.' });
      return;
    }

    const searchPageUrl = `https://search.vz.gay/?q=${encodeURIComponent(rawQ)}&page=${page}`;
    try {
      const upstream = await fetch(
        `https://search.vz.gay/api/search?q=${encodeURIComponent(rawQ)}&page=${page}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'Mozilla/5.0 (compatible; VZMail-SearchGrounding/1.0; +https://mail.vz.gay)',
          },
        }
      );
      const data = (await upstream.json().catch(() => null)) as {
        results?: Array<{
          title?: string;
          url?: string;
          description?: string;
          siteName?: string;
          favicon?: string;
          age?: string;
        }>;
        hasMore?: boolean;
        spellcheckSuggestion?: string | null;
        suggestion?: string | null;
        error?: string;
      } | null;

      if (!upstream.ok || !data) {
        res.status(502).json({
          ok: false,
          query: rawQ,
          page,
          searchUrl: searchPageUrl,
          error: data?.error || 'Tidak dapat memuat hasil dari search.vz.gay saat ini.',
        });
        return;
      }

      const rawItems = Array.isArray(data.results) ? data.results.slice(0, 15) : [];
      const results = rawItems
        .map((item) => {
          const safeUrl = sanitizeExternalUrl(String(item.url || ''), {
            allowMailto: false,
            blockPrivateHosts: true,
          });
          if (!safeUrl) return null;
          const cleanSnippet = String(item.description || '')
            .replace(/<[^>]+>/g, '')
            .replace(/&quot;/g, '"')
            .replace(/&#x27;|&#39;/g, "'")
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .slice(0, 360);
          return {
            title: stripHeaderInjection(String(item.title || safeUrl), 180),
            url: safeUrl,
            description: cleanSnippet,
            siteName: stripHeaderInjection(String(item.siteName || ''), 80),
            favicon: sanitizeExternalUrl(String(item.favicon || ''), {
              allowMailto: false,
              blockPrivateHosts: true,
            }),
            age: stripHeaderInjection(String(item.age || ''), 40),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      res.json({
        ok: true,
        query: rawQ,
        page,
        searchUrl: searchPageUrl,
        hasMore: Boolean(data.hasMore),
        spellcheckSuggestion:
          typeof (data.spellcheckSuggestion || data.suggestion) === 'string'
            ? String(data.spellcheckSuggestion || data.suggestion).slice(0, 160)
            : null,
        results,
      });
    } catch {
      res.status(502).json({
        ok: false,
        query: rawQ,
        page,
        searchUrl: searchPageUrl,
        error: 'Gagal menghubungi layanan search.vz.gay.',
      });
    }
  });

  // VZ Mail Blocklist Management (`/api/mail/blocklist` & `/api/mail/blocklist/:id`)
  app.get('/api/mail/blocklist', async (req, res) => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    const ownerUser = sanitizeHandle(
      String(req.query.username || auth.user?.canonicalUsername || '')
    );
    if (!ownerUser) {
      res.status(400).json({ ok: false, error: 'Parameter username diperlukan.' });
      return;
    }
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;

    const items = localMailBlocklists.get(ownerUser) || [];
    res.json({ ok: true, ownerUser, items, total: items.length });
  });

  app.post('/api/mail/blocklist', async (req, res) => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    const ownerUser = sanitizeHandle(
      String(req.body?.username || auth.user?.canonicalUsername || '')
    );
    if (!ownerUser) {
      res.status(400).json({ ok: false, error: 'Username pemilik kotak masuk diperlukan.' });
      return;
    }
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;

    const matchType: BlockMatchType = req.body?.matchType === 'domain' ? 'domain' : 'email';
    const normalizedPattern = normalizeBlockPattern(matchType, String(req.body?.pattern || ''));
    if (!normalizedPattern) {
      res.status(400).json({
        ok: false,
        error:
          matchType === 'domain'
            ? 'Format domain tidak valid (contoh: spammer.tld).'
            : 'Format alamat email pengirim tidak valid.',
      });
      return;
    }

    const ownExactAddress = `${ownerUser}@imy.li`.toLowerCase();
    if (matchType === 'email' && normalizedPattern === ownExactAddress) {
      res
        .status(400)
        .json({ ok: false, error: 'Tidak dapat memblokir alamat email utama Anda sendiri.' });
      return;
    }

    const existing = localMailBlocklists.get(ownerUser) || [];
    const duplicate = existing.find(
      (r) => r.matchType === matchType && r.pattern === normalizedPattern
    );
    if (duplicate) {
      res.json({ ok: true, rule: duplicate, duplicate: true, total: existing.length });
      return;
    }
    if (existing.length >= MAX_BLOCKLIST_RULES_PER_USER) {
      res.status(400).json({
        ok: false,
        error: `Batas maksimum ${MAX_BLOCKLIST_RULES_PER_USER} aturan blokir per akun telah tercapai.`,
      });
      return;
    }

    const rule: MailBlockRule = {
      id: generateSecureId('blk'),
      ownerUser,
      matchType,
      pattern: normalizedPattern,
      reason: stripHeaderInjection(String(req.body?.reason || req.body?.note || ''), 200),
      createdAt: new Date().toISOString(),
    };
    const next = [rule, ...existing];
    localMailBlocklists.set(ownerUser, next);
    res.status(201).json({ ok: true, rule, duplicate: false, total: next.length });
  });

  app.delete('/api/mail/blocklist/:id', async (req, res) => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    const ruleId = String(req.params.id || '').trim();
    const ownerUser = sanitizeHandle(
      String(req.query.username || auth.user?.canonicalUsername || '')
    );
    if (!ownerUser || !ruleId) {
      res.status(400).json({ ok: false, error: 'Parameter username dan id diperlukan.' });
      return;
    }
    if (!(await requireAuthenticatedUser(req, res, ownerUser))) return;

    const existing = localMailBlocklists.get(ownerUser) || [];
    const next = existing.filter((r) => r.id !== ruleId);
    if (next.length === existing.length) {
      res.status(404).json({ ok: false, error: 'Aturan blokir tidak ditemukan.' });
      return;
    }
    localMailBlocklists.set(ownerUser, next);
    res.json({ ok: true, deleted: true, id: ruleId, remaining: next.length });
  });

  // Abuse & Spam Reporting (`POST /api/reports`) — VZ Mail + VZ Links
  app.post('/api/reports', async (req, res) => {
    const rawService = String(req.body?.service || '').trim();
    if (!isValidReportService(rawService)) {
      res.status(400).json({
        ok: false,
        error: 'Layanan laporan tidak valid (gunakan vz_mail, vz_links_shortlink, atau vz_links_bio).',
      });
      return;
    }
    const rawCategory = String(req.body?.category || '').trim();
    if (!isValidReportCategory(rawCategory)) {
      res.status(400).json({ ok: false, error: 'Kategori laporan tidak valid.' });
      return;
    }

    let reporterUser = 'anonymous';
    if (rawService === 'vz_mail') {
      const auth = await requireAuthenticatedUser(req, res);
      if (!auth) return;
      reporterUser = auth.user?.canonicalUsername || 'local-dev';
    } else if (typeof req.headers.authorization === 'string' && req.headers.authorization.trim()) {
      const auth = await requireAuthenticatedUser(req, res, undefined, {
        allowEcosystemClientIds: true,
        allowOpaqueUserinfoFallback: true,
      });
      if (!auth) return;
      if (auth.user?.canonicalUsername) reporterUser = auth.user.canonicalUsername;
    }

    const normalizedTarget = normalizeAbuseReportTarget(
      rawService,
      String(req.body?.targetValue || '')
    );
    if (!normalizedTarget) {
      res
        .status(400)
        .json({ ok: false, error: 'Target laporan tidak valid untuk layanan yang dipilih.' });
      return;
    }

    const rawIp =
      String(req.headers['cf-connecting-ip'] || '').trim() ||
      String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'local';
    const ipHash = await hashReporterIp(rawIp);
    const hourBucket = new Date().toISOString().slice(0, 13);
    const prevRl = localReportRateLimit.get(ipHash);
    const nextCount = prevRl && prevRl.hourBucket === hourBucket ? prevRl.count + 1 : 1;
    if (nextCount > 10) {
      res.status(429).json({
        ok: false,
        error: 'Terlalu banyak laporan dari koneksi Anda. Silakan coba lagi dalam 1 jam.',
      });
      return;
    }
    localReportRateLimit.set(ipHash, { hourBucket, count: nextCount });

    const nowIso = new Date().toISOString();
    const report: AbuseReportRecord = {
      id: generateSecureId('rep'),
      service: rawService,
      targetType: normalizedTarget.targetType,
      targetValue: normalizedTarget.targetValue,
      category: rawCategory as AbuseReportCategory,
      details: stripHeaderInjection(String(req.body?.details || ''), MAX_REPORT_DETAILS_CHARS),
      reporterUser,
      reporterIpHash: ipHash,
      status: 'open',
      adminNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    localAbuseReports.set(report.id, report);
    res.status(201).json({
      ok: true,
      report: {
        id: report.id,
        service: report.service,
        targetType: report.targetType,
        targetValue: report.targetValue,
        category: report.category,
        status: report.status,
        createdAt: report.createdAt,
      },
    });
  });

  // Admin Moderation Endpoints (`GET /api/admin/reports` & `PATCH /api/admin/reports/:id`)
  app.get('/api/admin/reports', async (req, res) => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    if (!isVerifiedAdminAuth(auth, process.env.ADMIN_OWNER_EMAIL)) {
      res
        .status(403)
        .json({ ok: false, error: 'Akses ditolak. Endpoint moderasi khusus akun Admin VZ.' });
      return;
    }

    const rawStatus = String(req.query.status || 'all').trim();
    const rawService = String(req.query.service || 'all').trim();
    const statusFilter: AbuseReportStatus | 'all' =
      rawStatus === 'all' ? 'all' : isValidReportStatus(rawStatus) ? rawStatus : 'all';
    const serviceFilter: AbuseReportService | 'all' =
      rawService === 'all' ? 'all' : isValidReportService(rawService) ? rawService : 'all';

    const allItems = Array.from(localAbuseReports.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const items = allItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (serviceFilter !== 'all' && item.service !== serviceFilter) return false;
      return true;
    });

    res.json({
      ok: true,
      items,
      counts: computeAbuseReportCounts(allItems),
    });
  });

  app.patch('/api/admin/reports/:id', async (req, res) => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    if (!isVerifiedAdminAuth(auth, process.env.ADMIN_OWNER_EMAIL)) {
      res
        .status(403)
        .json({ ok: false, error: 'Akses ditolak. Endpoint moderasi khusus akun Admin VZ.' });
      return;
    }

    const reportId = String(req.params.id || '').trim();
    const existing = localAbuseReports.get(reportId);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Laporan tidak ditemukan.' });
      return;
    }

    let nextStatus: AbuseReportStatus | undefined;
    if (typeof req.body?.status === 'string' && req.body.status.trim()) {
      const trimmedStatus = req.body.status.trim();
      if (!isValidReportStatus(trimmedStatus)) {
        res.status(400).json({ ok: false, error: 'Status moderasi tidak valid.' });
        return;
      }
      nextStatus = trimmedStatus;
    }

    let shortlinkDisabled = false;
    if (req.body?.action === 'disable_shortlink' && existing.service === 'vz_links_shortlink') {
      const slug = sanitizeShortlinkSlugInput(existing.targetValue);
      if (slug) {
        if (localShortlinks.has(slug)) {
          localShortlinks.delete(slug);
          shortlinkDisabled = true;
        }
        recordLocalRetiredSlug(slug, null, 'admin_takedown');
      }
      if (!nextStatus) nextStatus = 'resolved';
    }

    const defaultNote =
      req.body?.action === 'disable_shortlink' && !req.body?.adminNote
        ? `Shortlink imy.li/${existing.targetValue} dinonaktifkan oleh Admin.`
        : req.body?.adminNote;

    const updated: AbuseReportRecord = {
      ...existing,
      status: nextStatus ?? existing.status,
      adminNote:
        typeof defaultNote === 'string'
          ? stripHeaderInjection(defaultNote, 400)
          : existing.adminNote,
      updatedAt: new Date().toISOString(),
    };
    localAbuseReports.set(reportId, updated);

    res.json({ ok: true, report: updated, shortlinkDisabled });
  });

  const sendLocalShortlinkNotFound = (res: express.Response, displayPath: string) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.status(404).send(buildShortlinkNotFoundHtml(displayPath, 'imy.li'));
  };

  app.get('/s/:slug', (req, res) => {
    const rawSlug = String(req.params.slug || '');
    const slug = validateRedirectShortlinkSlug(rawSlug);
    const record = slug ? localShortlinks.get(slug) : undefined;
    if (record) {
      const safeTarget = sanitizeExternalUrl(record.targetUrl, {
        allowMailto: false,
        blockPrivateHosts: true,
      });
      if (safeTarget) {
        const visitor = classifyRedirectVisitor({
          userAgent: req.get('user-agent'),
          purpose: req.get('purpose'),
          secPurpose: req.get('sec-purpose'),
          xPurpose: req.get('x-purpose'),
          xMoz: req.get('x-moz'),
        });
        if (!visitor.isBot) {
          record.clicks += 1;
          record.lastClickedAt = new Date().toISOString();
        }
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.redirect(302, safeTarget);
        return;
      }
    }
    sendLocalShortlinkNotFound(res, `s/${rawSlug}`);
  });

  app.get('/:slug', (req, res, next) => {
    const candidate = extractRootShortlinkSlug(req.path);
    if (!candidate) {
      next();
      return;
    }
    const slug = validateRedirectShortlinkSlug(candidate);
    const record = slug ? localShortlinks.get(slug) : undefined;
    if (record) {
      const safeTarget = sanitizeExternalUrl(record.targetUrl, {
        allowMailto: false,
        blockPrivateHosts: true,
      });
      if (safeTarget) {
        const visitor = classifyRedirectVisitor({
          userAgent: req.get('user-agent'),
          purpose: req.get('purpose'),
          secPurpose: req.get('sec-purpose'),
          xPurpose: req.get('x-purpose'),
          xMoz: req.get('x-moz'),
        });
        if (!visitor.isBot) {
          record.clicks += 1;
          record.lastClickedAt = new Date().toISOString();
        }
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.redirect(302, safeTarget);
        return;
      }
    }
    const host = String(req.hostname || '').toLowerCase();
    if (host === 'imy.li' || host === 'www.imy.li') {
      sendLocalShortlinkNotFound(res, candidate);
      return;
    }
    next();
  });

  // Dynamic Host-Aware SEO & AI Crawler Discovery Routes (parity with Cloudflare Worker)
  app.get('/robots.txt', (req, res) => {
    const host = String(req.hostname || 'mail.vz.gay').toLowerCase();
    const isBioSub =
      host.endsWith('.imy.li') && host !== 'www.imy.li' && host !== 'mail.imy.li';
    let bioMode = undefined;
    if (isBioSub) {
      const bioUser = sanitizeHandle(host.slice(0, -'.imy.li'.length));
      const ws = localBioWorkspaces.get(bioUser);
      bioMode =
        ws && ws.configured && !ws.isDeactivated
          ? sanitizeBioIndexingMode(ws.indexingMode)
          : ('none' as const);
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(buildHostRobotsTxt(host, bioMode));
  });

  app.get('/sitemap.xml', (req, res) => {
    const host = String(req.hostname || 'mail.vz.gay').toLowerCase();
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(buildHostSitemapXml(host));
  });

  app.get('/llms.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(buildLlmsTxt());
  });

  app.get('/llms-full.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(buildLlmsFullTxt());
  });

  // Return JSON 404 for unknown API paths instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Endpoint API tidak ditemukan.' });
  });

  const distPath = path.join(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');

  const isDevLifecycle = process.env.npm_lifecycle_event === 'dev';

  const isProduction =
    !isDevLifecycle &&
    (process.env.NODE_ENV === 'production' ||
      Boolean(process.env.K_SERVICE) ||
      Boolean(process.env.CLOUD_RUN_JOB) ||
      process.env.npm_lifecycle_event === 'start' ||
      (process.env.NODE_ENV !== 'development' && fs.existsSync(distIndexPath)));

  let viteServer: Awaited<ReturnType<typeof import('vite')['createServer']>> | null = null;

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    app.use(express.static(distPath, { maxAge: '1d' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('Build output not found. Run npm run build.');
        return;
      }
      res.sendFile(distIndexPath);
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `VZ Mail & VZ Links 2-in-1 Edge Server running on http://0.0.0.0:${PORT} (mode=${isProduction ? 'production' : 'development'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down server gracefully...`);
    const finish = () => {
      if (viteServer) {
        void viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    };
    server.close(finish);
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
