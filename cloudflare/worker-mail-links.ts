/// <reference types="@cloudflare/workers-types" />

// VZ Mail (mail.vz.gay) + VZ Links (links.vz.gay & *.imy.li)
// 2-in-1 Production Cloudflare Worker (`vzmail`):
//
// 1. HTTP Multi-Domain Fetch Router:
//    - GET /api/health               -> Worker health, bound capabilities & version telemetry
//    - GET /api/mail/queue           -> Pull pending ephemeral packets (parallel KV reads)
//    - POST /api/mail/ack            -> Pop-and-Purge immediate KV deletion + purge receipt
//    - POST /api/mail/send           -> Outbound Cloudflare Email Sending (`env.SEND_EMAIL`) + daily quota
//    - POST /api/mail/simulate-inbound -> Ephemeral inbound routing & alias test endpoint
//    - POST /api/mail/seed-transit   -> Seeds initial onboarding transit packet for a handle
//    - GET|POST|DELETE /api/links/*  -> Optional KV-backed shortlink & bio synchronization
//    - GET /*/s/$SLUG                -> Validated HTTP 301 shortlink redirector (`LINKS_KV`)
//    - GET https://$USER.imy.li/*    -> Curated PSL-safe static Link-in-Bio (zero Set-Cookie, strict CSP)
//    - Fallback                      -> Static Vite SPA assets (`env.ASSETS`) with hardened security headers
//
// 2. Inbound Cloudflare Email Routing Handler (`email(message, env, ctx)`):
//    - Canonicalizes Gmail-style `.` and `+` aliases (`fa.dhil+tag@imy.li` -> `fadhil@imy.li`)
//    - Streams & bounds raw MIME input to protect Worker 128 MB memory limit
//    - Stores packet in ephemeral `MAIL_TRANSIT_KV` with 72h auto-TTL (Zero permanent server mailbox)
//
// Design Guarantees:
// - Zero module-level mutable request state (100% isolate-safe across requests)
// - Constant-time Bearer auth check when optional `RELAY_AUTH_TOKEN` secret is set
// - Structured JSON logging for Cloudflare Workers Logs & Traces

import {
  DEFAULT_SUPPORTED_DOMAINS,
  resolveCanonicalEmail,
  sanitizeHandle,
} from '../src/utils/mailIdentity.ts';
import {
  resolveWorkerEcosystemAuth0ClientIds,
  runWorkerAuthMiddleware,
} from '../src/utils/workerAuthMiddleware.ts';
import {
  generateSecureId,
  isValidEmailAddress,
  sanitizeDisplayName,
  sanitizeExternalUrl,
  sanitizeSlug,
  stripHeaderInjection,
} from '../src/utils/mailSecurity.ts';
import {
  buildOutboundEmailPayload,
  isAllowedVikingPartUrl,
  isAllowedVikingServerUrl,
  normalizeOutboundEmailFormat,
  sanitizeExternalLinksArray,
  type MailExternalLink,
  type OutboundEmailFormat,
} from '../src/utils/mailExternalLinks.ts';
import {
  htmlToPlainText,
  sanitizeEmailHtml,
} from '../src/utils/emailHtmlEngine.ts';
import {
  AVATAR_MAX_BYTES,
  AVATAR_RAW_UPLOAD_MAX_BYTES,
  BIO_DELETE_COOLDOWN_MS,
  BIO_DELETE_COOLDOWN_SECONDS,
  MAIL_ATTACHMENT_MAX_COUNT,
  MAIL_ATTACHMENT_MAX_TOTAL_BYTES,
  MAIL_ATTACHMENT_TTL_MS,
  RECYCLE_BIN_RETENTION_MS,
  RECYCLE_BIN_TTL_SECONDS,
  buildShortlinkDisplayUrl,
  buildShortlinkFullUrl,
  buildShortlinkNotFoundHtml,
  canReclaimRetiredSlug,
  detectRawImageMime,
  detectValidatedAvatarMime,
  extractRootShortlinkSlug,
  generateShortlinkCode,
  getDefaultQrDesignForTheme,
  isValidBioThemeId,
  isValidButtonStyle,
  resolveShortlinkPathMode,
  sanitizeBioAvatarUrl,
  sanitizeBioIndexingMode,
  sanitizeBioQrDesign,
  sanitizeBioWorkspaceInput,
  sanitizePageSlug,
  sanitizeShortlinkSlugInput,
  sanitizeSocialsMap,
  type BioDeleteCooldownInfo,
  type BioIndexingMode,
  type BioLinkItem,
  type BioPageRecord,
  type BioQrDesignConfig,
  type BioWorkspaceData,
  type RecycleBinItemType,
  type RecycleBinRecord,
  type RetiredShortlinkReason,
  type RetiredShortlinkRecord,
  type ShortlinkPathMode,
  type ShortlinkRecord,
} from '../src/utils/linksModel.ts';
import { checkReservedUsername } from '../src/utils/reservedUsernames.ts';
import { verifyDomainAtEdge } from '../src/utils/domainVerify.ts';
import {
  buildHostRobotsTxt,
  buildHostSitemapXml,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildServiceSeoMeta,
  type SeoMetadataPayload,
  type SeoRouteKind,
} from '../src/utils/seoConfig.ts';
import {
  constantTimeSecretMatch,
  isLocalDevHostname,
  isSameOriginMutationRequest,
  isVerifiedAdminAuth,
  normalizeOidcDomain,
  sha256Hex,
  type ServiceBindingFetcher,
  type VerifiedAuth0Identity,
} from '../src/utils/auth0JwtVerify.ts';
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
  callVzAccountsSecurityOverview,
  computePkceChallengeS256,
  exchangeVzAuthorizationCode,
  extractInternalRpcIdentity,
  generateRandomBase64Url,
  readSessionTokenFromCookieHeader,
  sanitizeReturnToPath,
  type EcosystemUserSummaryPayload,
  type VzPkceTransaction,
  type VzStoredSession,
} from '../src/utils/vzOidcSession.ts';
import {
  buildVzEcosystemCorsHeaders,
  resolveTurnstileSecretKey,
  verifyShortlinkAntiBotGuard,
} from '../src/utils/turnstileVerify.ts';
import {
  MAX_BLOCKLIST_RULES_PER_USER,
  MAX_REPORT_DETAILS_CHARS,
  computeAbuseReportCounts,
  doesSenderMatchBlockRule,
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
  type AbuseReportTargetType,
  type BlockMatchType,
  type MailBlockRule,
} from '../src/utils/blockReportModel.ts';
import {
  SAFE_BROWSING_CACHE_TTL_SECONDS,
  classifyRedirectVisitor,
  evaluateShortlinkTargetSafety,
  validateCustomShortlinkSlug,
  validateRedirectShortlinkSlug,
  type SafeBrowsingCacheEntry,
  type ShortlinkTargetSafetyResult,
  type VisitorClickCategory,
} from '../src/utils/shortlinkGuard.ts';

export interface CloudflareImagesTransformResult {
  response(): Response;
}

export interface CloudflareImagesTransformer {
  transform(options: {
    width?: number;
    height?: number;
    fit?: 'scale-down' | 'contain' | 'cover' | 'crop' | 'pad';
  }): CloudflareImagesTransformer;
  output(options: {
    format: 'image/avif' | 'image/webp' | 'image/jpeg' | 'image/png';
    quality?: number;
  }): Promise<CloudflareImagesTransformResult>;
}

export interface CloudflareImagesBinding {
  input(stream: ReadableStream<Uint8Array>): CloudflareImagesTransformer;
}

export interface CloudflareSendEmailMessage {
  from: string | { email: string; name?: string };
  to: string | string[] | { email: string; name?: string }[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string | { email: string; name?: string };
  headers?: Record<string, string>;
}

export interface SendEmailBinding {
  send(message: CloudflareSendEmailMessage): Promise<unknown>;
}

export interface CloudflareAnalyticsEngineDataset {
  writeDataPoint(event?: {
    blobs?: string[];
    doubles?: number[];
    indexes?: string[];
  }): void;
}

export interface WorkerEnv {
  ASSETS?: Fetcher;
  VZACCOUNTS?: ServiceBindingFetcher;
  MAIL_TRANSIT_KV?: KVNamespace;
  LINKS_KV?: KVNamespace;
  LINKS_DB?: D1Database;
  LINKS_MEDIA_R2?: R2Bucket;
  LINKS_ANALYTICS?: CloudflareAnalyticsEngineDataset;
  IMAGES?: CloudflareImagesBinding;
  SEND_EMAIL?: SendEmailBinding;
  APP_DOMAIN?: string;
  LINKS_DOMAIN?: string;
  PRIMARY_MAIL_DOMAIN?: string;
  VZ_OIDC_ISSUER?: string;
  VZ_OIDC_CLIENT_ID?: string;
  VZ_ECOSYSTEM_CLIENT_IDS?: string;
  INTERNAL_RPC_SECRET?: string;
  AUTH0_DOMAIN?: string;
  AUTH0_MAIL_CLIENT_ID?: string;
  AUTH0_LINKS_CLIENT_ID?: string;
  AUTH0_ECOSYSTEM_CLIENT_IDS?: string;
  ALLOW_LOCAL_DEV_AUTH?: string;
  ACCOUNT_DASHBOARD_URL?: string;
  SPONSOR_DOMAIN?: string;
  DAILY_OUTBOUND_LIMIT?: string;
  RELAY_AUTH_TOKEN?: string;
  OUTBOUND_PROVIDER?: string;
  CPANEL_RELAY_URL?: string;
  CPANEL_RELAY_SECRET?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
  SAFE_BROWSING_API_KEY?: string;
  VZ_ECOSYSTEM_API_KEY?: string;
  VZ_ECOSYSTEM_API_KEYS?: string;
  VZ_ECOSYSTEM_ALLOWED_ORIGINS?: string;
  ADMIN_OWNER_EMAIL?: string;
}

type OutboundProviderId = 'cpanel_relay' | 'resend' | 'brevo' | 'cloudflare' | 'none';
type BrevoKeyFormatStatus =
  | 'v3_ready'
  | 'mcp_base64_extracted'
  | 'mcp_token_warning'
  | 'missing';

interface OutboundAttachmentBinary {
  filename: string;
  mimeType: string;
  contentBase64: string;
  sizeBytes: number;
}

interface OutboundDispatchPayload {
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  text: string;
  html?: string;
  format: OutboundEmailFormat;
  rfcMessageId: string;
  attachments?: OutboundAttachmentBinary[];
}

function inspectBrevoApiKey(raw?: string): {
  apiKey: string | null;
  keyFormat: BrevoKeyFormatStatus;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { apiKey: null, keyFormat: 'missing' };
  }
  if (trimmed.startsWith('xkeysib-')) {
    return { apiKey: trimmed, keyFormat: 'v3_ready' };
  }
  // Brevo MCP tokens are frequently Base64-encoded JSON (`eyJ...==`). Try extracting embedded xkeysib- key safely.
  if (trimmed.startsWith('eyJ') || trimmed.endsWith('=')) {
    try {
      const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = atob(normalized);
      const parsed = JSON.parse(decoded) as Record<string, unknown>;
      const candidateKeys = [
        parsed?.api_key,
        parsed?.apiKey,
        parsed?.key,
        parsed?.v3_api_key,
      ];
      for (const candidate of candidateKeys) {
        if (typeof candidate === 'string' && candidate.trim().startsWith('xkeysib-')) {
          return {
            apiKey: candidate.trim(),
            keyFormat: 'mcp_base64_extracted',
          };
        }
      }
      return { apiKey: trimmed, keyFormat: 'mcp_token_warning' };
    } catch {
      return { apiKey: trimmed, keyFormat: 'mcp_token_warning' };
    }
  }
  return { apiKey: trimmed, keyFormat: 'v3_ready' };
}

function getOutboundCapabilities(env: WorkerEnv) {
  const safeRelayUrl = env.CPANEL_RELAY_URL
    ? sanitizeExternalUrl(env.CPANEL_RELAY_URL.trim(), {
        allowMailto: false,
        blockPrivateHosts: true,
      })
    : null;
  const cpanelRelay = Boolean(
    safeRelayUrl &&
      safeRelayUrl.startsWith('https://') &&
      env.CPANEL_RELAY_SECRET &&
      env.CPANEL_RELAY_SECRET.trim().length >= 16
  );
  const resend = Boolean(env.RESEND_API_KEY && env.RESEND_API_KEY.trim().length > 0);
  const brevoInfo = inspectBrevoApiKey(env.BREVO_API_KEY);
  const brevo = Boolean(brevoInfo.apiKey);
  const cloudflare = Boolean(env.SEND_EMAIL);

  return {
    safeRelayUrl,
    cpanelRelay,
    resend,
    brevo,
    brevoKeyFormat: brevoInfo.keyFormat,
    brevoResolvedKey: brevoInfo.apiKey,
    cloudflare,
  };
}

function resolveOutboundProvider(env: WorkerEnv): OutboundProviderId {
  const mode = (env.OUTBOUND_PROVIDER || 'auto').trim().toLowerCase();
  const caps = getOutboundCapabilities(env);

  if (mode === 'cpanel_relay') return caps.cpanelRelay ? 'cpanel_relay' : 'none';
  if (mode === 'resend') return caps.resend ? 'resend' : 'none';
  if (mode === 'brevo') return caps.brevo ? 'brevo' : 'none';
  if (mode === 'cloudflare') return caps.cloudflare ? 'cloudflare' : 'none';

  // Default "auto" priority chain: cPanel/WHM ($0) -> Resend ($0) -> Brevo ($0) -> Cloudflare SEND_EMAIL
  if (caps.cpanelRelay) return 'cpanel_relay';
  if (caps.resend) return 'resend';
  if (caps.brevo) return 'brevo';
  if (caps.cloudflare) return 'cloudflare';
  return 'none';
}

async function dispatchOutboundEmail(
  provider: OutboundProviderId,
  env: WorkerEnv,
  payload: OutboundDispatchPayload
): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
  const caps = getOutboundCapabilities(env);

  if (provider === 'cpanel_relay') {
    if (!caps.safeRelayUrl || !caps.safeRelayUrl.startsWith('https://') || !env.CPANEL_RELAY_SECRET) {
      return {
        ok: false,
        error:
          'Konfigurasi cPanel Relay belum valid. Pastikan CPANEL_RELAY_URL menggunakan HTTPS publik dan CPANEL_RELAY_SECRET (min 16 karakter) sudah diset via wrangler secret put.',
      };
    }

    const res = await fetch(caps.safeRelayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.CPANEL_RELAY_SECRET.trim()}`,
        'X-VZ-Relay-Origin': 'cloudflare-worker',
      },
      body: JSON.stringify({
        action: 'send',
        fromEmail: payload.fromEmail,
        fromName: payload.fromName,
        toEmail: payload.toEmail,
        subject: payload.subject,
        text: payload.text,
        ...(payload.html ? { html: payload.html } : {}),
        format: payload.format,
        messageId: payload.rfcMessageId,
        ...(payload.attachments && payload.attachments.length > 0
          ? {
              attachments: payload.attachments.map((att) => ({
                filename: att.filename,
                mimeType: att.mimeType,
                contentBase64: att.contentBase64,
                sizeBytes: att.sizeBytes,
              })),
            }
          : {}),
      }),
    });

    const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error:
          data?.error ||
          `Relay cPanel menolak permintaan pengiriman (HTTP ${res.status}). Periksa token rahasia dan status Remote Mail Exchanger di cPanel.`,
      };
    }

    return {
      ok: true,
      label: 'cPanel/WHM Outbound Relay (Zero-Storage Exim + DKIM)',
    };
  }

  if (provider === 'resend') {
    const resendPayload: Record<string, unknown> = {
      from: `${payload.fromName} <${payload.fromEmail}>`,
      to: [payload.toEmail],
      subject: payload.subject,
      text: payload.text,
      headers: {
        'Message-ID': payload.rfcMessageId,
      },
    };
    if (payload.html) {
      resendPayload.html = payload.html;
    }
    if (payload.attachments && payload.attachments.length > 0) {
      resendPayload.attachments = payload.attachments.map((att) => ({
        filename: att.filename,
        content: att.contentBase64,
      }));
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
      },
      body: JSON.stringify(resendPayload),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
      return {
        ok: false,
        error:
          errBody?.message ||
          `Pengiriman via Resend API gagal (HTTP ${res.status}). Pastikan domain imy.li sudah terverifikasi di Resend.`,
      };
    }

    return { ok: true, label: 'Resend Transactional API' };
  }

  if (provider === 'brevo') {
    const resolvedBrevoKey = caps.brevoResolvedKey || env.BREVO_API_KEY!.trim();
    const brevoBody: Record<string, unknown> = {
      sender: {
        name: payload.fromName,
        email: payload.fromEmail,
      },
      to: [{ email: payload.toEmail }],
      subject: payload.subject,
      textContent: payload.text,
      headers: {
        'Message-ID': payload.rfcMessageId,
      },
    };
    if (payload.html) {
      brevoBody.htmlContent = payload.html;
    }
    if (payload.attachments && payload.attachments.length > 0) {
      brevoBody.attachment = payload.attachments.map((att) => ({
        name: att.filename,
        content: att.contentBase64,
      }));
    }

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': resolvedBrevoKey,
      },
      body: JSON.stringify(brevoBody),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        message?: string;
        code?: string;
      } | null;
      const rawMsg = errBody?.message || '';
      if (
        (res.status === 401 || res.status === 403) &&
        caps.brevoKeyFormat === 'mcp_token_warning'
      ) {
        return {
          ok: false,
          error: `Brevo menolak autentikasi (HTTP ${res.status}): secret BREVO_API_KEY terdeteksi bertipe token MCP (bukan API key v3 standar xkeysib-...). Buat kunci API v3 baru di Brevo -> Settings -> SMTP & API -> API keys (tanpa opsi MCP) lalu perbarui secret BREVO_API_KEY di Cloudflare Workers.`,
        };
      }
      return {
        ok: false,
        error: rawMsg
          ? `Brevo API menolak pengiriman (HTTP ${res.status}): ${rawMsg}`
          : `Pengiriman via Brevo API gagal (HTTP ${res.status}). Pastikan kunci BREVO_API_KEY (xkeysib-...) valid dan domain pengirim imy.li sudah terverifikasi di Brevo.`,
      };
    }

    return { ok: true, label: 'Brevo Transactional API' };
  }

  if (provider === 'cloudflare' && env.SEND_EMAIL) {
    if (payload.attachments && payload.attachments.length > 0) {
      return {
        ok: false,
        error:
          'Provider Cloudflare SEND_EMAIL tidak mendukung pengiriman lampiran biner secara langsung. Gunakan Brevo, Resend, cPanel Relay, atau tautan VZ Files untuk mengirim file.',
      };
    }
    await env.SEND_EMAIL.send({
      from: {
        email: payload.fromEmail,
        name: payload.fromName,
      },
      to: payload.toEmail,
      subject: payload.subject,
      text: payload.text,
      ...(payload.html ? { html: payload.html } : {}),
      headers: {
        'Message-ID': payload.rfcMessageId,
      },
    });
    return {
      ok: true,
      label: 'Cloudflare Email Sending Worker (SEND_EMAIL binding)',
    };
  }

  return {
    ok: false,
    error: 'Belum ada provider email keluar yang aktif.',
  };
}

export interface EphemeralPacketAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  ephemeralId: string;
  ephemeralOwner: string;
  expiresAt: string;
}

export interface EphemeralMailPacket {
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

const TRANSIT_TTL_SECONDS = 72 * 3600;
const QUOTA_TTL_SECONDS = 36 * 3600;
const WORKER_CPU_LIMIT_MS = 30_000; // Cloudflare Workers Paid 30s CPU ceiling
const MAX_JSON_BODY_BYTES = 1024 * 1024; // 1 MB API JSON headroom for 512 KB email body + metadata/escaping
const MAX_EMAIL_BODY_CHARS = 512 * 1024; // 512 KB stored text cap per transit packet
const MAX_RAW_EMAIL_SCAN_BYTES = 1024 * 1024; // 1 MB minimum MIME stream scan headroom
const MAX_INBOUND_REJECT_BYTES = 10 * 1024 * 1024; // Reject >10 MB raw inbound messages cleanly
const MAX_PACKETS_PER_PULL = 50;

// Cloudflare Edge Cache (`caches.default`) + bounded in-isolate hot cache
// with positive (300s) + negative 404 (60s) caching and instant invalidation on mutations.
const SHORTLINK_EDGE_CACHE_TTL_SECONDS = 300;
const SHORTLINK_NEGATIVE_EDGE_CACHE_TTL_SECONDS = 60;
const SHORTLINK_ISOLATE_CACHE_TTL_MS = 15_000;
const SHORTLINK_ISOLATE_CACHE_MAX_ENTRIES = 1000;
const SHORTLINK_KV_READ_CACHE_TTL_SECONDS = 3600;
const BIO_EDGE_CACHE_TTL_SECONDS = 60;
const BIO_ISOLATE_CACHE_TTL_MS = 10_000;
const BIO_ISOLATE_CACHE_MAX_ENTRIES = 200;
const CRON_R2_EPHEMERAL_MAX_SCAN = 500;

interface IsolateCacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

type ShortlinkCacheEnvelope =
  | { found: true; record: ShortlinkRecord }
  | { found: false };

const shortlinkIsolateCache = new Map<string, IsolateCacheEntry<ShortlinkCacheEnvelope>>();
const bioIsolateCache = new Map<string, IsolateCacheEntry<BioWorkspaceData>>();

function getDefaultEdgeCache(): Cache | null {
  try {
    const storage = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return storage?.default ?? null;
  } catch {
    return null;
  }
}

function setBoundedIsolateCache<T>(
  map: Map<string, IsolateCacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
  maxEntries: number
): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (typeof oldestKey === 'string') {
      map.delete(oldestKey);
    }
  }
  map.set(key, { value, expiresAtMs: Date.now() + ttlMs });
}

function getBoundedIsolateCache<T>(
  map: Map<string, IsolateCacheEntry<T>>,
  key: string
): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function buildShortlinkEdgeCacheUrl(slug: string): string {
  return `https://edge-cache.vz.internal/v2/shortlink/${encodeURIComponent(slug)}`;
}

function buildSafeBrowsingEdgeCacheUrl(urlHashHex: string): string {
  return `https://edge-cache.vz.internal/v1/safe-browsing/${encodeURIComponent(urlHashHex)}`;
}

function buildBioEdgeCacheUrl(username: string): string {
  return `https://edge-cache.vz.internal/v1/bio/${encodeURIComponent(username)}`;
}

async function readEdgeCacheJson<T>(cacheUrl: string): Promise<T | null> {
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return null;
  try {
    const matched = await edgeCache.match(new Request(cacheUrl, { method: 'GET' }));
    if (!matched || !matched.ok) return null;
    return (await matched.json()) as T;
  } catch {
    return null;
  }
}

function writeEdgeCacheJson(
  cacheUrl: string,
  payload: unknown,
  ttlSeconds: number,
  ctx?: ExecutionContext
): void {
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;
  const putTask = edgeCache
    .put(
      new Request(cacheUrl, { method: 'GET' }),
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${ttlSeconds}`,
        },
      })
    )
    .catch(() => {
      // Non-fatal edge cache write failure
    });
  if (ctx) {
    ctx.waitUntil(putTask);
  }
}

async function invalidateShortlinkEdgeCache(slug: string): Promise<void> {
  if (!slug) return;
  shortlinkIsolateCache.delete(slug);
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;
  try {
    await edgeCache.delete(new Request(buildShortlinkEdgeCacheUrl(slug), { method: 'GET' }));
  } catch {
    // Non-fatal edge cache delete failure
  }
}

async function invalidateBioEdgeCache(username: string): Promise<void> {
  if (!username) return;
  bioIsolateCache.delete(username);
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;
  try {
    await edgeCache.delete(new Request(buildBioEdgeCacheUrl(username), { method: 'GET' }));
  } catch {
    // Non-fatal edge cache delete failure
  }
}

async function runWorkerShortlinkTargetSafety(
  env: WorkerEnv,
  rawTarget: string,
  ctx?: ExecutionContext
): Promise<ShortlinkTargetSafetyResult> {
  return evaluateShortlinkTargetSafety(rawTarget, {
    primaryDomain: (env.PRIMARY_MAIL_DOMAIN || 'imy.li').trim().toLowerCase() || 'imy.li',
    linksDomain: (env.LINKS_DOMAIN || 'links.vz.gay').trim().toLowerCase() || 'links.vz.gay',
    safeBrowsingApiKey: (env.SAFE_BROWSING_API_KEY || '').trim(),
    readSafeBrowsingCache: async (hashKey) =>
      readEdgeCacheJson<SafeBrowsingCacheEntry>(buildSafeBrowsingEdgeCacheUrl(hashKey)),
    writeSafeBrowsingCache: (hashKey, verdict) => {
      writeEdgeCacheJson(
        buildSafeBrowsingEdgeCacheUrl(hashKey),
        verdict,
        SAFE_BROWSING_CACHE_TTL_SECONDS,
        ctx
      );
    },
    onSafeBrowsingError: (reason) => {
      logInfo('safe_browsing_check_fallback', { reason });
    },
  });
}

function buildAppCsp(auth0Domain?: string): string {
  const authOrigins = new Set<string>([
    'https://accounts.vz.gay',
  ]);
  const cleaned = (auth0Domain || '').trim().toLowerCase();
  if (cleaned && /^[a-z0-9.-]+$/.test(cleaned)) {
    authOrigins.add(`https://${cleaned}`);
  }
  const authList = Array.from(authOrigins).join(' ');

  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${authList} https://challenges.cloudflare.com https://*.vikingfile.com https://*.io.cloud.ovh.net`,
    `frame-src 'self' ${authList} https://challenges.cloudflare.com`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

const BIO_STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

function logInfo(event: string, data: Record<string, unknown>): void {
  console.log(JSON.stringify({ level: 'info', event, ...data }));
}

function logError(event: string, error: unknown, data: Record<string, unknown> = {}): void {
  console.error(
    JSON.stringify({
      level: 'error',
      event,
      error: error instanceof Error ? error.message : String(error),
      ...data,
    })
  );
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-VZ-Zero-Retention': 'EPHEMERAL_POP_AND_PURGE',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(body), { status, headers });
}

function attachCorsHeaders(
  response: Response,
  corsHeaders: Record<string, string>
): Response {
  const keys = Object.keys(corsHeaders);
  if (keys.length === 0) return response;
  const headers = new Headers(response.headers);
  for (const key of keys) {
    headers.set(key, corsHeaders[key]);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function checkShortlinkOriginBurstLimit(
  env: WorkerEnv,
  clientIp: string
): Promise<boolean> {
  if (!env.LINKS_KV) return true;
  const ip = (clientIp || 'unknown').trim().slice(0, 64);
  const minuteBucket = Math.floor(Date.now() / 60000);
  const key = `rl:shortlink-origin:${ip}:${minuteBucket}`;
  try {
    const raw = await env.LINKS_KV.get(key);
    const count = raw ? Number.parseInt(raw, 10) || 0 : 0;
    if (count >= 60) {
      return false;
    }
    await env.LINKS_KV.put(key, String(count + 1), { expirationTtl: 120 });
    return true;
  } catch {
    return true;
  }
}

function applyHtmlSecurityHeaders(
  response: Response,
  options: { isBioSubdomain?: boolean; isHttps?: boolean; auth0Domain?: string } = {}
): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  if (options.isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  const contentType = headers.get('Content-Type') || '';
  if (contentType.includes('text/html')) {
    headers.set(
      'Content-Security-Policy',
      options.isBioSubdomain ? BIO_STRICT_CSP : buildAppCsp(options.auth0Domain)
    );
    headers.set('Cache-Control', 'no-cache, must-revalidate');
  }

  if (options.isBioSubdomain) {
    headers.delete('Set-Cookie');
    headers.set('X-VZ-PSL-Isolation', 'static-curated-zero-cookie');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function resolveSeoRouteKind(host: string, url: URL): SeoRouteKind {
  const pathname = url.pathname.toLowerCase();
  const hostMode = (url.searchParams.get('host_mode') || '').toLowerCase();

  if (pathname === '/changelog' || pathname.startsWith('/changelog/')) {
    return 'changelog';
  }
  if (pathname === '/terms' || pathname.startsWith('/terms/')) {
    return 'terms';
  }
  if (pathname === '/privacy' || pathname.startsWith('/privacy/')) {
    return 'privacy';
  }
  if (
    hostMode === 'bio' ||
    (host.endsWith('.imy.li') && host !== 'www.imy.li' && host !== 'mail.imy.li')
  ) {
    return 'bio_public';
  }
  if (
    host === 'imy.li' ||
    host === 'www.imy.li' ||
    pathname === '/s' ||
    pathname.startsWith('/s/') ||
    hostMode === 'shortlinks'
  ) {
    return 'shortlinks';
  }
  if (host === 'links.vz.gay' || hostMode === 'links' || pathname.startsWith('/links')) {
    return 'links.vz.gay';
  }
  if (hostMode === 'worker') {
    return 'worker_console';
  }
  return 'mail.vz.gay';
}

/**
 * Rewrites HTML <head> SEO tags, OpenGraph/Twitter tags, canonical URL, and Schema.org JSON-LD
 * directly at the Cloudflare edge using HTMLRewriter, and attaches X-Robots-Tag.
 */
function rewriteHtmlSeo(response: Response, meta: SeoMetadataPayload): Response {
  const contentType = response.headers.get('Content-Type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', meta.xRobotsTag);

  const safeJsonLd = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');

  const metaNameMap: Record<string, string> = {
    description: meta.description,
    robots: meta.robotsMeta,
    'twitter:title': meta.twitterTitle,
    'twitter:description': meta.twitterDescription,
    'twitter:image': meta.ogImage,
  };

  const metaPropMap: Record<string, string> = {
    'og:type': meta.ogType,
    'og:site_name': meta.ogSiteName,
    'og:url': meta.canonicalUrl,
    'og:title': meta.title,
    'og:description': meta.description,
    'og:image': meta.ogImage,
    'og:image:alt': meta.ogImageAlt,
  };

  const withHeaders = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  if (typeof HTMLRewriter === 'undefined') {
    return withHeaders;
  }

  return new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(meta.title);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute('href', meta.canonicalUrl);
      },
    })
    .on('meta[name]', {
      element(el) {
        const name = (el.getAttribute('name') || '').toLowerCase();
        if (name in metaNameMap) {
          el.setAttribute('content', metaNameMap[name]);
        }
      },
    })
    .on('meta[property]', {
      element(el) {
        const prop = (el.getAttribute('property') || '').toLowerCase();
        if (prop in metaPropMap) {
          el.setAttribute('content', metaPropMap[prop]);
        }
      },
    })
    .on('script#vz-jsonld', {
      element(el) {
        el.setInnerContent(safeJsonLd, { html: true });
      },
    })
    .transform(withHeaders);
}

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

function getSafeAttachmentDownloadMime(rawMime: string | undefined): string {
  const clean = (rawMime || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (!clean || UNSAFE_INLINE_ATTACHMENT_MIMES.has(clean)) {
    return 'application/octet-stream';
  }
  return clean;
}



/**
 * Reads and parses a bounded JSON request body to prevent memory DoS.
 */
async function readBoundedJson<T>(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413, error: 'Payload terlalu besar (maks 256 KB).' };
  }

  if (!request.body) {
    return { ok: false, status: 400, error: 'Body JSON diperlukan.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return { ok: false, status: 413, error: 'Payload terlalu besar (maks 256 KB).' };
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder().decode(merged);
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: 'Format JSON tidak valid.' };
  }
}

/**
 * Streams a bounded prefix from `message.raw` so multi-megabyte attachments never
 * exhaust the 128 MB Cloudflare Worker isolate memory limit.
 */
async function readBoundedStreamText(
  stream: ReadableStream<Uint8Array>,
  maxBytes = MAX_RAW_EMAIL_SCAN_BYTES
): Promise<{ text: string; truncated: boolean }> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      const remaining = maxBytes - total;
      if (value.byteLength >= remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        truncated = true;
        await reader.cancel();
        break;
      }

      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(merged),
    truncated,
  };
}

function decodeQuotedPrintableText(raw: string): string {
  const unfolded = raw.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i += 1) {
    if (
      unfolded[i] === '=' &&
      i + 2 < unfolded.length &&
      /^[0-9a-fA-F]{2}$/.test(unfolded.slice(i + 1, i + 3))
    ) {
      bytes.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = unfolded.charCodeAt(i);
      if (code < 128) {
        bytes.push(code);
      } else {
        const utf8 = new TextEncoder().encode(unfolded[i]);
        for (const b of utf8) bytes.push(b);
      }
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeMimeTextPart(headers: string, body: string): string {
  const isBase64 = /content-transfer-encoding:\s*base64/i.test(headers);
  const isQp = /content-transfer-encoding:\s*quoted-printable/i.test(headers);
  if (isBase64) {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(
        base64ToUint8(body.replace(/\s+/g, ''))
      );
    } catch {
      return body;
    }
  }
  if (isQp) {
    return decodeQuotedPrintableText(body);
  }
  return body;
}

/**
 * Extracts a clean plain-text body and any base64-encoded MIME attachments from raw RFC 5322 email text.
 */
function extractBodyAndAttachmentsFromRawMime(rawMime: string): {
  bodyText: string;
  attachments: Array<{
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }>;
} {
  const normalized = rawMime.replace(/\r\n/g, '\n');
  const headerBodySplit = normalized.indexOf('\n\n');
  if (headerBodySplit < 0) {
    return { bodyText: normalized.trim().slice(0, MAX_EMAIL_BODY_CHARS), attachments: [] };
  }

  const headersPart = normalized.slice(0, headerBodySplit);
  const bodyPart = normalized.slice(headerBodySplit + 2);
  let extractedText = '';
  let extractedHtml = '';
  const attachments: Array<{ filename: string; mimeType: string; bytes: Uint8Array }> = [];
  let totalAttBytes = 0;

  const parseMultipart = (partHeaders: string, partBody: string, depth: number) => {
    if (depth > 3) return;
    const boundaryMatch = partHeaders.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
    if (!boundaryMatch) return;
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const sections = partBody.split(`--${boundary}`);
    for (const rawSection of sections) {
      const section = rawSection.replace(/^\n+/, '');
      if (!section || section.startsWith('--')) continue;
      const splitIdx = section.indexOf('\n\n');
      if (splitIdx < 0) continue;
      const secHeaders = section.slice(0, splitIdx);
      const secBody = section.slice(splitIdx + 2).replace(/\n--$/, '').trim();

      if (/content-type:\s*multipart\//i.test(secHeaders)) {
        parseMultipart(secHeaders, secBody, depth + 1);
        continue;
      }

      const isAttachment =
        /content-disposition:\s*attachment/i.test(secHeaders) ||
        /filename\s*=/i.test(secHeaders);

      if (isAttachment && attachments.length < MAIL_ATTACHMENT_MAX_COUNT) {
        const nameMatch =
          secHeaders.match(/filename="?([^";\n]+)"?/i) ||
          secHeaders.match(/name="?([^";\n]+)"?/i);
        const ctMatch = secHeaders.match(/content-type:\s*([^;\n]+)/i);
        const isBase64 = /content-transfer-encoding:\s*base64/i.test(secHeaders);
        const filename = sanitizeAttachmentFilename(nameMatch?.[1] || 'attachment.bin');
        const mimeType = (ctMatch?.[1] || 'application/octet-stream').trim().toLowerCase();

        try {
          const bytes = isBase64
            ? base64ToUint8(secBody.replace(/\s+/g, ''))
            : new TextEncoder().encode(secBody);
          if (bytes.byteLength > 0 && totalAttBytes + bytes.byteLength <= MAIL_ATTACHMENT_MAX_TOTAL_BYTES) {
            totalAttBytes += bytes.byteLength;
            attachments.push({ filename, mimeType, bytes });
          }
        } catch {
          // Skip malformed attachment chunk safely
        }
        continue;
      }

      if (!extractedText && /content-type:\s*text\/plain/i.test(secHeaders)) {
        extractedText = decodeMimeTextPart(secHeaders, secBody);
      } else if (!extractedHtml && /content-type:\s*text\/html/i.test(secHeaders)) {
        extractedHtml = decodeMimeTextPart(secHeaders, secBody);
      }
    }
  };

  if (/content-type:\s*multipart\//i.test(headersPart)) {
    parseMultipart(headersPart, bodyPart, 0);
  } else if (/content-type:\s*text\/html/i.test(headersPart)) {
    extractedHtml = decodeMimeTextPart(headersPart, bodyPart);
  } else {
    extractedText = decodeMimeTextPart(headersPart, bodyPart);
  }

  const finalText = extractedText || (extractedHtml ? stripHtmlToPlainText(extractedHtml) : bodyPart);

  return {
    bodyText: finalText.trim().slice(0, MAX_EMAIL_BODY_CHARS),
    attachments,
  };
}

function sanitizeAttachmentFilename(raw: string): string {
  const cleaned = stripHeaderInjection(raw, 120)
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || 'attachment.bin';
}

function buildEphemeralAttachmentKey(ownerUser: string, attId: string): string {
  const safeOwner = sanitizeHandle(ownerUser);
  const safeId = attId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return `mail-ephemeral/${safeOwner}/${safeId}`;
}

function getDailyLimit(env: WorkerEnv): number {
  const parsed = Number.parseInt(env.DAILY_OUTBOUND_LIMIT || '25', 10);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 1000 ? parsed : 25;
}

function getPrimaryDomain(env: WorkerEnv): string {
  return (env.PRIMARY_MAIL_DOMAIN || 'imy.li').toLowerCase();
}

async function getDailyQuotaUsage(
  env: WorkerEnv,
  user: string
): Promise<{ date: string; usedToday: number; dailyLimit: number }> {
  const date = new Date().toISOString().slice(0, 10);
  const dailyLimit = getDailyLimit(env);
  if (!env.MAIL_TRANSIT_KV) {
    return { date, usedToday: 0, dailyLimit };
  }
  const raw = await env.MAIL_TRANSIT_KV.get(`quota:${date}:${user}`, 'text');
  const usedToday = raw ? Number.parseInt(raw, 10) || 0 : 0;
  return { date, usedToday, dailyLimit };
}

function buildSeedPacket(user: string, domain: string): EphemeralMailPacket {
  const now = new Date();
  return {
    id: `cf-q-${user}-init`,
    rfcMessageId: `<cf-edge-routing-${now.getTime()}@${domain}>`,
    canonicalUser: user,
    fromName: 'Cloudflare Email Routing Edge',
    fromAddress: 'routing-daemon@mail.vz.gay',
    toAddress: `${user}+edge-verify@${domain}`,
    plusTag: 'edge-verify',
    dotNormalized: false,
    subject: `[Transit Queue Ready] Paket masuk untuk ${user}+edge-verify@${domain} siap ditarik ke lokal`,
    bodyText: `Paket ini tertahan sementara di Ephemeral Transit Buffer Cloudflare Worker sambil menunggu perangkat ${user}@${domain} online.\n\nBegitu Anda menekan tombol "Tarik & Hapus dari Server (Pop & Purge)", pesan ini disimpan ke IndexedDB browser Anda dan langsung dihapus permanen dari edge buffer (Zero Server Mailbox Retention).`,
    receivedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + TRANSIT_TTL_SECONDS * 1000).toISOString(),
  };
}

export function canonicalizeImyRecipient(rawAddress: string): {
  canonicalUser: string;
  canonicalEmail: string;
  plusTag: string | null;
  dotNormalized: boolean;
  domain: string;
} {
  const resolved = resolveCanonicalEmail(rawAddress, DEFAULT_SUPPORTED_DOMAINS);
  return {
    canonicalUser: resolved.canonicalUsername,
    canonicalEmail: resolved.canonicalEmail,
    plusTag: resolved.plusTag,
    dotNormalized: resolved.dotCount > 0,
    domain: resolved.domain,
  };
}

type LinksStorageEngine = 'cloudflare-d1' | 'cloudflare-kv' | 'none';

let d1SchemaReady = false;
let d1SchemaInitPromise: Promise<boolean> | null = null;

const D1_BOOTSTRAP_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS bio_profiles (
    username TEXT PRIMARY KEY,
    owner_sub TEXT,
    owner_email TEXT,
    display_name TEXT NOT NULL DEFAULT '',
    headline TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    socials_json TEXT NOT NULL DEFAULT '{}',
    indexing_mode TEXT NOT NULL DEFAULT 'none',
    is_deactivated INTEGER NOT NULL DEFAULT 0,
    deactivated_at TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bio_pages (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    owner_sub TEXT,
    owner_email TEXT,
    page_slug TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    theme_id TEXT NOT NULL DEFAULT 'midnight_slate',
    button_style TEXT NOT NULL DEFAULT 'rounded',
    show_socials INTEGER NOT NULL DEFAULT 1,
    is_published INTEGER NOT NULL DEFAULT 1,
    qr_design_json TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(username, page_slug),
    FOREIGN KEY (username) REFERENCES bio_profiles(username) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS bio_links (
    id TEXT PRIMARY KEY,
    page_id TEXT NOT NULL,
    username TEXT NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    clicks INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (page_id) REFERENCES bio_pages(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS bio_avatars (
    avatar_key TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    page_slug TEXT NOT NULL DEFAULT '',
    content_type TEXT NOT NULL,
    data_base64 TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS shortlinks (
    slug TEXT PRIMARY KEY,
    owner_user TEXT,
    owner_sub TEXT,
    owner_email TEXT,
    title TEXT NOT NULL DEFAULT '',
    target_url TEXT NOT NULL,
    is_custom_slug INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_clicked_at TEXT,
    path_mode TEXT NOT NULL DEFAULT 'root'
  )`,
  `CREATE TABLE IF NOT EXISTS retired_shortlink_slugs (
    slug TEXT PRIMARY KEY,
    owner_user TEXT,
    reason TEXT NOT NULL DEFAULT 'deleted',
    retired_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS links_recycle_bin (
    id TEXT PRIMARY KEY,
    owner_user TEXT NOT NULL,
    item_type TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bio_delete_cooldowns (
    username TEXT PRIMARY KEY,
    deleted_at TEXT NOT NULL,
    unlock_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mail_blocklist (
    id TEXT PRIMARY KEY,
    owner_user TEXT NOT NULL,
    owner_sub TEXT,
    owner_email TEXT,
    match_type TEXT NOT NULL,
    pattern TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(owner_user, match_type, pattern)
  )`,
  `CREATE TABLE IF NOT EXISTS abuse_reports (
    id TEXT PRIMARY KEY,
    service TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_value TEXT NOT NULL,
    category TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    reporter_user TEXT NOT NULL DEFAULT 'anonymous',
    reporter_ip_hash TEXT NOT NULL DEFAULT 'unknown',
    status TEXT NOT NULL DEFAULT 'open',
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bio_pages_user ON bio_pages(username, page_slug)`,
  `CREATE INDEX IF NOT EXISTS idx_bio_links_page ON bio_links(page_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_bio_avatars_user ON bio_avatars(username, page_slug)`,
  `CREATE INDEX IF NOT EXISTS idx_shortlinks_owner_created ON shortlinks(owner_user, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_retired_shortlinks_owner ON retired_shortlink_slugs(owner_user, retired_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_recycle_bin_owner ON links_recycle_bin(owner_user, deleted_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_recycle_bin_expires ON links_recycle_bin(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mail_blocklist_owner ON mail_blocklist(owner_user, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_abuse_reports_status_created ON abuse_reports(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_abuse_reports_service_created ON abuse_reports(service, created_at DESC)`,
];

/**
 * Ensures all 10 VZ Links/Mail tables and indexes exist in Cloudflare D1 (`LINKS_DB`).
 * Cached once per Worker isolate so subsequent requests incur zero DDL latency.
 * If D1 fails transiently, resets the cache and returns false so callers fall back to `LINKS_KV`.
 */
async function ensureLinksD1Schema(env: WorkerEnv): Promise<boolean> {
  const db = env.LINKS_DB;
  if (!db) return false;
  if (d1SchemaReady) return true;

  if (!d1SchemaInitPromise) {
    d1SchemaInitPromise = (async () => {
      try {
        await db.batch(D1_BOOTSTRAP_STATEMENTS.map((sql) => db.prepare(sql)));

        // Safe incremental column checks for pre-existing D1 databases created before newer columns
        const [profileColsRes, pageColsRes, shortlinkColsRes, blocklistColsRes] = await Promise.all([
          db.prepare('PRAGMA table_info(bio_profiles)').all<{ name: string }>(),
          db.prepare('PRAGMA table_info(bio_pages)').all<{ name: string }>(),
          db.prepare('PRAGMA table_info(shortlinks)').all<{ name: string }>(),
          db.prepare('PRAGMA table_info(mail_blocklist)').all<{ name: string }>(),
        ]);
        const profileCols = new Set((profileColsRes.results || []).map((c) => c.name));
        const pageCols = new Set((pageColsRes.results || []).map((c) => c.name));
        const shortlinkCols = new Set((shortlinkColsRes.results || []).map((c) => c.name));
        const blocklistCols = new Set((blocklistColsRes.results || []).map((c) => c.name));

        const alterStmts: D1PreparedStatement[] = [];
        if (!profileCols.has('owner_sub')) {
          alterStmts.push(db.prepare('ALTER TABLE bio_profiles ADD COLUMN owner_sub TEXT'));
        }
        if (!profileCols.has('owner_email')) {
          alterStmts.push(db.prepare('ALTER TABLE bio_profiles ADD COLUMN owner_email TEXT'));
        }
        if (!profileCols.has('indexing_mode')) {
          alterStmts.push(
            db.prepare("ALTER TABLE bio_profiles ADD COLUMN indexing_mode TEXT NOT NULL DEFAULT 'none'")
          );
        }
        if (!profileCols.has('is_deactivated')) {
          alterStmts.push(
            db.prepare('ALTER TABLE bio_profiles ADD COLUMN is_deactivated INTEGER NOT NULL DEFAULT 0')
          );
        }
        if (!profileCols.has('deactivated_at')) {
          alterStmts.push(
            db.prepare('ALTER TABLE bio_profiles ADD COLUMN deactivated_at TEXT')
          );
        }
        if (!pageCols.has('owner_sub')) {
          alterStmts.push(db.prepare('ALTER TABLE bio_pages ADD COLUMN owner_sub TEXT'));
        }
        if (!pageCols.has('owner_email')) {
          alterStmts.push(db.prepare('ALTER TABLE bio_pages ADD COLUMN owner_email TEXT'));
        }
        if (!pageCols.has('avatar_url')) {
          alterStmts.push(
            db.prepare("ALTER TABLE bio_pages ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''")
          );
        }
        if (!pageCols.has('qr_design_json')) {
          alterStmts.push(
            db.prepare("ALTER TABLE bio_pages ADD COLUMN qr_design_json TEXT NOT NULL DEFAULT ''")
          );
        }
        if (!shortlinkCols.has('owner_sub')) {
          alterStmts.push(db.prepare('ALTER TABLE shortlinks ADD COLUMN owner_sub TEXT'));
        }
        if (!shortlinkCols.has('owner_email')) {
          alterStmts.push(db.prepare('ALTER TABLE shortlinks ADD COLUMN owner_email TEXT'));
        }
        if (!shortlinkCols.has('path_mode')) {
          alterStmts.push(
            db.prepare("ALTER TABLE shortlinks ADD COLUMN path_mode TEXT NOT NULL DEFAULT 'legacy_s'")
          );
        }
        if (!blocklistCols.has('owner_sub')) {
          alterStmts.push(db.prepare('ALTER TABLE mail_blocklist ADD COLUMN owner_sub TEXT'));
        }
        if (!blocklistCols.has('owner_email')) {
          alterStmts.push(db.prepare('ALTER TABLE mail_blocklist ADD COLUMN owner_email TEXT'));
        }
        if (alterStmts.length > 0) {
          await db.batch(alterStmts);
        }

        // Ensure Dual-Identity indexes exist after columns are guaranteed present
        await db.batch([
          db.prepare('CREATE INDEX IF NOT EXISTS idx_bio_profiles_owner_sub ON bio_profiles(owner_sub)'),
          db.prepare('CREATE INDEX IF NOT EXISTS idx_shortlinks_owner_sub ON shortlinks(owner_sub)'),
          db.prepare('CREATE INDEX IF NOT EXISTS idx_mail_blocklist_owner_sub ON mail_blocklist(owner_sub)'),
        ]);

        d1SchemaReady = true;
        logInfo('d1_schema_bootstrapped', { tables: 10, migratedCols: alterStmts.length });
        return true;
      } catch (err) {
        logError('d1_schema_bootstrap_failed', err);
        d1SchemaInitPromise = null;
        return false;
      }
    })();
  }

  return d1SchemaInitPromise;
}

function getLinksStorageEngine(env: WorkerEnv): LinksStorageEngine {
  if (env.LINKS_DB && d1SchemaReady) return 'cloudflare-d1';
  if (env.LINKS_KV) return 'cloudflare-kv';
  if (env.LINKS_DB) return 'cloudflare-d1';
  return 'none';
}

function parseKvShortlinkRecord(slug: string, raw: string | null): ShortlinkRecord | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<ShortlinkRecord>;
      const safeTarget = sanitizeExternalUrl(String(parsed.targetUrl || ''), {
        allowMailto: false,
        blockPrivateHosts: true,
      });
      if (!safeTarget) return null;
      return {
        slug: parsed.slug || slug,
        ownerUser: typeof parsed.ownerUser === 'string' && parsed.ownerUser ? parsed.ownerUser : null,
        title: String(parsed.title || '').slice(0, 120),
        targetUrl: safeTarget,
        isCustomSlug: Boolean(parsed.isCustomSlug),
        clicks: Math.max(0, Number(parsed.clicks) || 0),
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
        lastClickedAt: typeof parsed.lastClickedAt === 'string' ? parsed.lastClickedAt : null,
        pathMode: resolveShortlinkPathMode(parsed.pathMode, 'legacy_s'),
      };
    } catch {
      return null;
    }
  }
  // Backward compatibility for legacy plain-string KV values (`short:<slug>` -> `https://...`)
  const safeTarget = sanitizeExternalUrl(trimmed, {
    allowMailto: false,
    blockPrivateHosts: true,
  });
  if (!safeTarget) return null;
  return {
    slug,
    ownerUser: null,
    title: '',
    targetUrl: safeTarget,
    isCustomSlug: true,
    clicks: 0,
    createdAt: new Date().toISOString(),
    lastClickedAt: null,
    pathMode: 'legacy_s',
  };
}

async function promoteLegacyKvShortlinkToD1(
  env: WorkerEnv,
  record: ShortlinkRecord
): Promise<void> {
  if (!env.LINKS_DB || !(await ensureLinksD1Schema(env))) return;
  try {
    await env.LINKS_DB.prepare(
      'INSERT OR IGNORE INTO shortlinks (slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        record.slug,
        record.ownerUser,
        record.title,
        record.targetUrl,
        record.isCustomSlug ? 1 : 0,
        record.clicks,
        record.createdAt,
        record.lastClickedAt,
        resolveShortlinkPathMode(record.pathMode, 'legacy_s')
      )
      .run();
    if (env.LINKS_KV) {
      await env.LINKS_KV.delete(`short:${record.slug}`).catch(() => {});
    }
  } catch (err) {
    logError('d1_promote_legacy_kv_shortlink_failed', err, { slug: record.slug });
  }
}

async function getShortlinkRecord(
  env: WorkerEnv,
  slug: string,
  options?: { useEdgeCache?: boolean; ctx?: ExecutionContext }
): Promise<ShortlinkRecord | null> {
  const useEdgeCache = Boolean(options?.useEdgeCache);
  if (useEdgeCache) {
    const isolateHit = getBoundedIsolateCache(shortlinkIsolateCache, slug);
    if (isolateHit) {
      return isolateHit.found ? isolateHit.record : null;
    }
    const edgeHit = await readEdgeCacheJson<ShortlinkCacheEnvelope>(buildShortlinkEdgeCacheUrl(slug));
    if (edgeHit && typeof edgeHit.found === 'boolean') {
      if (edgeHit.found && edgeHit.record && typeof edgeHit.record.targetUrl === 'string' && edgeHit.record.slug === slug) {
        setBoundedIsolateCache(
          shortlinkIsolateCache,
          slug,
          edgeHit,
          SHORTLINK_ISOLATE_CACHE_TTL_MS,
          SHORTLINK_ISOLATE_CACHE_MAX_ENTRIES
        );
        return edgeHit.record;
      }
      if (!edgeHit.found) {
        setBoundedIsolateCache(
          shortlinkIsolateCache,
          slug,
          { found: false },
          SHORTLINK_ISOLATE_CACHE_TTL_MS,
          SHORTLINK_ISOLATE_CACHE_MAX_ENTRIES
        );
        return null;
      }
    }
  }

  let found: ShortlinkRecord | null = null;
  let foundFromLegacyKv = false;
  let storageHadError = false;
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const row = await env.LINKS_DB.prepare(
        'SELECT slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode FROM shortlinks WHERE slug = ? LIMIT 1'
      )
        .bind(slug)
        .first<{
          slug: string;
          owner_user: string | null;
          title: string | null;
          target_url: string;
          is_custom_slug: number;
          clicks: number;
          created_at: string;
          last_clicked_at: string | null;
          path_mode?: string | null;
        }>();
      if (row) {
        found = {
          slug: row.slug,
          ownerUser: row.owner_user || null,
          title: row.title || '',
          targetUrl: row.target_url,
          isCustomSlug: Boolean(row.is_custom_slug),
          clicks: Math.max(0, Number(row.clicks) || 0),
          createdAt: row.created_at,
          lastClickedAt: row.last_clicked_at || null,
          pathMode: resolveShortlinkPathMode(row.path_mode, 'legacy_s'),
        };
      }
    } catch (err) {
      storageHadError = true;
      logError('d1_get_shortlink_failed', err, { slug });
    }
  }
  if (!found && env.LINKS_KV) {
    try {
      const raw = await env.LINKS_KV.get(`short:${slug}`, {
        type: 'text',
        cacheTtl: SHORTLINK_KV_READ_CACHE_TTL_SECONDS,
      });
      found = parseKvShortlinkRecord(slug, raw);
      if (found) {
        foundFromLegacyKv = true;
      }
    } catch (err) {
      storageHadError = true;
      logError('kv_get_shortlink_failed', err, { slug });
    }
  }

  if (found && foundFromLegacyKv && env.LINKS_DB && options?.ctx) {
    options.ctx.waitUntil(promoteLegacyKvShortlinkToD1(env, found));
  }

  if (useEdgeCache) {
    if (found) {
      const positiveEnvelope: ShortlinkCacheEnvelope = { found: true, record: found };
      setBoundedIsolateCache(
        shortlinkIsolateCache,
        slug,
        positiveEnvelope,
        SHORTLINK_ISOLATE_CACHE_TTL_MS,
        SHORTLINK_ISOLATE_CACHE_MAX_ENTRIES
      );
      writeEdgeCacheJson(
        buildShortlinkEdgeCacheUrl(slug),
        positiveEnvelope,
        SHORTLINK_EDGE_CACHE_TTL_SECONDS,
        options?.ctx
      );
    } else if (!storageHadError) {
      // Negative cache confirmed 404 misses (60s edge / 15s isolate) to shield D1 & KV from bot floods
      const negativeEnvelope: ShortlinkCacheEnvelope = { found: false };
      setBoundedIsolateCache(
        shortlinkIsolateCache,
        slug,
        negativeEnvelope,
        SHORTLINK_ISOLATE_CACHE_TTL_MS,
        SHORTLINK_ISOLATE_CACHE_MAX_ENTRIES
      );
      writeEdgeCacheJson(
        buildShortlinkEdgeCacheUrl(slug),
        negativeEnvelope,
        SHORTLINK_NEGATIVE_EDGE_CACHE_TTL_SECONDS,
        options?.ctx
      );
    }
  }
  return found;
}

async function listShortlinksByOwner(env: WorkerEnv, ownerUser: string): Promise<ShortlinkRecord[]> {
  const merged = new Map<string, ShortlinkRecord>();

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const res = await env.LINKS_DB.prepare(
        'SELECT slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode FROM shortlinks WHERE owner_user = ? ORDER BY created_at DESC LIMIT 200'
      )
        .bind(ownerUser)
        .all<{
          slug: string;
          owner_user: string | null;
          title: string | null;
          target_url: string;
          is_custom_slug: number;
          clicks: number;
          created_at: string;
          last_clicked_at: string | null;
          path_mode?: string | null;
        }>();
      for (const row of res.results || []) {
        merged.set(row.slug, {
          slug: row.slug,
          ownerUser: row.owner_user || null,
          title: row.title || '',
          targetUrl: row.target_url,
          isCustomSlug: Boolean(row.is_custom_slug),
          clicks: Math.max(0, Number(row.clicks) || 0),
          createdAt: row.created_at,
          lastClickedAt: row.last_clicked_at || null,
          pathMode: resolveShortlinkPathMode(row.path_mode, 'legacy_s'),
        });
      }
    } catch (err) {
      logError('d1_list_shortlinks_failed', err, { ownerUser });
    }
  }

  // Always merge legacy LINKS_KV shortlinks not yet in D1 (deduplicated by slug)
  if (env.LINKS_KV) {
    try {
      const idx = await env.LINKS_KV.get<string[]>(`short_idx:${ownerUser}`, 'json');
      const slugs = Array.isArray(idx) ? idx.filter((s) => !merged.has(s)).slice(0, 200) : [];
      if (slugs.length > 0) {
        const kvRows = await Promise.all(
          slugs.map(async (s) => parseKvShortlinkRecord(s, await env.LINKS_KV!.get(`short:${s}`, 'text')))
        );
        for (const rec of kvRows) {
          if (rec && !merged.has(rec.slug)) {
            merged.set(rec.slug, rec);
          }
        }
      }
    } catch (err) {
      logError('kv_list_shortlinks_failed', err, { ownerUser });
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 200);
}

async function saveShortlinkRecord(env: WorkerEnv, record: ShortlinkRecord): Promise<void> {
  const effectivePathMode: ShortlinkPathMode = resolveShortlinkPathMode(record.pathMode, 'root');
  const normalizedRecord: ShortlinkRecord = { ...record, pathMode: effectivePathMode };
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        'INSERT INTO shortlinks (slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(
          normalizedRecord.slug,
          normalizedRecord.ownerUser,
          normalizedRecord.title,
          normalizedRecord.targetUrl,
          normalizedRecord.isCustomSlug ? 1 : 0,
          normalizedRecord.clicks,
          normalizedRecord.createdAt,
          normalizedRecord.lastClickedAt,
          effectivePathMode
        )
        .run();
      await invalidateShortlinkEdgeCache(normalizedRecord.slug);
      return;
    } catch (err) {
      logError('d1_save_shortlink_failed', err, { slug: normalizedRecord.slug });
      if (!env.LINKS_KV) throw err;
    }
  }
  if (env.LINKS_KV) {
    await env.LINKS_KV.put(`short:${normalizedRecord.slug}`, JSON.stringify(normalizedRecord));
    if (normalizedRecord.ownerUser) {
      const existing = await env.LINKS_KV.get<string[]>(`short_idx:${normalizedRecord.ownerUser}`, 'json');
      const next = [
        normalizedRecord.slug,
        ...(Array.isArray(existing) ? existing.filter((s) => s !== normalizedRecord.slug) : []),
      ].slice(0, 200);
      await env.LINKS_KV.put(`short_idx:${normalizedRecord.ownerUser}`, JSON.stringify(next));
    }
  }
  await invalidateShortlinkEdgeCache(normalizedRecord.slug);
}

async function updateShortlinkRecord(
  env: WorkerEnv,
  existing: ShortlinkRecord,
  nextSlug: string,
  nextTargetUrl: string,
  nextTitle: string,
  oldSlugAction: 'disable' | 'keep_alias',
  nextPathMode?: ShortlinkPathMode
): Promise<
  | { ok: true; record: ShortlinkRecord; aliasRecord: ShortlinkRecord | null }
  | { ok: false; conflict: boolean }
> {
  const slugChanged = nextSlug !== existing.slug;
  const resolvedPathMode: ShortlinkPathMode =
    nextPathMode ?? (slugChanged ? 'root' : resolveShortlinkPathMode(existing.pathMode, 'root'));
  const updatedRecord: ShortlinkRecord = {
    slug: nextSlug,
    ownerUser: existing.ownerUser,
    title: nextTitle,
    targetUrl: nextTargetUrl,
    isCustomSlug: slugChanged ? true : existing.isCustomSlug,
    clicks: existing.clicks,
    createdAt: existing.createdAt,
    lastClickedAt: existing.lastClickedAt,
    pathMode: resolvedPathMode,
  };

  const aliasRecord: ShortlinkRecord | null =
    slugChanged && oldSlugAction === 'keep_alias'
      ? {
          slug: existing.slug,
          ownerUser: existing.ownerUser,
          title: stripHeaderInjection(
            `Alias → /${nextSlug}${nextTitle ? ` (${nextTitle})` : ''}`,
            120
          ),
          targetUrl: nextTargetUrl,
          isCustomSlug: existing.isCustomSlug,
          clicks: 0,
          createdAt: existing.createdAt,
          lastClickedAt: null,
          pathMode: resolveShortlinkPathMode(existing.pathMode, 'root'),
        }
      : null;

  let persistedToD1 = false;
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      if (!slugChanged) {
        await env.LINKS_DB.prepare(
          'INSERT INTO shortlinks (slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO UPDATE SET title = excluded.title, target_url = excluded.target_url, path_mode = excluded.path_mode'
        )
          .bind(
            updatedRecord.slug,
            updatedRecord.ownerUser,
            updatedRecord.title,
            updatedRecord.targetUrl,
            updatedRecord.isCustomSlug ? 1 : 0,
            updatedRecord.clicks,
            updatedRecord.createdAt,
            updatedRecord.lastClickedAt,
            resolvedPathMode
          )
          .run();
      } else if (aliasRecord) {
        await env.LINKS_DB.batch([
          env.LINKS_DB.prepare(
            'INSERT INTO shortlinks (slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(
            updatedRecord.slug,
            updatedRecord.ownerUser,
            updatedRecord.title,
            updatedRecord.targetUrl,
            1,
            updatedRecord.clicks,
            updatedRecord.createdAt,
            updatedRecord.lastClickedAt,
            resolvedPathMode
          ),
          env.LINKS_DB.prepare(
            'INSERT INTO shortlinks (slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode) VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?) ON CONFLICT(slug) DO UPDATE SET title = excluded.title, target_url = excluded.target_url, clicks = 0, last_clicked_at = NULL, path_mode = excluded.path_mode'
          ).bind(
            aliasRecord.slug,
            aliasRecord.ownerUser,
            aliasRecord.title,
            aliasRecord.targetUrl,
            aliasRecord.isCustomSlug ? 1 : 0,
            aliasRecord.createdAt,
            aliasRecord.pathMode || 'root'
          ),
        ]);
      } else {
        await env.LINKS_DB.batch([
          env.LINKS_DB.prepare(
            'INSERT INTO shortlinks (slug, owner_user, title, target_url, is_custom_slug, clicks, created_at, last_clicked_at, path_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(
            updatedRecord.slug,
            updatedRecord.ownerUser,
            updatedRecord.title,
            updatedRecord.targetUrl,
            1,
            updatedRecord.clicks,
            updatedRecord.createdAt,
            updatedRecord.lastClickedAt,
            resolvedPathMode
          ),
          env.LINKS_DB.prepare(
            'DELETE FROM shortlinks WHERE slug = ? AND owner_user = ?'
          ).bind(existing.slug, existing.ownerUser),
        ]);
      }
      persistedToD1 = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/unique/i.test(msg)) {
        return { ok: false, conflict: true };
      }
      logError('d1_update_shortlink_failed', err, {
        oldSlug: existing.slug,
        newSlug: nextSlug,
      });
      if (!env.LINKS_KV) throw err;
    }
  }

  if (env.LINKS_KV) {
    if (persistedToD1) {
      // Remove any stale legacy KV copies so D1 stays the single source of truth for redirects & listing
      await env.LINKS_KV.delete(`short:${existing.slug}`);
      if (slugChanged) {
        await env.LINKS_KV.delete(`short:${updatedRecord.slug}`);
      }
      if (existing.ownerUser) {
        const idx = await env.LINKS_KV.get<string[]>(`short_idx:${existing.ownerUser}`, 'json');
        if (Array.isArray(idx) && idx.includes(existing.slug)) {
          await env.LINKS_KV.put(
            `short_idx:${existing.ownerUser}`,
            JSON.stringify(idx.filter((s) => s !== existing.slug && s !== updatedRecord.slug))
          );
        }
      }
    } else {
      await env.LINKS_KV.put(`short:${updatedRecord.slug}`, JSON.stringify(updatedRecord));
      if (slugChanged && aliasRecord) {
        await env.LINKS_KV.put(`short:${aliasRecord.slug}`, JSON.stringify(aliasRecord));
      } else if (slugChanged) {
        await env.LINKS_KV.delete(`short:${existing.slug}`);
      }
      if (existing.ownerUser) {
        const idx = await env.LINKS_KV.get<string[]>(`short_idx:${existing.ownerUser}`, 'json');
        const currentList = Array.isArray(idx) ? idx : [];
        const filtered = currentList.filter(
          (s) => s !== updatedRecord.slug && (aliasRecord ? true : s !== existing.slug)
        );
        const nextIdx = [updatedRecord.slug, ...filtered].slice(0, 200);
        await env.LINKS_KV.put(`short_idx:${existing.ownerUser}`, JSON.stringify(nextIdx));
      }
    }
  }

  if (slugChanged) {
    await clearRetiredShortlinkSlug(env, updatedRecord.slug);
    if (!aliasRecord) {
      await recordRetiredShortlinkSlug(env, existing.slug, existing.ownerUser, 'renamed');
    }
  }

  await invalidateShortlinkEdgeCache(existing.slug);
  if (slugChanged) {
    await invalidateShortlinkEdgeCache(updatedRecord.slug);
  }

  return { ok: true, record: updatedRecord, aliasRecord };
}

async function deleteShortlinkRecord(
  env: WorkerEnv,
  slug: string,
  ownerUser: string | null,
  retireReason: RetiredShortlinkReason = 'deleted'
): Promise<{ deleted: boolean; forbidden?: boolean; record?: ShortlinkRecord }> {
  const existing = await getShortlinkRecord(env, slug);
  if (!existing) {
    return { deleted: false };
  }
  if (existing.ownerUser && (!ownerUser || existing.ownerUser !== ownerUser)) {
    return { deleted: false, forbidden: true };
  }
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare('DELETE FROM shortlinks WHERE slug = ?').bind(slug).run();
    } catch (err) {
      logError('d1_delete_shortlink_failed', err, { slug });
    }
  }
  if (env.LINKS_KV) {
    await env.LINKS_KV.delete(`short:${slug}`);
    if (existing.ownerUser) {
      const idx = await env.LINKS_KV.get<string[]>(`short_idx:${existing.ownerUser}`, 'json');
      if (Array.isArray(idx)) {
        await env.LINKS_KV.put(
          `short_idx:${existing.ownerUser}`,
          JSON.stringify(idx.filter((s) => s !== slug))
        );
      }
    }
  }
  await recordRetiredShortlinkSlug(env, slug, existing.ownerUser, retireReason);
  await invalidateShortlinkEdgeCache(slug);
  return { deleted: true, record: existing };
}

async function forceDeleteShortlinkByAdmin(
  env: WorkerEnv,
  rawSlug: string
): Promise<{ deleted: boolean; slug: string }> {
  const slug = sanitizeShortlinkSlugInput(rawSlug);
  if (!slug) return { deleted: false, slug: '' };
  const existing = await getShortlinkRecord(env, slug);
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare('DELETE FROM shortlinks WHERE slug = ?').bind(slug).run();
    } catch (err) {
      logError('d1_admin_delete_shortlink_failed', err, { slug });
    }
  }
  if (env.LINKS_KV) {
    await env.LINKS_KV.delete(`short:${slug}`);
    if (existing?.ownerUser) {
      const idx = await env.LINKS_KV.get<string[]>(`short_idx:${existing.ownerUser}`, 'json');
      if (Array.isArray(idx)) {
        await env.LINKS_KV.put(
          `short_idx:${existing.ownerUser}`,
          JSON.stringify(idx.filter((s) => s !== slug))
        );
      }
    }
  }
  // Permanently lock moderated slugs against reuse even if already deleted or in Recycle Bin
  await recordRetiredShortlinkSlug(env, slug, null, 'admin_takedown');
  await invalidateShortlinkEdgeCache(slug);
  return { deleted: Boolean(existing), slug };
}

function normalizeRetiredReason(raw: unknown): RetiredShortlinkReason {
  if (
    raw === 'deleted' ||
    raw === 'recycled' ||
    raw === 'renamed' ||
    raw === 'admin_takedown'
  ) {
    return raw;
  }
  return 'deleted';
}

async function getRetiredShortlinkRecord(
  env: WorkerEnv,
  slug: string
): Promise<RetiredShortlinkRecord | null> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const row = await env.LINKS_DB.prepare(
        'SELECT slug, owner_user, reason, retired_at FROM retired_shortlink_slugs WHERE slug = ? LIMIT 1'
      )
        .bind(slug)
        .first<{
          slug: string;
          owner_user: string | null;
          reason: string;
          retired_at: string;
        }>();
      if (row) {
        return {
          slug: row.slug,
          ownerUser: row.owner_user || null,
          reason: normalizeRetiredReason(row.reason),
          retiredAt: row.retired_at,
        };
      }
    } catch (err) {
      logError('d1_get_retired_shortlink_failed', err, { slug });
    }
  }
  if (env.LINKS_KV) {
    try {
      const raw = await env.LINKS_KV.get<Partial<RetiredShortlinkRecord>>(
        `short_retired:${slug}`,
        'json'
      );
      if (raw && typeof raw === 'object') {
        return {
          slug: typeof raw.slug === 'string' && raw.slug ? raw.slug : slug,
          ownerUser: typeof raw.ownerUser === 'string' && raw.ownerUser ? raw.ownerUser : null,
          reason: normalizeRetiredReason(raw.reason),
          retiredAt: typeof raw.retiredAt === 'string' ? raw.retiredAt : new Date().toISOString(),
        };
      }
    } catch (err) {
      logError('kv_get_retired_shortlink_failed', err, { slug });
    }
  }
  return null;
}

async function recordRetiredShortlinkSlug(
  env: WorkerEnv,
  slug: string,
  ownerUser: string | null,
  reason: RetiredShortlinkReason
): Promise<void> {
  const retiredAt = new Date().toISOString();
  const effectiveOwner = reason === 'admin_takedown' ? null : ownerUser;
  let persistedToD1 = false;

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        `INSERT INTO retired_shortlink_slugs (slug, owner_user, reason, retired_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           owner_user = CASE
             WHEN retired_shortlink_slugs.reason = 'admin_takedown' AND excluded.reason != 'admin_takedown'
               THEN NULL
             ELSE excluded.owner_user
           END,
           reason = CASE
             WHEN retired_shortlink_slugs.reason = 'admin_takedown'
               THEN 'admin_takedown'
             ELSE excluded.reason
           END,
           retired_at = excluded.retired_at`
      )
        .bind(slug, effectiveOwner, reason, retiredAt)
        .run();
      persistedToD1 = true;
    } catch (err) {
      logError('d1_record_retired_shortlink_failed', err, { slug, reason });
    }
  }

  if (env.LINKS_KV) {
    try {
      if (persistedToD1) {
        await env.LINKS_KV.delete(`short_retired:${slug}`);
      } else {
        const existingKv = await env.LINKS_KV.get<Partial<RetiredShortlinkRecord>>(
          `short_retired:${slug}`,
          'json'
        );
        const keepTakedown =
          existingKv?.reason === 'admin_takedown' && reason !== 'admin_takedown';
        const record: RetiredShortlinkRecord = {
          slug,
          ownerUser: keepTakedown ? null : effectiveOwner,
          reason: keepTakedown ? 'admin_takedown' : reason,
          retiredAt,
        };
        await env.LINKS_KV.put(`short_retired:${slug}`, JSON.stringify(record));
      }
    } catch (err) {
      logError('kv_record_retired_shortlink_failed', err, { slug, reason });
    }
  }
}

async function clearRetiredShortlinkSlug(env: WorkerEnv, slug: string): Promise<void> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare('DELETE FROM retired_shortlink_slugs WHERE slug = ?')
        .bind(slug)
        .run();
    } catch (err) {
      logError('d1_clear_retired_shortlink_failed', err, { slug });
    }
  }
  if (env.LINKS_KV) {
    try {
      await env.LINKS_KV.delete(`short_retired:${slug}`);
    } catch (err) {
      logError('kv_clear_retired_shortlink_failed', err, { slug });
    }
  }
}

async function generateFreshAvailableShortlinkSlug(
  env: WorkerEnv,
  startLength: 6 | 7 = 6
): Promise<string> {
  const lengths = startLength === 6 ? [6, 6, 6, 6, 7, 7, 7, 8, 8] : [7, 7, 7, 8, 8, 8];
  for (const len of lengths) {
    const candidate = generateShortlinkCode(len);
    if (!validateCustomShortlinkSlug(candidate).ok) {
      continue;
    }
    const [active, retired] = await Promise.all([
      getShortlinkRecord(env, candidate),
      getRetiredShortlinkRecord(env, candidate),
    ]);
    if (!active && !retired) {
      return candidate;
    }
  }
  return generateShortlinkCode(9);
}

// ---------------------------------------------------------------------------
// Mail Blocklist (D1 Primary + MAIL_TRANSIT_KV Edge Cache)
// ---------------------------------------------------------------------------

function buildBlocklistKvKey(ownerUser: string): string {
  return `blocklist:${sanitizeHandle(ownerUser)}`;
}

async function syncMailBlocklistKv(
  env: WorkerEnv,
  ownerUser: string,
  rules: MailBlockRule[]
): Promise<void> {
  if (!env.MAIL_TRANSIT_KV) return;
  try {
    await env.MAIL_TRANSIT_KV.put(buildBlocklistKvKey(ownerUser), JSON.stringify(rules));
  } catch (err) {
    logError('kv_sync_mail_blocklist_failed', err, { ownerUser });
  }
}

async function listMailBlocklist(env: WorkerEnv, ownerUser: string): Promise<MailBlockRule[]> {
  const safeOwner = sanitizeHandle(ownerUser);
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const res = await env.LINKS_DB.prepare(
        `SELECT id, owner_user, match_type, pattern, reason, created_at
         FROM mail_blocklist
         WHERE owner_user = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
        .bind(safeOwner, MAX_BLOCKLIST_RULES_PER_USER)
        .all<{
          id: string;
          owner_user: string;
          match_type: string;
          pattern: string;
          reason: string;
          created_at: string;
        }>();
      const rows = (res.results || []).map((row) => ({
        id: row.id,
        ownerUser: row.owner_user,
        matchType: (row.match_type === 'domain' ? 'domain' : 'email') as BlockMatchType,
        pattern: row.pattern,
        reason: row.reason || '',
        createdAt: row.created_at,
      }));
      return rows;
    } catch (err) {
      logError('d1_list_mail_blocklist_failed', err, { ownerUser: safeOwner });
    }
  }

  if (env.MAIL_TRANSIT_KV) {
    try {
      const cached = await env.MAIL_TRANSIT_KV.get<MailBlockRule[]>(
        buildBlocklistKvKey(safeOwner),
        'json'
      );
      if (Array.isArray(cached)) {
        return cached;
      }
    } catch (err) {
      logError('kv_list_mail_blocklist_failed', err, { ownerUser: safeOwner });
    }
  }

  return [];
}

async function addMailBlockRule(
  env: WorkerEnv,
  ownerUser: string,
  matchType: BlockMatchType,
  pattern: string,
  reason: string
): Promise<{ ok: true; rule: MailBlockRule; duplicate: boolean; total: number } | { ok: false; error: string; status: number }> {
  const safeOwner = sanitizeHandle(ownerUser);
  const existing = await listMailBlocklist(env, safeOwner);
  const already = existing.find((r) => r.matchType === matchType && r.pattern === pattern);
  if (already) {
    await syncMailBlocklistKv(env, safeOwner, existing);
    return { ok: true, rule: already, duplicate: true, total: existing.length };
  }
  if (existing.length >= MAX_BLOCKLIST_RULES_PER_USER) {
    return {
      ok: false,
      error: `Batas maksimum ${MAX_BLOCKLIST_RULES_PER_USER} aturan blokir per akun telah tercapai.`,
      status: 400,
    };
  }

  const rule: MailBlockRule = {
    id: generateSecureId('blk'),
    ownerUser: safeOwner,
    matchType,
    pattern,
    reason: stripHeaderInjection(reason, 200),
    createdAt: new Date().toISOString(),
  };

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        `INSERT INTO mail_blocklist (id, owner_user, match_type, pattern, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(rule.id, rule.ownerUser, rule.matchType, rule.pattern, rule.reason, rule.createdAt)
        .run();
    } catch (err) {
      logError('d1_add_mail_block_rule_failed', err, { ownerUser: safeOwner, pattern });
    }
  }

  const nextRules = [rule, ...existing];
  await syncMailBlocklistKv(env, safeOwner, nextRules);
  return { ok: true, rule, duplicate: false, total: nextRules.length };
}

async function removeMailBlockRule(
  env: WorkerEnv,
  ownerUser: string,
  ruleId: string
): Promise<{ deleted: boolean; remaining: number }> {
  const safeOwner = sanitizeHandle(ownerUser);
  const existing = await listMailBlocklist(env, safeOwner);
  const target = existing.find((r) => r.id === ruleId);
  if (!target) {
    return { deleted: false, remaining: existing.length };
  }

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        'DELETE FROM mail_blocklist WHERE id = ? AND owner_user = ?'
      )
        .bind(ruleId, safeOwner)
        .run();
    } catch (err) {
      logError('d1_delete_mail_block_rule_failed', err, { ownerUser: safeOwner, ruleId });
    }
  }

  const nextRules = existing.filter((r) => r.id !== ruleId);
  await syncMailBlocklistKv(env, safeOwner, nextRules);
  return { deleted: true, remaining: nextRules.length };
}

/**
 * Fast edge lookup for Cloudflare Email Routing (`email()` handler) and simulate-inbound.
 * Checks `MAIL_TRANSIT_KV` first for sub-millisecond evaluation, falling back to D1 if KV is cold.
 */
async function isSenderBlockedForUser(
  env: WorkerEnv,
  canonicalUser: string,
  fromAddress: string
): Promise<MailBlockRule | null> {
  const safeOwner = sanitizeHandle(canonicalUser);
  let rules: MailBlockRule[] | null = null;

  if (env.MAIL_TRANSIT_KV) {
    try {
      const cached = await env.MAIL_TRANSIT_KV.get<MailBlockRule[]>(
        buildBlocklistKvKey(safeOwner),
        'json'
      );
      if (Array.isArray(cached)) {
        rules = cached;
      }
    } catch (err) {
      logError('kv_edge_blocklist_read_failed', err, { canonicalUser: safeOwner });
    }
  }

  if (rules === null) {
    rules = await listMailBlocklist(env, safeOwner);
    if (rules.length > 0) {
      await syncMailBlocklistKv(env, safeOwner, rules);
    }
  }

  return rules.find((rule) => doesSenderMatchBlockRule(fromAddress, rule)) || null;
}

// ---------------------------------------------------------------------------
// Abuse Reports (D1 Primary + LINKS_KV Fallback + Hourly IP-Hash Rate Limit)
// ---------------------------------------------------------------------------

const ABUSE_REPORT_HOURLY_LIMIT = 10;

async function checkAbuseReportRateLimit(env: WorkerEnv, ipHash: string): Promise<boolean> {
  if (!ipHash) return true;
  const kv = env.LINKS_KV || env.MAIL_TRANSIT_KV;
  if (!kv) return true;
  const hourBucket = new Date().toISOString().slice(0, 13);
  const key = `rl:report:${ipHash}:${hourBucket}`;
  try {
    const raw = await kv.get(key);
    const current = raw ? Math.max(0, parseInt(raw, 10) || 0) : 0;
    if (current >= ABUSE_REPORT_HOURLY_LIMIT) {
      return false;
    }
    await kv.put(key, String(current + 1), { expirationTtl: 3660 });
    return true;
  } catch (err) {
    logError('kv_report_ratelimit_failed', err);
    return true;
  }
}

interface D1AbuseReportRow {
  id: string;
  service: string;
  target_type: string;
  target_value: string;
  category: string;
  details: string;
  reporter_user: string;
  reporter_ip_hash: string;
  status: string;
  admin_note: string;
  created_at: string;
  updated_at: string;
}

function mapD1ReportRow(row: D1AbuseReportRow): AbuseReportRecord {
  const safeTargetType: AbuseReportTargetType =
    row.target_type === 'sender_email' ||
    row.target_type === 'sender_domain' ||
    row.target_type === 'bio_page'
      ? row.target_type
      : 'shortlink_slug';
  return {
    id: row.id,
    service: (isValidReportService(row.service) ? row.service : 'vz_links_shortlink') as AbuseReportService,
    targetType: safeTargetType,
    targetValue: row.target_value,
    category: (isValidReportCategory(row.category) ? row.category : 'other') as AbuseReportCategory,
    details: row.details || '',
    reporterUser: row.reporter_user || 'anonymous',
    reporterIpHash: row.reporter_ip_hash || 'unknown',
    status: (isValidReportStatus(row.status) ? row.status : 'open') as AbuseReportStatus,
    adminNote: row.admin_note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

async function saveAbuseReport(env: WorkerEnv, report: AbuseReportRecord): Promise<void> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        `INSERT INTO abuse_reports (
          id, service, target_type, target_value,
          category, details, reporter_user, reporter_ip_hash,
          status, admin_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          report.id,
          report.service,
          report.targetType,
          report.targetValue,
          report.category,
          report.details,
          report.reporterUser,
          report.reporterIpHash,
          report.status,
          report.adminNote,
          report.createdAt,
          report.updatedAt
        )
        .run();
    } catch (err) {
      logError('d1_save_abuse_report_failed', err, { reportId: report.id });
    }
  }

  if (env.LINKS_KV) {
    try {
      await env.LINKS_KV.put(`report:${report.id}`, JSON.stringify(report));
      const idx = (await env.LINKS_KV.get<string[]>('report_idx:all', 'json')) || [];
      const nextIdx = [report.id, ...idx.filter((id) => id !== report.id)].slice(0, 300);
      await env.LINKS_KV.put('report_idx:all', JSON.stringify(nextIdx));
    } catch (err) {
      logError('kv_save_abuse_report_failed', err, { reportId: report.id });
    }
  }
}

async function listAbuseReports(
  env: WorkerEnv,
  filters?: { status?: AbuseReportStatus | 'all'; service?: AbuseReportService | 'all'; limit?: number }
): Promise<{ items: AbuseReportRecord[]; allItems: AbuseReportRecord[] }> {
  const limit = Math.min(200, Math.max(1, filters?.limit ?? 100));
  let allItems: AbuseReportRecord[] = [];

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const res = await env.LINKS_DB.prepare(
        `SELECT id, service, target_type, target_value,
                category, details, reporter_user, reporter_ip_hash,
                status, admin_note, created_at, updated_at
         FROM abuse_reports
         ORDER BY created_at DESC
         LIMIT 300`
      ).all<D1AbuseReportRow>();
      allItems = (res.results || []).map(mapD1ReportRow);
    } catch (err) {
      logError('d1_list_abuse_reports_failed', err);
    }
  } else if (env.LINKS_KV) {
    try {
      const idx = (await env.LINKS_KV.get<string[]>('report_idx:all', 'json')) || [];
      const fetched = await Promise.all(
        idx.slice(0, 200).map((id) => env.LINKS_KV!.get<AbuseReportRecord>(`report:${id}`, 'json'))
      );
      allItems = fetched.filter((x): x is AbuseReportRecord => Boolean(x && x.id));
    } catch (err) {
      logError('kv_list_abuse_reports_failed', err);
    }
  }

  const filtered = allItems
    .filter((item) => {
      if (filters?.status && filters.status !== 'all' && item.status !== filters.status) {
        return false;
      }
      if (filters?.service && filters.service !== 'all' && item.service !== filters.service) {
        return false;
      }
      return true;
    })
    .slice(0, limit);

  return { items: filtered, allItems };
}

async function getAbuseReportById(
  env: WorkerEnv,
  reportId: string
): Promise<AbuseReportRecord | null> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const row = await env.LINKS_DB.prepare(
        `SELECT id, service, target_type, target_value,
                category, details, reporter_user, reporter_ip_hash,
                status, admin_note, created_at, updated_at
         FROM abuse_reports
         WHERE id = ?`
      )
        .bind(reportId)
        .first<D1AbuseReportRow>();
      if (row) return mapD1ReportRow(row);
    } catch (err) {
      logError('d1_get_abuse_report_failed', err, { reportId });
    }
  }

  if (env.LINKS_KV) {
    try {
      const item = await env.LINKS_KV.get<AbuseReportRecord>(`report:${reportId}`, 'json');
      if (item && item.id) return item;
    } catch (err) {
      logError('kv_get_abuse_report_failed', err, { reportId });
    }
  }

  return null;
}

async function updateAbuseReportRecord(
  env: WorkerEnv,
  reportId: string,
  patch: { status?: AbuseReportStatus; adminNote?: string }
): Promise<AbuseReportRecord | null> {
  const existing = await getAbuseReportById(env, reportId);
  if (!existing) return null;

  const updated: AbuseReportRecord = {
    ...existing,
    status: patch.status ?? existing.status,
    adminNote:
      typeof patch.adminNote === 'string'
        ? stripHeaderInjection(patch.adminNote, 400)
        : existing.adminNote,
    updatedAt: new Date().toISOString(),
  };

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        `UPDATE abuse_reports
         SET status = ?, admin_note = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(updated.status, updated.adminNote, updated.updatedAt, updated.id)
        .run();
    } catch (err) {
      logError('d1_update_abuse_report_failed', err, { reportId });
    }
  }

  if (env.LINKS_KV) {
    try {
      await env.LINKS_KV.put(`report:${updated.id}`, JSON.stringify(updated));
    } catch (err) {
      logError('kv_update_abuse_report_failed', err, { reportId });
    }
  }

  return updated;
}

async function incrementShortlinkClick(
  env: WorkerEnv,
  slug: string,
  meta?: {
    isBot?: boolean;
    category?: VisitorClickCategory;
    country?: string | null;
    targetHost?: string;
    pathKind?: 'root' | 'legacy_s';
  }
): Promise<void> {
  const isBot = Boolean(meta?.isBot);
  const category = meta?.category || (isBot ? 'crawler' : 'human');

  // 1. Optional non-blocking Cloudflare Workers Analytics Engine (unlimited writes/sec, zero KV write quota)
  if (env.LINKS_ANALYTICS) {
    try {
      env.LINKS_ANALYTICS.writeDataPoint({
        blobs: [
          slug.slice(0, 64),
          (meta?.targetHost || 'unknown').slice(0, 128),
          category,
          (meta?.country || 'XX').slice(0, 8),
          meta?.pathKind || 'root',
        ],
        doubles: [1],
        indexes: [slug.slice(0, 64)],
      });
    } catch (err) {
      logError('analytics_engine_click_write_failed', err, { slug });
    }
  }

  // 2. Skip D1 counter writes for messaging link-previewers, prefetch hints, and crawlers
  if (isBot) {
    return;
  }

  // 3. Increment human click counter strictly in D1 (never call KV.put() per click to avoid 1 write/sec KV limits)
  if (!env.LINKS_DB) {
    return;
  }

  const now = new Date().toISOString();
  try {
    if (await ensureLinksD1Schema(env)) {
      await env.LINKS_DB.prepare(
        'UPDATE shortlinks SET clicks = clicks + 1, last_clicked_at = ? WHERE slug = ?'
      )
        .bind(now, slug)
        .run();
    }
  } catch (err) {
    logError('shortlink_click_increment_failed', err, { slug });
  }
}

async function getBioWorkspaceFromStorage(
  env: WorkerEnv,
  username: string,
  options?: { useEdgeCache?: boolean; ctx?: ExecutionContext }
): Promise<BioWorkspaceData | null> {
  const useEdgeCache = Boolean(options?.useEdgeCache);
  if (useEdgeCache) {
    const isolateHit = getBoundedIsolateCache(bioIsolateCache, username);
    if (isolateHit) {
      return isolateHit;
    }
    const edgeHit = await readEdgeCacheJson<BioWorkspaceData>(buildBioEdgeCacheUrl(username));
    if (edgeHit && typeof edgeHit === 'object' && Array.isArray(edgeHit.pages)) {
      setBoundedIsolateCache(
        bioIsolateCache,
        username,
        edgeHit,
        BIO_ISOLATE_CACHE_TTL_MS,
        BIO_ISOLATE_CACHE_MAX_ENTRIES
      );
      return edgeHit;
    }
  }

  let workspace: BioWorkspaceData | null = null;
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const profile = await env.LINKS_DB.prepare(
        'SELECT username, display_name, headline, bio, avatar_url, socials_json, indexing_mode, is_deactivated, deactivated_at, updated_at FROM bio_profiles WHERE username = ? LIMIT 1'
      )
        .bind(username)
        .first<{
          username: string;
          display_name: string;
          headline: string;
          bio: string;
          avatar_url: string;
          socials_json: string;
          indexing_mode?: string | null;
          is_deactivated?: number;
          deactivated_at?: string | null;
          updated_at: string;
        }>();

      if (profile) {
        const [pagesRes, linksRes] = await Promise.all([
          env.LINKS_DB.prepare(
            'SELECT id, page_slug, title, description, avatar_url, theme_id, button_style, show_socials, is_published, qr_design_json, updated_at FROM bio_pages WHERE username = ? ORDER BY CASE WHEN page_slug = "" THEN 0 ELSE 1 END, page_slug ASC'
          )
            .bind(username)
            .all<{
              id: string;
              page_slug: string;
              title: string;
              description: string;
              avatar_url?: string;
              theme_id: string;
              button_style: string;
              show_socials: number;
              is_published: number;
              qr_design_json?: string;
              updated_at: string;
            }>(),
          env.LINKS_DB.prepare(
            'SELECT id, page_id, title, subtitle, url, sort_order, enabled, clicks FROM bio_links WHERE username = ? ORDER BY sort_order ASC'
          )
            .bind(username)
            .all<{
              id: string;
              page_id: string;
              title: string;
              subtitle: string;
              url: string;
              sort_order: number;
              enabled: number;
              clicks: number;
            }>(),
        ]);

        const linksByPage = new Map<string, BioLinkItem[]>();
        for (const l of linksRes.results || []) {
          const list = linksByPage.get(l.page_id) || [];
          list.push({
            id: l.id,
            title: l.title,
            subtitle: l.subtitle || '',
            url: l.url,
            sortOrder: Number(l.sort_order) || 0,
            enabled: Boolean(l.enabled),
            clicks: Math.max(0, Number(l.clicks) || 0),
          });
          linksByPage.set(l.page_id, list);
        }

        let parsedSocials: unknown = {};
        try {
          parsedSocials = JSON.parse(profile.socials_json || '{}');
        } catch {
          parsedSocials = {};
        }

        const pages: BioPageRecord[] = (pagesRes.results || []).map((p) => {
          const themeId = isValidBioThemeId(p.theme_id) ? p.theme_id : 'midnight_slate';
          let qrDesign: BioQrDesignConfig | undefined;
          if (typeof p.qr_design_json === 'string' && p.qr_design_json.trim().startsWith('{')) {
            try {
              const parsedQr = JSON.parse(p.qr_design_json);
              qrDesign = sanitizeBioQrDesign(
                parsedQr,
                getDefaultQrDesignForTheme(
                  themeId,
                  p.page_slug ? `${username}.imy.li/${p.page_slug}` : `${username}.imy.li`
                )
              );
            } catch {
              qrDesign = undefined;
            }
          }
          return {
            id: p.id,
            pageSlug: p.page_slug || '',
            title: p.title || profile.display_name || username,
            description: p.description || '',
            avatarUrl: sanitizeBioAvatarUrl(p.avatar_url || ''),
            themeId,
            buttonStyle: isValidButtonStyle(p.button_style) ? p.button_style : 'rounded',
            showSocials: Boolean(p.show_socials),
            isPublished: Boolean(p.is_published),
            ...(qrDesign ? { qrDesign } : {}),
            links: linksByPage.get(p.id) || [],
            updatedAt: p.updated_at || profile.updated_at,
          };
        });

        workspace = {
          username: profile.username,
          displayName: profile.display_name || username,
          headline: profile.headline || '',
          bio: profile.bio || '',
          avatarUrl: sanitizeBioAvatarUrl(profile.avatar_url || ''),
          socials: sanitizeSocialsMap(parsedSocials),
          pages,
          indexingMode: sanitizeBioIndexingMode(profile.indexing_mode),
          isDeactivated: Boolean(profile.is_deactivated),
          deactivatedAt: profile.deactivated_at || null,
          updatedAt: profile.updated_at,
          configured: true,
        };
      }
    } catch (err) {
      logError('d1_get_bio_failed', err, { username });
    }
  }

  if (!workspace && env.LINKS_KV) {
    const raw = await env.LINKS_KV.get<BioWorkspaceData>(`bio:${username}`, 'json');
    if (raw && typeof raw === 'object' && Array.isArray(raw.pages)) {
      workspace = {
        ...raw,
        username,
        indexingMode: sanitizeBioIndexingMode(raw.indexingMode),
        isDeactivated: raw.isDeactivated === true,
        deactivatedAt: raw.isDeactivated ? raw.deactivatedAt || null : null,
        configured: true,
      };
    }
  }

  if (workspace && useEdgeCache) {
    setBoundedIsolateCache(
      bioIsolateCache,
      username,
      workspace,
      BIO_ISOLATE_CACHE_TTL_MS,
      BIO_ISOLATE_CACHE_MAX_ENTRIES
    );
    writeEdgeCacheJson(
      buildBioEdgeCacheUrl(username),
      workspace,
      BIO_EDGE_CACHE_TTL_SECONDS,
      options?.ctx
    );
  }

  return workspace;
}

async function saveBioWorkspaceToStorage(
  env: WorkerEnv,
  username: string,
  rawInput: unknown
): Promise<BioWorkspaceData> {
  const existing = await getBioWorkspaceFromStorage(env, username);
  const existingClicks = new Map<string, number>();
  if (existing) {
    for (const p of existing.pages) {
      for (const l of p.links) {
        existingClicks.set(l.id, l.clicks);
      }
    }
  }

  const sanitized = sanitizeBioWorkspaceInput(username, rawInput, existingClicks);

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const stmts: D1PreparedStatement[] = [
        env.LINKS_DB.prepare(
          'INSERT INTO bio_profiles (username, display_name, headline, bio, avatar_url, socials_json, indexing_mode, is_deactivated, deactivated_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET display_name = excluded.display_name, headline = excluded.headline, bio = excluded.bio, avatar_url = excluded.avatar_url, socials_json = excluded.socials_json, indexing_mode = excluded.indexing_mode, is_deactivated = excluded.is_deactivated, deactivated_at = excluded.deactivated_at, updated_at = excluded.updated_at'
        ).bind(
          sanitized.username,
          sanitized.displayName,
          sanitized.headline,
          sanitized.bio,
          sanitized.avatarUrl,
          JSON.stringify(sanitized.socials),
          sanitizeBioIndexingMode(sanitized.indexingMode),
          sanitized.isDeactivated ? 1 : 0,
          sanitized.deactivatedAt || null,
          sanitized.updatedAt
        ),
        env.LINKS_DB.prepare('DELETE FROM bio_links WHERE username = ?').bind(sanitized.username),
        env.LINKS_DB.prepare('DELETE FROM bio_pages WHERE username = ?').bind(sanitized.username),
      ];

      for (const page of sanitized.pages) {
        stmts.push(
          env.LINKS_DB.prepare(
            'INSERT INTO bio_pages (id, username, page_slug, title, description, avatar_url, theme_id, button_style, show_socials, is_published, qr_design_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(
            page.id,
            sanitized.username,
            page.pageSlug,
            page.title,
            page.description,
            page.avatarUrl || '',
            page.themeId,
            page.buttonStyle,
            page.showSocials ? 1 : 0,
            page.isPublished ? 1 : 0,
            page.qrDesign ? JSON.stringify(page.qrDesign) : '',
            page.updatedAt,
            page.updatedAt
          )
        );

        for (const link of page.links) {
          stmts.push(
            env.LINKS_DB.prepare(
              'INSERT INTO bio_links (id, page_id, username, title, subtitle, url, sort_order, enabled, clicks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              link.id,
              page.id,
              sanitized.username,
              link.title,
              link.subtitle,
              link.url,
              link.sortOrder,
              link.enabled ? 1 : 0,
              link.clicks,
              sanitized.updatedAt
            )
          );
        }
      }

      await env.LINKS_DB.batch(stmts);
      await invalidateBioEdgeCache(sanitized.username);
      return sanitized;
    } catch (err) {
      logError('d1_save_bio_failed', err, { username: sanitized.username });
      if (!env.LINKS_KV) throw err;
    }
  }

  if (env.LINKS_KV) {
    await env.LINKS_KV.put(`bio:${sanitized.username}`, JSON.stringify(sanitized));
  }

  await invalidateBioEdgeCache(sanitized.username);
  return sanitized;
}

async function incrementBioLinkClickInStorage(
  env: WorkerEnv,
  username: string,
  pageSlug: string,
  linkId: string
): Promise<number | null> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const upd = await env.LINKS_DB.prepare(
        'UPDATE bio_links SET clicks = clicks + 1 WHERE id = ? AND username = ?'
      )
        .bind(linkId, username)
        .run();
      if ((upd.meta?.changes ?? 0) > 0) {
        const row = await env.LINKS_DB.prepare(
          'SELECT clicks FROM bio_links WHERE id = ? AND username = ? LIMIT 1'
        )
          .bind(linkId, username)
          .first<{ clicks: number }>();
        return row ? Number(row.clicks) || 0 : null;
      }
    } catch (err) {
      logError('d1_bio_click_failed', err, { username, linkId });
    }
  }

  if (env.LINKS_KV) {
    const raw = await env.LINKS_KV.get<BioWorkspaceData>(`bio:${username}`, 'json');
    if (!raw || !Array.isArray(raw.pages)) return null;
    let updatedClicks: number | null = null;
    const nextPages = raw.pages.map((p) => {
      if (p.pageSlug !== pageSlug) return p;
      return {
        ...p,
        links: p.links.map((l) => {
          if (l.id !== linkId) return l;
          updatedClicks = l.clicks + 1;
          return { ...l, clicks: updatedClicks };
        }),
      };
    });
    if (updatedClicks !== null) {
      await env.LINKS_KV.put(
        `bio:${username}`,
        JSON.stringify({ ...raw, pages: nextPages })
      );
    }
    return updatedClicks;
  }

  return null;
}

type MediaStorageEngine = 'cloudflare-r2' | 'cloudflare-d1' | 'cloudflare-kv' | 'none';

function getMediaStorageEngine(env: WorkerEnv): MediaStorageEngine {
  if (env.LINKS_MEDIA_R2) return 'cloudflare-r2';
  if (env.LINKS_DB) return 'cloudflare-d1';
  if (env.LINKS_KV) return 'cloudflare-kv';
  return 'none';
}

function buildAvatarStorageKey(username: string, pageSlug: string): string {
  return pageSlug ? `avatars/${username}/page-${pageSlug}` : `avatars/${username}/main`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function readBoundedBinary(
  request: Request,
  maxBytes = AVATAR_MAX_BYTES
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Ukuran foto terlalu besar (maks ${Math.round(maxBytes / 1024)} KB setelah kompresi AVIF).`,
    };
  }
  if (!request.body) {
    return { ok: false, status: 400, error: 'Data biner gambar diperlukan.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return {
            ok: false,
            status: 413,
            error: `Ukuran foto melebihi batas ${Math.round(maxBytes / 1024)} KB.`,
          };
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

async function putAvatarToStorage(
  env: WorkerEnv,
  username: string,
  pageSlug: string,
  bytes: Uint8Array,
  contentType: string
): Promise<MediaStorageEngine> {
  const key = buildAvatarStorageKey(username, pageSlug);
  const now = new Date().toISOString();

  if (env.LINKS_MEDIA_R2) {
    await env.LINKS_MEDIA_R2.put(key, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        username,
        pageSlug,
        updatedAt: now,
      },
    });
    return 'cloudflare-r2';
  }

  const dataBase64 = uint8ToBase64(bytes);

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        'INSERT INTO bio_avatars (avatar_key, username, page_slug, content_type, data_base64, byte_size, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(avatar_key) DO UPDATE SET content_type = excluded.content_type, data_base64 = excluded.data_base64, byte_size = excluded.byte_size, updated_at = excluded.updated_at'
      )
        .bind(key, username, pageSlug, contentType, dataBase64, bytes.byteLength, now)
        .run();
      return 'cloudflare-d1';
    } catch (err) {
      logError('d1_put_avatar_failed', err, { key });
    }
  }

  if (env.LINKS_KV) {
    await env.LINKS_KV.put(
      `avatar:${key}`,
      JSON.stringify({
        contentType,
        dataBase64,
        byteSize: bytes.byteLength,
        updatedAt: now,
      })
    );
    return 'cloudflare-kv';
  }

  return 'none';
}

const SAFE_STORED_AVATAR_MIMES = new Set([
  'image/avif',
  'image/webp',
  'image/png',
  'image/jpeg',
  'image/gif',
]);

function normalizeStoredAvatarContentType(raw?: string): string {
  if (raw && SAFE_STORED_AVATAR_MIMES.has(raw.toLowerCase())) {
    return raw.toLowerCase();
  }
  return 'image/avif';
}

async function getAvatarFromStorage(
  env: WorkerEnv,
  username: string,
  pageSlug: string
): Promise<{ body: ArrayBuffer | ReadableStream; contentType: string } | null> {
  const key = buildAvatarStorageKey(username, pageSlug);

  if (env.LINKS_MEDIA_R2) {
    const obj = await env.LINKS_MEDIA_R2.get(key);
    if (obj && obj.body) {
      const ct = normalizeStoredAvatarContentType(obj.httpMetadata?.contentType);
      return { body: obj.body, contentType: ct };
    }
  }

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const row = await env.LINKS_DB.prepare(
        'SELECT content_type, data_base64 FROM bio_avatars WHERE avatar_key = ? LIMIT 1'
      )
        .bind(key)
        .first<{ content_type: string; data_base64: string }>();
      if (row && row.data_base64) {
        const ct = normalizeStoredAvatarContentType(row.content_type);
        const bytes = base64ToUint8(row.data_base64);
        return { body: bytes.buffer as ArrayBuffer, contentType: ct };
      }
    } catch (err) {
      logError('d1_get_avatar_failed', err, { key });
    }
  }

  if (env.LINKS_KV) {
    const raw = await env.LINKS_KV.get<{
      contentType?: string;
      dataBase64?: string;
    }>(`avatar:${key}`, 'json');
    if (raw?.dataBase64) {
      const ct = normalizeStoredAvatarContentType(raw.contentType);
      const bytes = base64ToUint8(raw.dataBase64);
      return { body: bytes.buffer as ArrayBuffer, contentType: ct };
    }
  }

  return null;
}

async function deleteAvatarFromStorage(
  env: WorkerEnv,
  username: string,
  pageSlug: string
): Promise<void> {
  const key = buildAvatarStorageKey(username, pageSlug);
  const tasks: Promise<unknown>[] = [];
  if (env.LINKS_MEDIA_R2) {
    tasks.push(env.LINKS_MEDIA_R2.delete(key));
  }
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    tasks.push(
      env.LINKS_DB.prepare('DELETE FROM bio_avatars WHERE avatar_key = ?').bind(key).run()
    );
  }
  if (env.LINKS_KV) {
    tasks.push(env.LINKS_KV.delete(`avatar:${key}`));
  }
  await Promise.allSettled(tasks);
}

async function getBioDeleteCooldown(
  env: WorkerEnv,
  username: string
): Promise<BioDeleteCooldownInfo> {
  const nowMs = Date.now();
  const empty: BioDeleteCooldownInfo = {
    active: false,
    deletedAt: null,
    unlockAt: null,
    remainingMs: 0,
  };

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const row = await env.LINKS_DB.prepare(
        'SELECT deleted_at, unlock_at FROM bio_delete_cooldowns WHERE username = ? LIMIT 1'
      )
        .bind(username)
        .first<{ deleted_at: string; unlock_at: string }>();
      if (row) {
        const unlockMs = new Date(row.unlock_at).getTime();
        if (Number.isFinite(unlockMs) && unlockMs > nowMs) {
          return {
            active: true,
            deletedAt: row.deleted_at,
            unlockAt: row.unlock_at,
            remainingMs: unlockMs - nowMs,
          };
        }
        await env.LINKS_DB.prepare('DELETE FROM bio_delete_cooldowns WHERE username = ?')
          .bind(username)
          .run();
      }
    } catch (err) {
      logError('d1_get_cooldown_failed', err, { username });
    }
  }

  if (env.LINKS_KV) {
    const rec = await env.LINKS_KV.get<{ deletedAt?: string; unlockAt?: string }>(
      `cooldown:bio:${username}`,
      'json'
    );
    if (rec?.unlockAt) {
      const unlockMs = new Date(rec.unlockAt).getTime();
      if (Number.isFinite(unlockMs) && unlockMs > nowMs) {
        return {
          active: true,
          deletedAt: rec.deletedAt || null,
          unlockAt: rec.unlockAt,
          remainingMs: unlockMs - nowMs,
        };
      }
      await env.LINKS_KV.delete(`cooldown:bio:${username}`);
    }
  }

  return empty;
}

async function hardDeleteBioProfileAndSetCooldown(
  env: WorkerEnv,
  username: string
): Promise<BioDeleteCooldownInfo> {
  const now = new Date();
  const deletedAt = now.toISOString();
  const unlockAt = new Date(now.getTime() + BIO_DELETE_COOLDOWN_MS).toISOString();

  // 1. Delete all avatars for this user across R2, D1, and KV
  if (env.LINKS_MEDIA_R2) {
    try {
      const listed = await env.LINKS_MEDIA_R2.list({ prefix: `avatars/${username}/` });
      if (listed.objects.length > 0) {
        await env.LINKS_MEDIA_R2.delete(listed.objects.map((o) => o.key));
      }
    } catch (err) {
      logError('bio_hard_delete_r2_failed', err, { username });
    }
  }

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.batch([
        env.LINKS_DB.prepare('DELETE FROM bio_links WHERE username = ?').bind(username),
        env.LINKS_DB.prepare('DELETE FROM bio_pages WHERE username = ?').bind(username),
        env.LINKS_DB.prepare('DELETE FROM bio_profiles WHERE username = ?').bind(username),
        env.LINKS_DB.prepare('DELETE FROM bio_avatars WHERE username = ?').bind(username),
        env.LINKS_DB.prepare(
          'INSERT INTO bio_delete_cooldowns (username, deleted_at, unlock_at) VALUES (?, ?, ?) ON CONFLICT(username) DO UPDATE SET deleted_at = excluded.deleted_at, unlock_at = excluded.unlock_at'
        ).bind(username, deletedAt, unlockAt),
      ]);
    } catch (err) {
      logError('d1_hard_delete_bio_failed', err, { username });
    }
  }

  if (env.LINKS_KV) {
    await env.LINKS_KV.delete(`bio:${username}`);
    try {
      const avatarKeys = await env.LINKS_KV.list({ prefix: `avatar:avatars/${username}/` });
      await Promise.allSettled(avatarKeys.keys.map((k) => env.LINKS_KV!.delete(k.name)));
    } catch {
      // Ignore KV list errors
    }
    await env.LINKS_KV.put(
      `cooldown:bio:${username}`,
      JSON.stringify({ deletedAt, unlockAt }),
      { expirationTtl: BIO_DELETE_COOLDOWN_SECONDS }
    );
  }

  await invalidateBioEdgeCache(username);

  return {
    active: true,
    deletedAt,
    unlockAt,
    remainingMs: BIO_DELETE_COOLDOWN_MS,
  };
}

async function purgeExpiredRecycleBinD1(env: WorkerEnv): Promise<number> {
  if (!env.LINKS_DB || !(await ensureLinksD1Schema(env))) return 0;
  try {
    const nowIso = new Date().toISOString();
    const res = await env.LINKS_DB.prepare('DELETE FROM links_recycle_bin WHERE expires_at <= ?')
      .bind(nowIso)
      .run();
    return Number(res.meta?.changes) || 0;
  } catch (err) {
    logError('d1_purge_recycle_bin_failed', err);
    return 0;
  }
}

async function purgeExpiredBioCooldownsD1(env: WorkerEnv): Promise<number> {
  if (!env.LINKS_DB || !(await ensureLinksD1Schema(env))) return 0;
  try {
    const nowIso = new Date().toISOString();
    const res = await env.LINKS_DB.prepare('DELETE FROM bio_delete_cooldowns WHERE unlock_at <= ?')
      .bind(nowIso)
      .run();
    return Number(res.meta?.changes) || 0;
  } catch (err) {
    logError('d1_purge_bio_cooldowns_failed', err);
    return 0;
  }
}

async function purgeExpiredEphemeralR2Attachments(
  env: WorkerEnv
): Promise<{ scanned: number; deleted: number }> {
  if (!env.LINKS_MEDIA_R2) {
    return { scanned: 0, deleted: 0 };
  }
  const nowMs = Date.now();
  let scanned = 0;
  let deleted = 0;
  let cursor: string | undefined;

  try {
    while (scanned < CRON_R2_EPHEMERAL_MAX_SCAN) {
      const pageLimit = Math.min(100, CRON_R2_EPHEMERAL_MAX_SCAN - scanned);
      const listed = await env.LINKS_MEDIA_R2.list({
        prefix: 'mail-ephemeral/',
        limit: pageLimit,
        cursor,
        include: ['customMetadata'],
      });
      if (!listed.objects || listed.objects.length === 0) break;

      scanned += listed.objects.length;
      const expiredKeys: string[] = [];

      for (const obj of listed.objects) {
        const metaExpires = obj.customMetadata?.expiresAt;
        const metaExpMs = metaExpires ? Date.parse(metaExpires) : Number.NaN;
        const uploadedMs = obj.uploaded instanceof Date ? obj.uploaded.getTime() : Number.NaN;
        const isExpiredByMeta = Number.isFinite(metaExpMs) && metaExpMs <= nowMs;
        const isExpiredByAge =
          !Number.isFinite(metaExpMs) &&
          Number.isFinite(uploadedMs) &&
          uploadedMs + MAIL_ATTACHMENT_TTL_MS <= nowMs;

        if (isExpiredByMeta || isExpiredByAge) {
          expiredKeys.push(obj.key);
        }
      }

      if (expiredKeys.length > 0) {
        await env.LINKS_MEDIA_R2.delete(expiredKeys);
        deleted += expiredKeys.length;
      }

      if (!listed.truncated || !listed.cursor) break;
      cursor = listed.cursor;
    }
  } catch (err) {
    logError('r2_cron_purge_ephemeral_failed', err, { scanned, deleted });
  }

  return { scanned, deleted };
}

async function runScheduledMaintenance(env: WorkerEnv, cron: string): Promise<void> {
  const startedAt = Date.now();
  const [purgedRecycleBinRows, purgedBioCooldownRows, r2Summary] = await Promise.all([
    purgeExpiredRecycleBinD1(env),
    purgeExpiredBioCooldownsD1(env),
    purgeExpiredEphemeralR2Attachments(env),
  ]);
  logInfo('cron_maintenance_completed', {
    cron,
    purgedRecycleBinRows,
    purgedBioCooldownRows,
    scannedR2Ephemeral: r2Summary.scanned,
    deletedR2Ephemeral: r2Summary.deleted,
    durationMs: Date.now() - startedAt,
  });
}

async function addItemToRecycleBin(
  env: WorkerEnv,
  ownerUser: string,
  itemType: RecycleBinItemType,
  label: string,
  summary: string,
  payload: Record<string, unknown>
): Promise<RecycleBinRecord> {
  const now = new Date();
  const record: RecycleBinRecord = {
    id: generateSecureId('rb'),
    ownerUser,
    itemType,
    label: label.trim().slice(0, 140),
    summary: summary.trim().slice(0, 260),
    payload,
    deletedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + RECYCLE_BIN_RETENTION_MS).toISOString(),
  };

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        'INSERT INTO links_recycle_bin (id, owner_user, item_type, label, summary, payload_json, deleted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(
          record.id,
          record.ownerUser,
          record.itemType,
          record.label,
          record.summary,
          JSON.stringify(record.payload),
          record.deletedAt,
          record.expiresAt
        )
        .run();
      return record;
    } catch (err) {
      logError('d1_add_recycle_bin_failed', err, { ownerUser, itemType });
      if (!env.LINKS_KV) throw err;
    }
  }

  if (env.LINKS_KV) {
    await env.LINKS_KV.put(
      `recycle:${ownerUser}:${record.id}`,
      JSON.stringify(record),
      { expirationTtl: RECYCLE_BIN_TTL_SECONDS }
    );
  }

  return record;
}

async function listRecycleBinItems(
  env: WorkerEnv,
  ownerUser: string
): Promise<RecycleBinRecord[]> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const merged = new Map<string, RecycleBinRecord>();

  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const res = await env.LINKS_DB.prepare(
        'SELECT id, owner_user, item_type, label, summary, payload_json, deleted_at, expires_at FROM links_recycle_bin WHERE owner_user = ? AND expires_at > ? ORDER BY deleted_at DESC LIMIT 100'
      )
        .bind(ownerUser, nowIso)
        .all<{
          id: string;
          owner_user: string;
          item_type: string;
          label: string;
          summary: string;
          payload_json: string;
          deleted_at: string;
          expires_at: string;
        }>();

      for (const row of res.results || []) {
        let parsedPayload: Record<string, unknown> = {};
        try {
          parsedPayload = JSON.parse(row.payload_json || '{}');
        } catch {
          parsedPayload = {};
        }
        merged.set(row.id, {
          id: row.id,
          ownerUser: row.owner_user,
          itemType:
            row.item_type === 'bio_page' || row.item_type === 'shortlink'
              ? row.item_type
              : 'bio_link',
          label: row.label,
          summary: row.summary,
          payload: parsedPayload,
          deletedAt: row.deleted_at,
          expiresAt: row.expires_at,
        });
      }
    } catch (err) {
      logError('d1_list_recycle_bin_failed', err, { ownerUser });
    }
  }

  if (env.LINKS_KV) {
    try {
      const listed = await env.LINKS_KV.list({ prefix: `recycle:${ownerUser}:`, limit: 100 });
      const rows = await Promise.all(
        listed.keys.map((k) => env.LINKS_KV!.get<RecycleBinRecord>(k.name, 'json'))
      );
      for (const r of rows) {
        if (r && r.id && new Date(r.expiresAt).getTime() > nowMs && !merged.has(r.id)) {
          merged.set(r.id, r);
        }
      }
    } catch (err) {
      logError('kv_list_recycle_bin_failed', err, { ownerUser });
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime())
    .slice(0, 100);
}

async function getRecycleBinItem(
  env: WorkerEnv,
  ownerUser: string,
  id: string
): Promise<RecycleBinRecord | null> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await purgeExpiredRecycleBinD1(env);
      const row = await env.LINKS_DB.prepare(
        'SELECT id, owner_user, item_type, label, summary, payload_json, deleted_at, expires_at FROM links_recycle_bin WHERE id = ? AND owner_user = ? LIMIT 1'
      )
        .bind(id, ownerUser)
        .first<{
          id: string;
          owner_user: string;
          item_type: string;
          label: string;
          summary: string;
          payload_json: string;
          deleted_at: string;
          expires_at: string;
        }>();
      if (row) {
        let parsedPayload: Record<string, unknown> = {};
        try {
          parsedPayload = JSON.parse(row.payload_json || '{}');
        } catch {
          parsedPayload = {};
        }
        return {
          id: row.id,
          ownerUser: row.owner_user,
          itemType:
            row.item_type === 'bio_page' || row.item_type === 'shortlink'
              ? row.item_type
              : 'bio_link',
          label: row.label,
          summary: row.summary,
          payload: parsedPayload,
          deletedAt: row.deleted_at,
          expiresAt: row.expires_at,
        };
      }
    } catch (err) {
      logError('d1_get_recycle_bin_failed', err, { ownerUser, id });
    }
  }

  if (env.LINKS_KV) {
    const item = await env.LINKS_KV.get<RecycleBinRecord>(
      `recycle:${ownerUser}:${id}`,
      'json'
    );
    if (!item || new Date(item.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    return item;
  }

  return null;
}

async function hardDeleteRecycleBinItem(
  env: WorkerEnv,
  ownerUser: string,
  id: string
): Promise<void> {
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      await env.LINKS_DB.prepare(
        'DELETE FROM links_recycle_bin WHERE id = ? AND owner_user = ?'
      )
        .bind(id, ownerUser)
        .run();
    } catch (err) {
      logError('d1_delete_recycle_bin_failed', err, { ownerUser, id });
    }
  }
  if (env.LINKS_KV) {
    await env.LINKS_KV.delete(`recycle:${ownerUser}:${id}`);
  }
}

async function emptyRecycleBinForOwner(
  env: WorkerEnv,
  ownerUser: string
): Promise<number> {
  let purgedCount = 0;
  if (env.LINKS_DB && (await ensureLinksD1Schema(env))) {
    try {
      const countRow = await env.LINKS_DB.prepare(
        'SELECT COUNT(*) as total FROM links_recycle_bin WHERE owner_user = ?'
      )
        .bind(ownerUser)
        .first<{ total: number }>();
      purgedCount = Number(countRow?.total) || 0;
      await env.LINKS_DB.prepare('DELETE FROM links_recycle_bin WHERE owner_user = ?')
        .bind(ownerUser)
        .run();
    } catch (err) {
      logError('d1_empty_recycle_bin_failed', err, { ownerUser });
    }
  }
  if (env.LINKS_KV) {
    const listed = await env.LINKS_KV.list({ prefix: `recycle:${ownerUser}:`, limit: 200 });
    purgedCount = Math.max(purgedCount, listed.keys.length);
    await Promise.allSettled(listed.keys.map((k) => env.LINKS_KV!.delete(k.name)));
  }
  return purgedCount;
}

function getWorkerOidcDomain(env: WorkerEnv): string {
  return normalizeOidcDomain(env.VZ_OIDC_ISSUER || env.AUTH0_DOMAIN || 'accounts.vz.gay');
}

function getWorkerOidcClientId(env: WorkerEnv): string {
  return (env.VZ_OIDC_CLIENT_ID || VZ_DEFAULT_OIDC_CLIENT_ID).trim() || VZ_DEFAULT_OIDC_CLIENT_ID;
}

function getSessionKv(env: WorkerEnv): KVNamespace | null {
  return env.MAIL_TRANSIT_KV || env.LINKS_KV || null;
}

async function loadWorkerSessionRecord(
  request: Request,
  env: WorkerEnv
): Promise<{ rawToken: string; sessionKey: string; session: VzStoredSession } | null> {
  const kv = getSessionKv(env);
  if (!kv) return null;
  const rawToken = readSessionTokenFromCookieHeader(request.headers.get('Cookie'));
  if (!rawToken) return null;
  const sessionKey = `vz_sess:${await sha256Hex(rawToken)}`;
  const stored = (await kv.get(sessionKey, 'json').catch(() => null)) as VzStoredSession | null;
  if (!stored || !stored.user || !stored.user.sub) {
    return null;
  }
  if (stored.expiresAt && new Date(stored.expiresAt).getTime() <= Date.now()) {
    await kv.delete(sessionKey).catch(() => {});
    return null;
  }
  return { rawToken, sessionKey, session: stored };
}

async function loadWorkerSessionIdentity(
  request: Request,
  env: WorkerEnv
): Promise<VerifiedAuth0Identity | null> {
  const record = await loadWorkerSessionRecord(request, env);
  return record ? record.session.user : null;
}

async function handleOidcCallbackRequest(
  request: Request,
  url: URL,
  env: WorkerEnv
): Promise<Response> {
  const errorParam = (url.searchParams.get('error') || '').trim();
  if (errorParam) {
    const desc = (url.searchParams.get('error_description') || errorParam).slice(0, 180);
    return Response.redirect(
      `${url.origin}/?auth_error=${encodeURIComponent(desc)}`,
      302
    );
  }

  const code = (url.searchParams.get('code') || '').trim();
  const state = (url.searchParams.get('state') || '').trim();
  const kv = getSessionKv(env);

  if (!code || !state || !kv) {
    return Response.redirect(
      `${url.origin}/?auth_error=${encodeURIComponent('Parameter sesi Akun VZ tidak lengkap atau penyimpanan sesi tidak tersedia.')}`,
      302
    );
  }

  const pkceKey = `vz_pkce:${await sha256Hex(state)}`;
  const pkceTx = (await kv.get(pkceKey, 'json').catch(() => null)) as VzPkceTransaction | null;
  await kv.delete(pkceKey).catch(() => {});

  if (!pkceTx || pkceTx.state !== state || !pkceTx.codeVerifier) {
    return Response.redirect(
      `${url.origin}/?auth_error=${encodeURIComponent('Sesi login Akun VZ telah kedaluwarsa. Silakan coba masuk kembali.')}`,
      302
    );
  }

  const oidcDomain = getWorkerOidcDomain(env);
  const clientId = getWorkerOidcClientId(env);
  const exchanged = await exchangeVzAuthorizationCode({
    oidcDomain,
    clientId,
    code,
    redirectUri: pkceTx.redirectUri,
    codeVerifier: pkceTx.codeVerifier,
    allowedClientIds: [clientId],
    serviceFetcher: env.VZACCOUNTS || null,
  });

  if (!exchanged.ok) {
    return Response.redirect(
      `${url.origin}/?auth_error=${encodeURIComponent(exchanged.error)}`,
      302
    );
  }

  const rawSessionToken = generateRandomBase64Url(32);
  const sessionKey = `vz_sess:${await sha256Hex(rawSessionToken)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + VZ_SESSION_TTL_SECONDS * 1000).toISOString();

  const storedSession: VzStoredSession = {
    user: exchanged.user,
    idToken: exchanged.idToken,
    accessToken: exchanged.accessToken,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt,
  };

  await kv.put(sessionKey, JSON.stringify(storedSession), {
    expirationTtl: VZ_SESSION_TTL_SECONDS,
  });

  const returnTo = sanitizeReturnToPath(pkceTx.returnTo);
  const cookieHeader = buildSessionCookieHeader(rawSessionToken, {
    isHttps: url.protocol === 'https:',
    isPreviewHost: isLocalDevHostname(url.hostname),
    maxAgeSeconds: VZ_SESSION_TTL_SECONDS,
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${url.origin}${returnTo}`,
      'Set-Cookie': cookieHeader,
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

function buildDualIdentityWhereClause(
  handleColumn: string,
  subColumn: string,
  emailColumn: string,
  identity: ReturnType<typeof extractInternalRpcIdentity>
): { clause: string; params: string[] } | null {
  const parts: string[] = [];
  const params: string[] = [];

  if (identity.subs.length > 0) {
    parts.push(`${subColumn} IN (${identity.subs.map(() => '?').join(', ')})`);
    params.push(...identity.subs);
  }
  if (identity.emails.length > 0) {
    parts.push(`LOWER(${emailColumn}) IN (${identity.emails.map(() => '?').join(', ')})`);
    params.push(...identity.emails);
  }
  if (identity.handles.length > 0) {
    parts.push(`${handleColumn} IN (${identity.handles.map(() => '?').join(', ')})`);
    params.push(...identity.handles);
  }

  if (parts.length === 0) return null;
  return { clause: `(${parts.join(' OR ')})`, params };
}

/**
 * Strictly READ-ONLY internal Service Binding RPC handler for `vzdashboard` (`myaccount.vz.gay`).
 * Verifies `X-VZ-Internal-Secret` constant-time against `env.INTERNAL_RPC_SECRET`.
 * NEVER executes INSERT, UPDATE, or DELETE statements.
 */
async function handleInternalRpcRequest(
  request: Request,
  url: URL,
  env: WorkerEnv
): Promise<Response> {
  const expectedSecret = (env.INTERNAL_RPC_SECRET || '').trim();
  const providedSecret = (
    request.headers.get('X-VZ-Internal-Secret') ||
    request.headers.get('X-VZ-Service-Secret') ||
    ''
  ).trim();

  if (!expectedSecret || !providedSecret) {
    return jsonResponse({ ok: false, error: 'Unauthorized internal RPC request.' }, 401);
  }

  const secretOk = await constantTimeSecretMatch(providedSecret, expectedSecret);
  if (!secretOk) {
    return jsonResponse({ ok: false, error: 'Unauthorized internal RPC request.' }, 401);
  }

  if (request.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'Method not allowed on read-only internal RPC.' }, 405);
  }

  const identity = extractInternalRpcIdentity((name) => request.headers.get(name));
  const primaryDomain = getPrimaryDomain(env);
  const d1Ready = env.LINKS_DB ? await ensureLinksD1Schema(env) : false;

  // 1. GET /internal/v1/user-summary?serviceId=<mail|links>&domain=<domain>
  if (url.pathname === '/internal/v1/user-summary') {
    const rawServiceId = (url.searchParams.get('serviceId') || '').trim().toLowerCase();
    const rawDomain = (url.searchParams.get('domain') || '').trim().toLowerCase();
    const isMailService =
      rawServiceId === 'mail' ||
      rawServiceId === 'vzmail' ||
      rawServiceId === 'vz-mail' ||
      rawDomain.startsWith('mail.');

    if (isMailService) {
      let blocklistCount = 0;
      let lastBlockAt: string | null = null;
      let pendingTransitCount = 0;
      let outboundUsedToday = 0;
      let seededBefore = false;

      if (d1Ready && env.LINKS_DB) {
        const where = buildDualIdentityWhereClause(
          'owner_user',
          'owner_sub',
          'owner_email',
          identity
        );
        if (where) {
          const row = await env.LINKS_DB.prepare(
            `SELECT COUNT(*) AS cnt, MAX(created_at) AS last_at FROM mail_blocklist WHERE ${where.clause}`
          )
            .bind(...where.params)
            .first<{ cnt: number; last_at: string | null }>()
            .catch(() => null);
          blocklistCount = Number(row?.cnt || 0);
          lastBlockAt = row?.last_at || null;
        }
      }

      if (env.MAIL_TRANSIT_KV && identity.primaryHandle) {
        const handle = identity.primaryHandle;
        const todayKey = `quota:${handle}:${new Date().toISOString().slice(0, 10)}`;
        const [queueList, seededMarker, quotaRaw] = await Promise.all([
          env.MAIL_TRANSIT_KV.list({ prefix: `q:${handle}:`, limit: 50 }).catch(() => ({
            keys: [],
          })),
          env.MAIL_TRANSIT_KV.get(`meta:seeded:${handle}`).catch(() => null),
          env.MAIL_TRANSIT_KV.get(todayKey).catch(() => null),
        ]);
        pendingTransitCount = queueList.keys.length;
        seededBefore = seededMarker === '1';
        outboundUsedToday = Math.max(0, Number(quotaRaw || 0) || 0);
      }

      const primaryAddress =
        identity.vzMail || (identity.primaryHandle ? `${identity.primaryHandle}@${primaryDomain}` : null);
      const hasActivity =
        seededBefore || pendingTransitCount > 0 || outboundUsedToday > 0 || blocklistCount > 0;

      const payload: EcosystemUserSummaryPayload = {
        ok: true,
        serviceId: rawServiceId || 'mail',
        hasActivity,
        summaryId: primaryAddress
          ? hasActivity
            ? `Kotak masuk ${primaryAddress} aktif (${pendingTransitCount} pesan menunggu sinkronisasi).`
            : `Alamat ${primaryAddress} siap diaktifkan di mail.vz.gay.`
          : 'VZ Mail siap digunakan.',
        summaryEn: primaryAddress
          ? hasActivity
            ? `Inbox ${primaryAddress} active (${pendingTransitCount} packets awaiting sync).`
            : `Address ${primaryAddress} is ready to activate on mail.vz.gay.`
          : 'VZ Mail is ready.',
        highlights: [
          ...(primaryAddress
            ? [{ labelId: 'Alamat email', labelEn: 'Email address', value: primaryAddress }]
            : []),
          {
            labelId: 'Antrean transit',
            labelEn: 'Transit queue',
            value: String(pendingTransitCount),
          },
          {
            labelId: 'Aturan blokir',
            labelEn: 'Blocklist rules',
            value: String(blocklistCount),
          },
        ],
        lastActivityAt: lastBlockAt,
      };
      return jsonResponse(payload as unknown as Record<string, unknown>);
    }

    // VZ Links summary (shortlinks + bio profile/pages)
    let shortlinkCount = 0;
    let totalClicks = 0;
    let lastShortlinkAt: string | null = null;
    let bioPageCount = 0;
    let bioActive = false;
    let lastBioAt: string | null = null;

    if (d1Ready && env.LINKS_DB) {
      const shortWhere = buildDualIdentityWhereClause(
        'owner_user',
        'owner_sub',
        'owner_email',
        identity
      );
      const bioWhere = buildDualIdentityWhereClause(
        'username',
        'owner_sub',
        'owner_email',
        identity
      );

      const [shortRow, profileRow, pagesRow] = await Promise.all([
        shortWhere
          ? env.LINKS_DB.prepare(
              `SELECT COUNT(*) AS cnt, COALESCE(SUM(clicks), 0) AS total_clicks, MAX(COALESCE(last_clicked_at, created_at)) AS last_at FROM shortlinks WHERE ${shortWhere.clause}`
            )
              .bind(...shortWhere.params)
              .first<{ cnt: number; total_clicks: number; last_at: string | null }>()
              .catch(() => null)
          : Promise.resolve(null),
        bioWhere
          ? env.LINKS_DB.prepare(
              `SELECT username, is_deactivated, updated_at FROM bio_profiles WHERE ${bioWhere.clause} LIMIT 1`
            )
              .bind(...bioWhere.params)
              .first<{ username: string; is_deactivated: number; updated_at: string | null }>()
              .catch(() => null)
          : Promise.resolve(null),
        bioWhere
          ? env.LINKS_DB.prepare(
              `SELECT COUNT(*) AS cnt, MAX(updated_at) AS last_at FROM bio_pages WHERE ${bioWhere.clause}`
            )
              .bind(...bioWhere.params)
              .first<{ cnt: number; last_at: string | null }>()
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      shortlinkCount = Number(shortRow?.cnt || 0);
      totalClicks = Number(shortRow?.total_clicks || 0);
      lastShortlinkAt = shortRow?.last_at || null;
      bioActive = Boolean(profileRow && !profileRow.is_deactivated);
      bioPageCount = Number(pagesRow?.cnt || 0);
      lastBioAt = pagesRow?.last_at || profileRow?.updated_at || null;
    }

    const lastActivityAt =
      lastShortlinkAt && lastBioAt
        ? lastShortlinkAt > lastBioAt
          ? lastShortlinkAt
          : lastBioAt
        : lastShortlinkAt || lastBioAt || null;
    const hasActivity = shortlinkCount > 0 || bioActive || bioPageCount > 0;
    const bioSubdomain = identity.primaryHandle ? `${identity.primaryHandle}.${primaryDomain}` : null;

    const payload: EcosystemUserSummaryPayload = {
      ok: true,
      serviceId: rawServiceId || 'links',
      hasActivity,
      summaryId: hasActivity
        ? `${shortlinkCount} tautan singkat (${totalClicks} klik) & ${bioPageCount} halaman bio.`
        : 'Belum ada tautan singkat atau halaman bio aktif.',
      summaryEn: hasActivity
        ? `${shortlinkCount} shortlinks (${totalClicks} clicks) & ${bioPageCount} bio pages.`
        : 'No active shortlinks or bio pages yet.',
      highlights: [
        { labelId: 'Tautan singkat', labelEn: 'Shortlinks', value: String(shortlinkCount) },
        { labelId: 'Total klik', labelEn: 'Total clicks', value: String(totalClicks) },
        ...(bioSubdomain
          ? [
              {
                labelId: 'Halaman bio',
                labelEn: 'Bio domain',
                value: bioActive ? bioSubdomain : 'Belum aktif',
              },
            ]
          : []),
      ],
      lastActivityAt,
    };
    return jsonResponse(payload as unknown as Record<string, unknown>);
  }

  // 2. GET /internal/v1/mail/aliases-summary
  if (url.pathname === '/internal/v1/mail/aliases-summary') {
    const handle = identity.primaryHandle;
    const primaryAddress =
      identity.vzMail || (handle ? `${handle}@${primaryDomain}` : null);
    const pairedBioDomain = handle ? `${handle}.${primaryDomain}` : null;

    let blocklistRuleCount = 0;
    let pendingTransitCount = 0;

    if (d1Ready && env.LINKS_DB) {
      const where = buildDualIdentityWhereClause(
        'owner_user',
        'owner_sub',
        'owner_email',
        identity
      );
      if (where) {
        const row = await env.LINKS_DB.prepare(
          `SELECT COUNT(*) AS cnt FROM mail_blocklist WHERE ${where.clause}`
        )
          .bind(...where.params)
          .first<{ cnt: number }>()
          .catch(() => null);
        blocklistRuleCount = Number(row?.cnt || 0);
      }
    }

    if (env.MAIL_TRANSIT_KV && handle) {
      const queueList = await env.MAIL_TRANSIT_KV.list({
        prefix: `q:${handle}:`,
        limit: 50,
      }).catch(() => ({ keys: [] }));
      pendingTransitCount = queueList.keys.length;
    }

    const dottedExample =
      handle && handle.length >= 3
        ? `${handle.slice(0, 2)}.${handle.slice(2)}@${primaryDomain}`
        : null;
    const plusExample = handle ? `${handle}+tag@${primaryDomain}` : null;

    return jsonResponse({
      ok: true,
      canonicalUsername: handle,
      primaryAddress,
      primaryDomain,
      pairedBioDomain,
      aliasRouting: {
        dotInsensitive: true,
        plusAddressing: true,
        examples: [plusExample, dottedExample].filter(Boolean),
      },
      blocklistRuleCount,
      pendingTransitCount,
      retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
    });
  }

  return jsonResponse({ ok: false, error: 'Internal RPC endpoint not found.' }, 404);
}

async function handleApiRequest(
  request: Request,
  url: URL,
  env: WorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const primaryDomain = getPrimaryDomain(env);
  const shortlinkCorsHeaders =
    url.pathname === '/api/links/shortlinks'
      ? buildVzEcosystemCorsHeaders(
          request.headers.get('Origin'),
          env.VZ_ECOSYSTEM_ALLOWED_ORIGINS
        )
      : {};

  // Scoped CORS preflight for sibling VZ ecosystem web apps (builder, desk, files, mail + sub-apps)
  if (url.pathname === '/api/links/shortlinks' && request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        ...shortlinkCorsHeaders,
      },
    });
  }

  // Public health check endpoint (booleans & safe format enums only — never exposes secret values)
  if (url.pathname === '/api/health' && request.method === 'GET') {
    const caps = getOutboundCapabilities(env);
    const activeOutboundProvider = resolveOutboundProvider(env);
    const d1Ready = env.LINKS_DB ? await ensureLinksD1Schema(env) : false;
    return jsonResponse({
      ok: true,
      service: 'vzmail',
      primaryDomain,
      oidcIssuer: `https://${getWorkerOidcDomain(env)}`,
      oidcClientId: getWorkerOidcClientId(env),
      retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
      outboundProviderMode: (env.OUTBOUND_PROVIDER || 'auto').trim().toLowerCase(),
      activeOutboundProvider,
      brevoKeyFormat: caps.brevoKeyFormat,
      linksStorageEngine: d1Ready
        ? 'cloudflare-d1'
        : env.LINKS_KV
          ? 'cloudflare-kv'
          : 'none',
      d1SchemaReady: d1Ready,
      mediaStorageEngine: getMediaStorageEngine(env),
      bindings: {
        vzAccountsBinding: Boolean(env.VZACCOUNTS),
        internalRpcSecretConfigured: Boolean((env.INTERNAL_RPC_SECRET || '').trim()),
        mailTransitKv: Boolean(env.MAIL_TRANSIT_KV),
        linksKv: Boolean(env.LINKS_KV),
        linksDb: Boolean(env.LINKS_DB),
        linksMediaR2: Boolean(env.LINKS_MEDIA_R2),
        imagesBinding: Boolean(env.IMAGES),
        sendEmail: caps.cloudflare,
        cpanelRelay: caps.cpanelRelay,
        resendApi: caps.resend,
        brevoApi: caps.brevo,
        assets: Boolean(env.ASSETS),
        relayAuthProtected: Boolean(env.RELAY_AUTH_TOKEN),
        turnstileProtected: Boolean(
          resolveTurnstileSecretKey(env.TURNSTILE_SECRET_KEY, env.TURNSTILE_SECRET)
        ),
        turnstileHostnamesConfigured: Boolean((env.TURNSTILE_HOSTNAMES || '').trim()),
        safeBrowsingProtected: Boolean((env.SAFE_BROWSING_API_KEY || '').trim()),
        analyticsEngineBound: Boolean(env.LINKS_ANALYTICS),
        vzEcosystemApiKeyConfigured: Boolean(
          (env.VZ_ECOSYSTEM_API_KEY || '').trim() || (env.VZ_ECOSYSTEM_API_KEYS || '').trim()
        ),
        vzEcosystemSsoCrossAppEnabled: true,
        vzEcosystemAuth0ClientCount: resolveWorkerEcosystemAuth0ClientIds(env).length,
      },
      workersPaidOptimizations: {
        cpuLimitMs: WORKER_CPU_LIMIT_MS,
        edgeCacheEnabled: true,
        shortlinkEdgeCacheTtlSeconds: SHORTLINK_EDGE_CACHE_TTL_SECONDS,
        shortlinkNegativeCacheTtlSeconds: SHORTLINK_NEGATIVE_EDGE_CACHE_TTL_SECONDS,
        shortlinkKvReadCacheTtlSeconds: SHORTLINK_KV_READ_CACHE_TTL_SECONDS,
        bioEdgeCacheTtlSeconds: BIO_EDGE_CACHE_TTL_SECONDS,
        cronMaintenanceEnabled: true,
        maxEmailBodyChars: MAX_EMAIL_BODY_CHARS,
        maxJsonBodyBytes: MAX_JSON_BODY_BYTES,
        maxRawEmailScanBytes: MAX_RAW_EMAIL_SCAN_BYTES,
        dailyOutboundLimit: getDailyLimit(env),
      },
      timestamp: new Date().toISOString(),
    });
  }

  // Public Akun VZ OIDC PKCE (S256) Session Endpoints
  if (url.pathname === '/api/auth/login-url' && request.method === 'GET') {
    const kv = getSessionKv(env);
    if (!kv) {
      return jsonResponse(
        { ok: false, error: 'Penyimpanan sesi sementara tidak tersedia pada server ini.' },
        503
      );
    }
    const oidcDomain = getWorkerOidcDomain(env);
    const clientId = getWorkerOidcClientId(env);
    const redirectUri = `${url.origin}/auth/callback`;
    const returnTo = sanitizeReturnToPath(url.searchParams.get('returnTo'));
    const screenHint =
      url.searchParams.get('screen_hint') === 'signup' ? ('signup' as const) : undefined;

    const state = generateRandomBase64Url(24);
    const codeVerifier = generateRandomBase64Url(48);
    const codeChallenge = await computePkceChallengeS256(codeVerifier);

    const pkceTx: VzPkceTransaction = {
      state,
      codeVerifier,
      redirectUri,
      returnTo,
      createdAt: new Date().toISOString(),
    };
    const pkceKey = `vz_pkce:${await sha256Hex(state)}`;
    await kv.put(pkceKey, JSON.stringify(pkceTx), { expirationTtl: VZ_PKCE_TTL_SECONDS });

    const authorizeUrl = buildVzAuthorizeUrl({
      oidcDomain,
      clientId,
      redirectUri,
      state,
      codeChallenge,
      scope: VZ_DEFAULT_OIDC_SCOPE,
      screenHint,
    });

    return jsonResponse({
      ok: true,
      authorizeUrl,
      redirectUri,
      clientId,
    });
  }

  if (url.pathname === '/api/auth/me' && request.method === 'GET') {
    const sessionRecord = await loadWorkerSessionRecord(request, env);
    if (!sessionRecord) {
      return jsonResponse({
        ok: true,
        authenticated: false,
        user: null,
        bearerToken: null,
      });
    }

    let user = sessionRecord.session.user;
    // Refresh live activation & 1x username change status from `vzaccounts` when configured
    if (env.INTERNAL_RPC_SECRET && user.sub) {
      const overview = await callVzAccountsSecurityOverview({
        oidcDomain: getWorkerOidcDomain(env),
        internalRpcSecret: env.INTERNAL_RPC_SECRET,
        userId: user.sub,
        serviceFetcher: env.VZACCOUNTS || null,
      });
      if (overview) {
        const nextUsername = overview.username || user.canonicalUsername;
        const nextVzMail = overview.vzMail || user.vzMail || `${nextUsername}@${primaryDomain}`;
        const nextActivated =
          typeof overview.vzMailActivated === 'boolean'
            ? overview.vzMailActivated
            : user.vzMailActivated;
        const nextEligible =
          typeof overview.oneTimeUsernameEligible === 'boolean'
            ? overview.oneTimeUsernameEligible
            : user.oneTimeUsernameEligible;

        if (
          nextUsername !== user.canonicalUsername ||
          nextVzMail !== user.vzMail ||
          nextActivated !== user.vzMailActivated ||
          nextEligible !== user.oneTimeUsernameEligible
        ) {
          user = {
            ...user,
            canonicalUsername: nextUsername,
            vzMail: nextVzMail,
            vzMailActivated: nextActivated,
            oneTimeUsernameEligible: nextEligible,
          };
          const kv = getSessionKv(env);
          if (kv) {
            const updatedSession: VzStoredSession = {
              ...sessionRecord.session,
              user,
              updatedAt: new Date().toISOString(),
            };
            ctx.waitUntil(
              kv.put(sessionRecord.sessionKey, JSON.stringify(updatedSession), {
                expirationTtl: VZ_SESSION_TTL_SECONDS,
              })
            );
          }
        }
      }
    }

    return jsonResponse({
      ok: true,
      authenticated: true,
      user: {
        sub: user.sub,
        email: user.email,
        username: user.canonicalUsername,
        displayName: user.name || user.canonicalUsername,
        vzMail: user.vzMail || `${user.canonicalUsername}@${primaryDomain}`,
        vzMailActivated: Boolean(user.vzMailActivated),
        oneTimeUsernameEligible: Boolean(user.oneTimeUsernameEligible),
        legacyAuth0Sub: user.legacyAuth0Sub || null,
        birthdate: user.birthdate || null,
        gender: user.gender || null,
      },
      bearerToken: sessionRecord.session.idToken || sessionRecord.session.accessToken || null,
    });
  }

  if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
    if (
      !isSameOriginMutationRequest(
        request.method,
        url.origin,
        request.headers.get('Origin'),
        request.headers.get('Referer')
      )
    ) {
      return jsonResponse({ ok: false, error: 'Permintaan lintas asal ditolak.' }, 403);
    }

    const sessionRecord = await loadWorkerSessionRecord(request, env);
    const kv = getSessionKv(env);
    if (sessionRecord && kv) {
      await kv.delete(sessionRecord.sessionKey).catch(() => {});
    }

    const clearCookie = buildClearSessionCookieHeader({
      isHttps: url.protocol === 'https:',
      isPreviewHost: isLocalDevHostname(url.hostname),
    });
    const logoutUrl = buildVzLogoutUrl(getWorkerOidcDomain(env), url.origin);

    return jsonResponse(
      { ok: true, logoutUrl },
      200,
      { 'Set-Cookie': clearCookie }
    );
  }

  // Dedicated Akun VZ OIDC (ES256/RS256) JWT, HttpOnly Session Cookie & Relay Token Middleware
  const authMiddleware = await runWorkerAuthMiddleware(
    request,
    url,
    env,
    jsonResponse,
    (req) => loadWorkerSessionIdentity(req, env)
  );
  if (!authMiddleware.ok) {
    return attachCorsHeaders(authMiddleware.response, shortlinkCorsHeaders);
  }
  const { auth: verifiedAuth, requireOwnership, requireAuthenticatedUser } =
    authMiddleware.context;

  // 1. GET /api/mail/queue?username=fadhil[&metaOnly=1]
  if (url.pathname === '/api/mail/queue' && request.method === 'GET') {
    const user = sanitizeHandle(url.searchParams.get('username') || 'fadhil');
    const ownershipDenied = requireOwnership(user);
    if (ownershipDenied) return ownershipDenied;
    const metaOnly =
      url.searchParams.get('metaOnly') === '1' ||
      url.searchParams.get('metaOnly') === 'true';
    const quota = await getDailyQuotaUsage(env, user);

    if (!env.MAIL_TRANSIT_KV) {
      return jsonResponse({
        ok: true,
        kvBound: false,
        mode: 'local-fallback',
        canonicalUser: user,
        primaryEmail: `${user}@${primaryDomain}`,
        pairedBioDomain: `${user}.${primaryDomain}`,
        pendingCount: 0,
        packetIds: [],
        packets: [],
        zeroRetentionStatus: {
          retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
          serverPermanentMailboxBytes: 0,
        },
        outboundQuota: {
          usedToday: quota.usedToday,
          dailyLimit: quota.dailyLimit,
        },
      });
    }

    const [list, ackList] = await Promise.all([
      env.MAIL_TRANSIT_KV.list({
        prefix: `q:${user}:`,
        limit: MAX_PACKETS_PER_PULL,
      }),
      env.MAIL_TRANSIT_KV.list({
        prefix: `ack:${user}:`,
        limit: MAX_PACKETS_PER_PULL * 2,
      }),
    ]);

    const ackedIdSet = new Set(
      ackList.keys.map((k) => k.name.slice(`ack:${user}:`.length))
    );
    const activeKeys = list.keys.filter((k) => {
      const pktId = k.name.slice(`q:${user}:`.length);
      return pktId && !ackedIdSet.has(pktId);
    });
    const activePacketIds = activeKeys.map((k) => k.name.slice(`q:${user}:`.length));

    if (metaOnly) {
      return jsonResponse({
        ok: true,
        kvBound: true,
        metaOnly: true,
        mode: 'cloudflare-kv-ephemeral',
        canonicalUser: user,
        primaryEmail: `${user}@${primaryDomain}`,
        pairedBioDomain: `${user}.${primaryDomain}`,
        pendingCount: activePacketIds.length,
        packetIds: activePacketIds,
        outboundQuota: {
          usedToday: quota.usedToday,
          dailyLimit: quota.dailyLimit,
        },
      });
    }

    const fetched = await Promise.all(
      activeKeys.map((k) => env.MAIL_TRANSIT_KV!.get<EphemeralMailPacket>(k.name, 'json'))
    );
    const packets = fetched
      .filter((pkt): pkt is EphemeralMailPacket => Boolean(pkt && pkt.id && !ackedIdSet.has(pkt.id)))
      .sort(
        (a, b) =>
          new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
      );

    return jsonResponse({
      ok: true,
      kvBound: true,
      mode: 'cloudflare-kv-ephemeral',
      canonicalUser: user,
      primaryEmail: `${user}@${primaryDomain}`,
      pairedBioDomain: `${user}.${primaryDomain}`,
      pendingCount: packets.length,
      packetIds: packets.map((p) => p.id),
      packets,
      zeroRetentionStatus: {
        retentionPolicy: 'EPHEMERAL_POP_AND_PURGE',
        serverPermanentMailboxBytes: 0,
      },
      outboundQuota: {
        usedToday: quota.usedToday,
        dailyLimit: quota.dailyLimit,
      },
    });
  }

  // 1.5 GET /api/mail/diagnostics?username=fadhil — Lightweight inbound queue, binding & quota diagnostics
  if (url.pathname === '/api/mail/diagnostics' && request.method === 'GET') {
    const user = sanitizeHandle(url.searchParams.get('username') || 'fadhil');
    const ownershipDenied = requireOwnership(user);
    if (ownershipDenied) return ownershipDenied;

    const caps = getOutboundCapabilities(env);
    const activeProvider = resolveOutboundProvider(env);
    const quota = await getDailyQuotaUsage(env, user);

    let pendingQueueCount = 0;
    let seededOnce = false;
    let lastInbound: { receivedAt?: string; fromDomain?: string; plusTag?: string | null } | null = null;

    if (env.MAIL_TRANSIT_KV) {
      const [list, ackList, seededVal, lastInVal] = await Promise.all([
        env.MAIL_TRANSIT_KV.list({ prefix: `q:${user}:`, limit: MAX_PACKETS_PER_PULL }),
        env.MAIL_TRANSIT_KV.list({ prefix: `ack:${user}:`, limit: MAX_PACKETS_PER_PULL * 2 }),
        env.MAIL_TRANSIT_KV.get(`meta:seeded:${user}`),
        env.MAIL_TRANSIT_KV.get<{ receivedAt?: string; fromDomain?: string; plusTag?: string | null }>(
          `meta:last_inbound:${user}`,
          'json'
        ),
      ]);
      const acked = new Set(ackList.keys.map((k) => k.name.slice(`ack:${user}:`.length)));
      pendingQueueCount = list.keys.filter(
        (k) => !acked.has(k.name.slice(`q:${user}:`.length))
      ).length;
      seededOnce = seededVal === '1';
      lastInbound = lastInVal;
    }

    return jsonResponse({
      ok: true,
      canonicalUser: user,
      primaryEmail: `${user}@${primaryDomain}`,
      primaryDomain,
      kvBound: Boolean(env.MAIL_TRANSIT_KV),
      r2Bound: Boolean(env.LINKS_MEDIA_R2),
      failClosedInboundReject: true,
      activeOutboundProvider: activeProvider,
      outboundProviderMode: (env.OUTBOUND_PROVIDER || 'auto').toLowerCase(),
      brevoKeyFormat: caps.brevoKeyFormat,
      pendingQueueCount,
      seededOnce,
      lastInboundAt: lastInbound?.receivedAt || null,
      lastInboundFromDomain: lastInbound?.fromDomain || null,
      outboundQuota: {
        usedToday: quota.usedToday,
        dailyLimit: quota.dailyLimit,
      },
      authSource: authMiddleware.context.auth?.mode || 'unknown',
      timestamp: new Date().toISOString(),
    });
  }

  // 2. POST /api/mail/ack — Immediately purge acknowledged packets from KV + 90s eventual-consistency tombstone
  if (url.pathname === '/api/mail/ack' && request.method === 'POST') {
    const parsed = await readBoundedJson<{ username?: string; packetIds?: unknown }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const user = sanitizeHandle(String(parsed.data.username || 'fadhil'));
    const ownershipDenied = requireOwnership(user);
    if (ownershipDenied) return ownershipDenied;
    const rawIds = Array.isArray(parsed.data.packetIds) ? parsed.data.packetIds : [];
    const safeIds = rawIds
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128))
      .filter(Boolean)
      .slice(0, MAX_PACKETS_PER_PULL);

    if (env.MAIL_TRANSIT_KV && safeIds.length > 0) {
      const ops: Promise<unknown>[] = [];
      for (const id of safeIds) {
        ops.push(env.MAIL_TRANSIT_KV.delete(`q:${user}:${id}`));
        // 90-second tombstone prevents Cloudflare KV list() eventual consistency from showing ghost (1)
        ops.push(
          env.MAIL_TRANSIT_KV.put(`ack:${user}:${id}`, '1', { expirationTtl: 90 })
        );
      }
      if (safeIds.includes(`cf-q-${user}-init`)) {
        ops.push(env.MAIL_TRANSIT_KV.put(`meta:seeded:${user}`, '1'));
      }
      await Promise.all(ops);
    }

    const receiptCode = `PURGED-CF-${Date.now().toString(36).toUpperCase()}-${safeIds.length}`;
    logInfo('mail_ack_purged', {
      user,
      purgedCount: safeIds.length,
      kvBound: Boolean(env.MAIL_TRANSIT_KV),
    });

    return jsonResponse({
      ok: true,
      kvBound: Boolean(env.MAIL_TRANSIT_KV),
      purgedCount: safeIds.length,
      purgedIds: safeIds,
      receiptCode,
      purgedAt: new Date().toISOString(),
    });
  }

  // 3. POST /api/mail/simulate-inbound — Test Gmail-style + / . canonical routing
  if (url.pathname === '/api/mail/simulate-inbound' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      toAddress?: string;
      fromName?: string;
      fromAddress?: string;
      subject?: string;
      bodyText?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const toAddress = stripHeaderInjection(
      String(parsed.data.toAddress || `fadhil@${primaryDomain}`),
      254
    ).toLowerCase();
    const fromAddress = stripHeaderInjection(
      String(parsed.data.fromAddress || 'dimas@proton.me'),
      254
    ).toLowerCase();

    if (!isValidEmailAddress(toAddress) || !isValidEmailAddress(fromAddress)) {
      return jsonResponse(
        { ok: false, error: 'Format alamat email pengirim atau tujuan tidak valid.' },
        400
      );
    }

    const fromName = sanitizeDisplayName(
      String(parsed.data.fromName || 'Dimas Aditya'),
      fromAddress.split('@')[0]
    );
    const subject =
      stripHeaderInjection(
        String(
          parsed.data.subject ||
            'Pengujian Cloudflare Email Routing + Alias Normalizer'
        ),
        250
      ) || '(Tanpa Subjek)';
    const bodyText = String(
      parsed.data.bodyText ||
        `Halo!\n\nPesan ini dikirim ke ${toAddress} untuk menguji normalisasi alias (+ / .) dan antrean transit tanpa penyimpanan server permanen.`
    )
      .trim()
      .slice(0, MAX_EMAIL_BODY_CHARS);

    const resolved = resolveCanonicalEmail(toAddress, [
      primaryDomain,
      ...DEFAULT_SUPPORTED_DOMAINS,
    ]);
    const ownershipDenied = requireOwnership(resolved.canonicalUsername);
    if (ownershipDenied) return ownershipDenied;

    const matchedBlock = await isSenderBlockedForUser(
      env,
      resolved.canonicalUsername,
      fromAddress
    );
    if (matchedBlock) {
      return jsonResponse(
        {
          ok: false,
          blocked: true,
          matchedRule: matchedBlock,
          error: `Pengirim ${fromAddress} diblokir oleh aturan ${matchedBlock.matchType === 'domain' ? `domain @${matchedBlock.pattern}` : matchedBlock.pattern} (SMTP 550).`,
        },
        403
      );
    }

    const now = new Date();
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
      receivedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + TRANSIT_TTL_SECONDS * 1000).toISOString(),
    };

    if (env.MAIL_TRANSIT_KV) {
      await env.MAIL_TRANSIT_KV.put(
        `q:${packet.canonicalUser}:${packet.id}`,
        JSON.stringify(packet),
        { expirationTtl: TRANSIT_TTL_SECONDS }
      );
    }

    return jsonResponse({
      ok: true,
      kvBound: Boolean(env.MAIL_TRANSIT_KV),
      queuedPacket: packet,
      resolvedIdentity: resolved,
    });
  }

  // 4. POST /api/mail/seed-transit — One-time onboarding edge packet (never re-seeds after purge!)
  if (url.pathname === '/api/mail/seed-transit' && request.method === 'POST') {
    const parsed = await readBoundedJson<{ username?: string }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const user = sanitizeHandle(String(parsed.data.username || 'fadhil'));
    const ownershipDenied = requireOwnership(user);
    if (ownershipDenied) return ownershipDenied;
    const seedPacket = buildSeedPacket(user, primaryDomain);
    let seeded = false;
    let alreadySeeded = false;

    if (env.MAIL_TRANSIT_KV) {
      const [seededMarker, existing] = await Promise.all([
        env.MAIL_TRANSIT_KV.get(`meta:seeded:${user}`),
        env.MAIL_TRANSIT_KV.list({ prefix: `q:${user}:`, limit: 1 }),
      ]);
      if (seededMarker === '1') {
        alreadySeeded = true;
      } else {
        if (existing.keys.length === 0) {
          await env.MAIL_TRANSIT_KV.put(
            `q:${user}:${seedPacket.id}`,
            JSON.stringify(seedPacket),
            { expirationTtl: TRANSIT_TTL_SECONDS }
          );
          seeded = true;
        }
        await env.MAIL_TRANSIT_KV.put(`meta:seeded:${user}`, '1');
      }
    }

    return jsonResponse({
      ok: true,
      kvBound: Boolean(env.MAIL_TRANSIT_KV),
      username: user,
      seeded,
      alreadySeeded,
      seedPacket: env.MAIL_TRANSIT_KV ? null : seedPacket,
    });
  }

  // 4.1 POST /api/mail/activate-opt-in — Explicit user consent gate to activate reserved @imy.li mailbox
  if (url.pathname === '/api/mail/activate-opt-in' && request.method === 'POST') {
    const parsed = await readBoundedJson<{ acceptTerms?: boolean; username?: string }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    if (parsed.data.acceptTerms !== true) {
      return jsonResponse(
        {
          ok: false,
          error:
            'Anda harus menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum mengaktifkan VZ Mail.',
        },
        400
      );
    }

    const activeUser = verifiedAuth?.user || null;
    const targetUsername = sanitizeHandle(
      activeUser?.canonicalUsername || String(parsed.data.username || 'fadhil')
    );
    const reservedCheck = checkReservedUsername(targetUsername);
    if (reservedCheck.isReserved) {
      return jsonResponse(
        {
          ok: false,
          error: `Nama pengguna "${targetUsername}" dicadangkan oleh sistem dan tidak dapat diaktifkan sebagai alamat VZ Mail.`,
        },
        403
      );
    }

    let vzMail = activeUser?.vzMail || `${targetUsername}@${primaryDomain}`;
    let vzMailActivatedAt = new Date().toISOString();

    if (activeUser && activeUser.sub) {
      const activation = await callVzAccountsActivateMail({
        oidcDomain: getWorkerOidcDomain(env),
        internalRpcSecret: env.INTERNAL_RPC_SECRET,
        userId: activeUser.sub,
        acceptTerms: true,
        serviceFetcher: env.VZACCOUNTS || null,
      });
      if (!activation.ok) {
        return jsonResponse({ ok: false, error: activation.error }, activation.status);
      }
      vzMail = activation.vzMail || vzMail;
      vzMailActivatedAt = activation.vzMailActivatedAt || vzMailActivatedAt;

      // Update active KV session so subsequent /api/auth/me immediately returns vzMailActivated = true
      const sessionRecord = await loadWorkerSessionRecord(request, env);
      const kv = getSessionKv(env);
      if (sessionRecord && kv) {
        const updatedSession: VzStoredSession = {
          ...sessionRecord.session,
          user: {
            ...sessionRecord.session.user,
            vzMail,
            vzMailActivated: true,
            oneTimeUsernameEligible: false,
          },
          updatedAt: new Date().toISOString(),
        };
        await kv.put(sessionRecord.sessionKey, JSON.stringify(updatedSession), {
          expirationTtl: VZ_SESSION_TTL_SECONDS,
        });
      }
    }

    // Seed one-time onboarding transit packet if not yet seeded
    let seeded = false;
    if (env.MAIL_TRANSIT_KV) {
      const [seededMarker, existing] = await Promise.all([
        env.MAIL_TRANSIT_KV.get(`meta:seeded:${targetUsername}`),
        env.MAIL_TRANSIT_KV.list({ prefix: `q:${targetUsername}:`, limit: 1 }),
      ]);
      if (seededMarker !== '1') {
        if (existing.keys.length === 0) {
          const seedPacket = buildSeedPacket(targetUsername, primaryDomain);
          await env.MAIL_TRANSIT_KV.put(
            `q:${targetUsername}:${seedPacket.id}`,
            JSON.stringify(seedPacket),
            { expirationTtl: TRANSIT_TTL_SECONDS }
          );
          seeded = true;
        }
        await env.MAIL_TRANSIT_KV.put(`meta:seeded:${targetUsername}`, '1');
      }
    }

    return jsonResponse({
      ok: true,
      username: targetUsername,
      vzMail,
      vzMailActivated: true,
      vzMailActivatedAt,
      seeded,
    });
  }

  // 4.5 POST /api/mail/attachments/upload — Store temporary attachment in R2 (max 10 MB, 7-day TTL, purged on download/send)
  if (url.pathname === '/api/mail/attachments/upload' && request.method === 'POST') {
    const ownerUser = sanitizeHandle(url.searchParams.get('ownerUser') || 'fadhil');
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const filename = sanitizeAttachmentFilename(url.searchParams.get('filename') || 'attachment.bin');
    const mimeType = stripHeaderInjection(
      request.headers.get('content-type') || 'application/octet-stream',
      120
    )
      .split(';')[0]
      .trim()
      .toLowerCase();

    const bin = await readBoundedBinary(request, MAIL_ATTACHMENT_MAX_TOTAL_BYTES);
    if (!bin.ok) {
      return jsonResponse(
        {
          ok: false,
          error: 'Ukuran lampiran melebihi batas maksimal 10 MB per email.',
        },
        bin.status
      );
    }
    if (bin.bytes.byteLength === 0) {
      return jsonResponse({ ok: false, error: 'File lampiran kosong.' }, 400);
    }
    if (!env.LINKS_MEDIA_R2) {
      return jsonResponse(
        {
          ok: false,
          error: 'Bucket R2 LINKS_MEDIA_R2 belum aktif untuk menampung lampiran sementara.',
        },
        503
      );
    }

    const attId = generateSecureId('att');
    const key = buildEphemeralAttachmentKey(ownerUser, attId);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + MAIL_ATTACHMENT_TTL_MS).toISOString();

    await env.LINKS_MEDIA_R2.put(key, bin.bytes, {
      httpMetadata: {
        contentType: mimeType || 'application/octet-stream',
        cacheControl: 'private, no-store',
      },
      customMetadata: {
        ownerUser,
        filename,
        mimeType: mimeType || 'application/octet-stream',
        sizeBytes: String(bin.bytes.byteLength),
        uploadedAt: now.toISOString(),
        expiresAt,
      },
    });

    return jsonResponse({
      ok: true,
      id: attId,
      ephemeralId: attId,
      ephemeralOwner: ownerUser,
      filename,
      mimeType: mimeType || 'application/octet-stream',
      sizeBytes: bin.bytes.byteLength,
      expiresAt,
      storageEngine: 'cloudflare-r2-ephemeral',
    });
  }

  // 4.6 GET /api/mail/attachments/:ownerUser/:attId — WhatsApp-style one-time download + immediate R2 purge
  if (url.pathname.startsWith('/api/mail/attachments/') && request.method === 'GET') {
    const rest = url.pathname.replace('/api/mail/attachments/', '').replace(/\/+$/, '');
    const parts = rest.split('/').filter(Boolean);
    if (parts.length < 2) {
      return jsonResponse({ ok: false, error: 'Parameter lampiran tidak valid.' }, 400);
    }
    const ownerUser = sanitizeHandle(decodeURIComponent(parts[0]));
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const attId = decodeURIComponent(parts[1]).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!attId) {
      return jsonResponse({ ok: false, error: 'ID lampiran tidak valid.' }, 400);
    }
    if (!env.LINKS_MEDIA_R2) {
      return jsonResponse(
        {
          ok: false,
          code: 'EXPIRED_OR_PURGED',
          error: 'Penyimpanan lampiran R2 tidak aktif atau media sudah terhapus.',
        },
        410
      );
    }

    const key = buildEphemeralAttachmentKey(ownerUser, attId);
    const obj = await env.LINKS_MEDIA_R2.get(key);
    if (!obj) {
      return jsonResponse(
        {
          ok: false,
          code: 'EXPIRED_OR_PURGED',
          error:
            'Media ini sudah tidak ada di server R2 (otomatis terhapus setelah diunduh atau melewati batas 7 hari). Minta pengirim untuk mengirim ulang.',
        },
        410
      );
    }

    const expiresAtStr = obj.customMetadata?.expiresAt || '';
    if (expiresAtStr && Date.now() > new Date(expiresAtStr).getTime()) {
      ctx.waitUntil(env.LINKS_MEDIA_R2.delete(key));
      return jsonResponse(
        {
          ok: false,
          code: 'EXPIRED_OR_PURGED',
          error:
            'Lampiran ini telah melewati batas simpan sementara 7 hari dan dihapus dari server R2. Minta pengirim untuk mengirim ulang.',
        },
        410
      );
    }

    const bytes = await obj.arrayBuffer();
    const filename = sanitizeAttachmentFilename(obj.customMetadata?.filename || 'attachment.bin');
    const contentType = getSafeAttachmentDownloadMime(obj.httpMetadata?.contentType);

    // WhatsApp-style Zero Retention: purge object from R2 immediately after serving to recipient
    ctx.waitUntil(env.LINKS_MEDIA_R2.delete(key));

    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-VZ-R2-Purged': 'true',
      },
    });
  }

  // 4.7 VZ Files (https://files.vz.gay / VikingFile) Same-Origin Proxy for Large Files (>10 MB)
  if (url.pathname.startsWith('/api/vzfiles/')) {
    const VIKING_API_BASE = 'https://vikingfile.com/api';
    const action = url.pathname.replace('/api/vzfiles/', '').replace(/\/+$/, '');

    const fetchVikingServer = async (): Promise<string> => {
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
    };

    const postVikingForm = async (endpoint: string, params: URLSearchParams): Promise<Response> => {
      const upstream = await fetch(`${VIKING_API_BASE}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
        },
        body: params.toString(),
      });
      const text = await upstream.text();
      try {
        return jsonResponse(JSON.parse(text) as Record<string, unknown>, upstream.status);
      } catch {
        return jsonResponse(
          { ok: false, error: text || 'Respons VikingFile tidak valid.' },
          upstream.status || 502
        );
      }
    };

    try {
      if (action === 'get-server' && request.method === 'GET') {
        const server = await fetchVikingServer();
        return jsonResponse({ ok: true, server });
      }

      if (action === 'get-upload-url' && request.method === 'POST') {
        const parsed = await readBoundedJson<{ size?: number }>(request);
        if (!parsed.ok) {
          return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        }
        const size = Number(parsed.data.size);
        if (!Number.isFinite(size) || size <= 0) {
          return jsonResponse({ ok: false, error: 'Ukuran file (bytes) tidak valid.' }, 400);
        }
        const params = new URLSearchParams();
        params.set('size', String(Math.floor(size)));
        return await postVikingForm('get-upload-url', params);
      }

      if (action === 'upload-part' && request.method === 'PUT') {
        const targetUrl = (request.headers.get('x-target-url') || '').trim();
        if (!targetUrl || !isAllowedVikingPartUrl(targetUrl)) {
          return jsonResponse(
            { ok: false, error: 'Target URL part VZ Files tidak diizinkan.' },
            400
          );
        }
        const buf = await request.arrayBuffer();
        if (buf.byteLength <= 0 || buf.byteLength > 25 * 1024 * 1024) {
          return jsonResponse(
            { ok: false, error: 'Ukuran part unggahan tidak valid (maks 25 MB/part).' },
            413
          );
        }
        const upstream = await fetch(targetUrl, {
          method: 'PUT',
          headers: { 'Content-Length': String(buf.byteLength) },
          body: buf,
        });
        const rawEtag = upstream.headers.get('etag') || upstream.headers.get('ETag') || '';
        const etag = rawEtag.replace(/^"|"$/g, '');
        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          return jsonResponse(
            { ok: false, error: errText || `Upload part gagal (HTTP ${upstream.status}).` },
            upstream.status
          );
        }
        return jsonResponse({ ok: true, etag });
      }

      if (action === 'complete-upload' && request.method === 'POST') {
        const parsed = await readBoundedJson<{
          key?: string;
          uploadId?: string;
          name?: string;
          user?: string;
          parts?: Array<{ PartNumber: number; ETag: string }>;
        }>(request);
        if (!parsed.ok) {
          return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
        }
        const { key, uploadId, name, user = '', parts } = parsed.data;
        if (!key || !uploadId || !name || !Array.isArray(parts) || parts.length === 0) {
          return jsonResponse(
            { ok: false, error: 'Parameter key, uploadId, name, dan parts wajib diisi.' },
            400
          );
        }
        const params = new URLSearchParams();
        params.set('key', String(key));
        params.set('uploadId', String(uploadId));
        params.set('name', String(name));
        params.set('user', String(user));
        parts.slice(0, 1000).forEach((part, index) => {
          params.set(`parts[${index}][PartNumber]`, String(part.PartNumber));
          params.set(`parts[${index}][ETag]`, String(part.ETag).replace(/^"|"$/g, ''));
        });
        return await postVikingForm('complete-upload', params);
      }

      if (action === 'legacy-upload' && request.method === 'POST') {
        const LEGACY_MAX_BYTES = 20 * 1024 * 1024; // Keep well under Cloudflare Worker 128 MB RAM limit
        const declaredLen = Number(request.headers.get('content-length') || '0');
        if (Number.isFinite(declaredLen) && declaredLen > LEGACY_MAX_BYTES) {
          return jsonResponse(
            {
              ok: false,
              error:
                'File >20 MB harus diunggah lewat mode multipart VZ Files agar aman dari batas memori Edge Worker.',
            },
            413
          );
        }
        const filenameHeader = request.headers.get('x-file-name') || 'upload.bin';
        let filename = 'upload.bin';
        try {
          filename = decodeURIComponent(filenameHeader).slice(0, 180) || 'upload.bin';
        } catch {
          filename = 'upload.bin';
        }
        const contentType =
          request.headers.get('content-type') || 'application/octet-stream';
        const bin = await readBoundedBinary(request, LEGACY_MAX_BYTES);
        if (!bin.ok) {
          return jsonResponse(
            {
              ok: false,
              error:
                'File >20 MB harus diunggah lewat mode multipart VZ Files agar aman dari batas memori Edge Worker.',
            },
            bin.status
          );
        }
        if (bin.bytes.byteLength <= 0) {
          return jsonResponse({ ok: false, error: 'Ukuran file tidak valid untuk legacy upload.' }, 400);
        }
        const serverUrl = await fetchVikingServer();
        const buf = bin.bytes;
        const form = new FormData();
        form.append('file', new Blob([buf.slice()], { type: contentType }), filename);
        form.append('user', '');
        const upstream = await fetch(serverUrl, { method: 'POST', body: form });
        const text = await upstream.text();
        try {
          return jsonResponse(JSON.parse(text) as Record<string, unknown>, upstream.status);
        } catch {
          return jsonResponse(
            { ok: false, error: text || 'Upload ke VZ Files gagal.' },
            upstream.status || 502
          );
        }
      }

      return jsonResponse({ ok: false, error: 'Endpoint VZ Files tidak ditemukan.' }, 404);
    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi layanan VZ Files (files.vz.gay).',
        },
        502
      );
    }
  }

  // 5. POST /api/mail/send — Dispatch outbound email via Brevo / Resend / cPanel / Cloudflare SEND_EMAIL
  if (url.pathname === '/api/mail/send' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      senderUser?: string;
      senderName?: string;
      fromAddress?: string;
      toAddress?: string;
      subject?: string;
      bodyText?: string;
      bodyHtml?: string;
      format?: OutboundEmailFormat;
      attachments?: Array<{
        id?: string;
        ephemeralId?: string;
        filename?: string;
        mimeType?: string;
        sizeBytes?: number;
      }>;
      externalLinks?: MailExternalLink[];
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const senderUser = sanitizeHandle(String(parsed.data.senderUser || 'fadhil'));
    const ownershipDenied = requireOwnership(senderUser);
    if (ownershipDenied) return ownershipDenied;
    const senderReserved = checkReservedUsername(senderUser);
    if (senderReserved.isReserved) {
      return jsonResponse(
        {
          ok: false,
          error: `Username "${senderReserved.canonical}" dicadangkan untuk sistem resmi @${primaryDomain} dan tidak dapat digunakan untuk mengirim email.`,
        },
        403
      );
    }
    const rawFrom = stripHeaderInjection(
      String(parsed.data.fromAddress || `${senderUser}@${primaryDomain}`),
      254
    ).toLowerCase();
    const toAddress = stripHeaderInjection(
      String(parsed.data.toAddress || ''),
      254
    ).toLowerCase();
    const subject =
      stripHeaderInjection(String(parsed.data.subject || '(Tanpa Subjek)'), 250) ||
      '(Tanpa Subjek)';
    const rawBodyHtml =
      typeof parsed.data.bodyHtml === 'string'
        ? parsed.data.bodyHtml.slice(0, MAX_EMAIL_BODY_CHARS)
        : '';
    const sanitizedBodyHtml = rawBodyHtml ? sanitizeEmailHtml(rawBodyHtml).html : '';
    const bodyText = (
      String(parsed.data.bodyText || '').trim() ||
      (sanitizedBodyHtml ? htmlToPlainText(sanitizedBodyHtml) : '')
    ).slice(0, MAX_EMAIL_BODY_CHARS);

    if (!isValidEmailAddress(toAddress)) {
      return jsonResponse(
        { ok: false, error: 'Alamat tujuan email tidak valid.' },
        400
      );
    }

    if (!bodyText && !sanitizedBodyHtml) {
      return jsonResponse(
        { ok: false, error: 'Isi pesan email tidak boleh kosong.' },
        400
      );
    }

    // Ensure sender can only send from their own canonical identity (+/. variations allowed)
    const resolvedFrom = resolveCanonicalEmail(rawFrom, [
      primaryDomain,
      ...DEFAULT_SUPPORTED_DOMAINS,
    ]);
    const safeFromAddress =
      resolvedFrom.isValid &&
      resolvedFrom.isSupportedDomain &&
      resolvedFrom.canonicalUsername === senderUser
        ? rawFrom
        : `${senderUser}@${primaryDomain}`;

    // Enforce daily outbound quota via KV when bound
    const quota = await getDailyQuotaUsage(env, senderUser);
    if (quota.usedToday >= quota.dailyLimit) {
      return jsonResponse(
        {
          ok: false,
          error: `Kuota kirim harian (${quota.dailyLimit}/hari) tercapai untuk menjaga reputasi domain @${primaryDomain}.`,
        },
        429
      );
    }

    // Load temporary R2 attachments (if any), enforcing max 5 files & 10 MB total
    const rawAttRefs = Array.isArray(parsed.data.attachments)
      ? parsed.data.attachments.slice(0, MAIL_ATTACHMENT_MAX_COUNT)
      : [];
    const loadedAttachments: Array<{
      r2Key: string;
      filename: string;
      mimeType: string;
      bytes: Uint8Array;
      contentBase64: string;
    }> = [];
    let totalAttachmentBytes = 0;

    if (rawAttRefs.length > 0 && env.LINKS_MEDIA_R2) {
      for (const ref of rawAttRefs) {
        const attId = String(ref.ephemeralId || ref.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (!attId) continue;
        const r2Key = buildEphemeralAttachmentKey(senderUser, attId);
        const obj = await env.LINKS_MEDIA_R2.get(r2Key);
        if (!obj) {
          return jsonResponse(
            {
              ok: false,
              error: `Lampiran "${ref.filename || attId}" sudah kedaluwarsa di R2. Unggah ulang file sebelum mengirim.`,
            },
            410
          );
        }
        const buf = new Uint8Array(await obj.arrayBuffer());
        totalAttachmentBytes += buf.byteLength;
        if (totalAttachmentBytes > MAIL_ATTACHMENT_MAX_TOTAL_BYTES) {
          return jsonResponse(
            {
              ok: false,
              error: 'Total ukuran seluruh lampiran melebihi batas maksimal 10 MB per email.',
            },
            413
          );
        }
        loadedAttachments.push({
          r2Key,
          filename: sanitizeAttachmentFilename(
            ref.filename || obj.customMetadata?.filename || 'attachment.bin'
          ),
          mimeType:
            ref.mimeType ||
            obj.httpMetadata?.contentType ||
            'application/octet-stream',
          bytes: buf,
          contentBase64: uint8ToBase64(buf),
        });
      }
    }

    const safeExternalLinks = sanitizeExternalLinksArray(parsed.data.externalLinks);
    const outboundFormat = normalizeOutboundEmailFormat(parsed.data.format);
    const renderedOutbound = buildOutboundEmailPayload(
      bodyText,
      safeExternalLinks,
      outboundFormat,
      sanitizedBodyHtml || undefined
    );

    const safeFromDisplayName = sanitizeDisplayName(
      String(parsed.data.senderName || senderUser),
      senderUser
    );
    const messageIdToken = generateSecureId('out');
    const rfcMessageId = `<${messageIdToken}@${primaryDomain}>`;
    const activeProvider = resolveOutboundProvider(env);
    let dispatchedVia =
      'Simulated Local Relay (set CPANEL_RELAY_URL+CPANEL_RELAY_SECRET, RESEND_API_KEY, BREVO_API_KEY, atau binding SEND_EMAIL untuk pengiriman live)';
    let liveEmailDispatched = false;

    if (activeProvider !== 'none') {
      try {
        const result = await dispatchOutboundEmail(activeProvider, env, {
          fromEmail: safeFromAddress,
          fromName: safeFromDisplayName,
          toEmail: toAddress,
          subject,
          text: renderedOutbound.textContent,
          html: renderedOutbound.htmlContent,
          format: renderedOutbound.format,
          rfcMessageId,
          attachments: loadedAttachments.map((a) => ({
            filename: a.filename,
            mimeType: a.mimeType,
            contentBase64: a.contentBase64,
            sizeBytes: a.bytes.byteLength,
          })),
        });
        if (!result.ok) {
          logError('outbound_provider_rejected', new Error(result.error), {
            senderUser,
            provider: activeProvider,
            domain: primaryDomain,
          });
          return jsonResponse(
            {
              ok: false,
              providerUsed: activeProvider,
              error: result.error,
            },
            502
          );
        }
        dispatchedVia = result.label;
        liveEmailDispatched = true;
      } catch (err) {
        logError('outbound_provider_exception', err, {
          senderUser,
          provider: activeProvider,
          domain: primaryDomain,
        });
        return jsonResponse(
          {
            ok: false,
            providerUsed: activeProvider,
            error: `Pengiriman email via ${activeProvider} mengalami gangguan koneksi. Periksa konfigurasi provider di Konsol Worker & Domain.`,
          },
          502
        );
      }
    }

    if (env.MAIL_TRANSIT_KV) {
      await env.MAIL_TRANSIT_KV.put(
        `quota:${quota.date}:${senderUser}`,
        String(quota.usedToday + 1),
        { expirationTtl: QUOTA_TTL_SECONDS }
      );
    }

    // Loopback routing into ephemeral transit queue if recipient is on an active domain
    const resolvedRecipient = resolveCanonicalEmail(toAddress, [
      primaryDomain,
      ...DEFAULT_SUPPORTED_DOMAINS,
    ]);
    let loopbackPacket: EphemeralMailPacket | null = null;

    if (resolvedRecipient.isValid && resolvedRecipient.isSupportedDomain) {
      const now = new Date();
      const pktId = generateSecureId('cf-loop');
      const recipientAttachments: EphemeralPacketAttachment[] = [];

      // Clone ephemeral R2 attachment for internal recipient (7-day TTL, purged on download)
      if (loadedAttachments.length > 0 && env.LINKS_MEDIA_R2) {
        const expiresAt = new Date(now.getTime() + MAIL_ATTACHMENT_TTL_MS).toISOString();
        for (const att of loadedAttachments) {
          const recAttId = generateSecureId('att');
          const recKey = buildEphemeralAttachmentKey(
            resolvedRecipient.canonicalUsername,
            recAttId
          );
          await env.LINKS_MEDIA_R2.put(recKey, att.bytes, {
            httpMetadata: {
              contentType: att.mimeType,
              cacheControl: 'private, no-store',
            },
            customMetadata: {
              ownerUser: resolvedRecipient.canonicalUsername,
              filename: att.filename,
              mimeType: att.mimeType,
              sizeBytes: String(att.bytes.byteLength),
              uploadedAt: now.toISOString(),
              expiresAt,
            },
          });
          recipientAttachments.push({
            id: recAttId,
            filename: att.filename,
            mimeType: att.mimeType,
            sizeBytes: att.bytes.byteLength,
            ephemeralId: recAttId,
            ephemeralOwner: resolvedRecipient.canonicalUsername,
            expiresAt,
          });
        }
      }

      loopbackPacket = {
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
        expiresAt: new Date(now.getTime() + TRANSIT_TTL_SECONDS * 1000).toISOString(),
        attachments: recipientAttachments,
        externalLinks: safeExternalLinks,
      };

      if (env.MAIL_TRANSIT_KV) {
        await env.MAIL_TRANSIT_KV.put(
          `q:${loopbackPacket.canonicalUser}:${loopbackPacket.id}`,
          JSON.stringify(loopbackPacket),
          { expirationTtl: TRANSIT_TTL_SECONDS }
        );
      }
    }

    // Immediately purge sender's temporary outbound R2 uploads so R2 stays at 0 bytes for sent mail!
    if (loadedAttachments.length > 0 && env.LINKS_MEDIA_R2) {
      const keysToDelete = loadedAttachments.map((a) => a.r2Key);
      ctx.waitUntil(
        Promise.allSettled(keysToDelete.map((k) => env.LINKS_MEDIA_R2!.delete(k)))
      );
    }

    logInfo('mail_outbound_processed', {
      senderUser,
      liveEmailDispatched,
      providerUsed: activeProvider,
      attachmentCount: loadedAttachments.length,
      routedToImyQueue: Boolean(loopbackPacket),
    });

    return jsonResponse({
      ok: true,
      kvBound: Boolean(env.MAIL_TRANSIT_KV),
      liveEmailDispatched,
      providerUsed: activeProvider,
      dispatchedVia,
      formatUsed: renderedOutbound.format,
      htmlLength: renderedOutbound.htmlContent?.length ?? 0,
      renderedHtml: renderedOutbound.htmlContent || null,
      rfcMessageId,
      sentAt: new Date().toISOString(),
      serverStoredCopy: false,
      r2AttachmentsPurged: loadedAttachments.length,
      quota: {
        usedToday: quota.usedToday + 1,
        dailyLimit: quota.dailyLimit,
      },
      routedToImyQueue: Boolean(loopbackPacket),
      loopbackPacket: env.MAIL_TRANSIT_KV ? null : loopbackPacket,
      resolvedRecipient,
    });
  }

  // 6. Standalone Shortlink API (`/api/links/shortlinks`) — D1 primary + KV fallback
  if (url.pathname === '/api/links/shortlinks' && request.method === 'GET') {
    const ownerParam = url.searchParams.get('owner')?.trim() || '';
    const slugsParam = url.searchParams.get('slugs')?.trim() || '';
    const storageEngine = getLinksStorageEngine(env);

    if (ownerParam) {
      const owner = sanitizeHandle(ownerParam);
      const ownershipDenied = requireOwnership(owner);
      if (ownershipDenied) return attachCorsHeaders(ownershipDenied, shortlinkCorsHeaders);
      const items = await listShortlinksByOwner(env, owner);
      return jsonResponse({ ok: true, storageEngine, items }, 200, shortlinkCorsHeaders);
    }

    if (slugsParam) {
      const slugs = slugsParam
        .split(',')
        .map((s) => sanitizeSlug(s))
        .filter(Boolean)
        .slice(0, 50);
      const fetched = await Promise.all(slugs.map((s) => getShortlinkRecord(env, s)));
      const items = fetched.filter((item): item is ShortlinkRecord => Boolean(item));
      return jsonResponse({ ok: true, storageEngine, items }, 200, shortlinkCorsHeaders);
    }

    return jsonResponse({ ok: true, storageEngine, items: [] }, 200, shortlinkCorsHeaders);
  }

  if (url.pathname === '/api/links/shortlinks' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      targetUrl?: string;
      customSlug?: string;
      slug?: string;
      title?: string;
      ownerUser?: string | null;
      turnstileToken?: string;
      'cf-turnstile-response'?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse(
        { ok: false, error: parsed.error },
        parsed.status,
        shortlinkCorsHeaders
      );
    }

    const requestedOwnerUser =
      typeof parsed.data.ownerUser === 'string' && parsed.data.ownerUser.trim()
        ? sanitizeHandle(parsed.data.ownerUser)
        : null;
    let ownerUser: string | null = requestedOwnerUser;

    let hasVerifiedAuth0Sso = false;
    let verifiedReclaimOwner: string | null = null;
    let verifiedShortlinkOwnerSub: string | null = null;
    let verifiedShortlinkOwnerEmail: string | null = null;
    const rawAuthHeader = (request.headers.get('Authorization') || '').trim();
    const hasBearerHeader = /^bearer\s+/i.test(rawAuthHeader);
    const hasSessionCookie = Boolean(readSessionTokenFromCookieHeader(request.headers.get('Cookie')));
    const ecosystemAuthOptions = {
      allowEcosystemClientIds: true,
      allowOpaqueUserinfoFallback: true,
    };

    if (requestedOwnerUser || hasBearerHeader || hasSessionCookie) {
      const authCheck = await requireAuthenticatedUser(
        requestedOwnerUser || undefined,
        ecosystemAuthOptions
      );
      if (authCheck.ok) {
        hasVerifiedAuth0Sso =
          authCheck.auth.mode === 'auth0_jwt' ||
          authCheck.auth.mode === 'auth0_userinfo' ||
          authCheck.auth.mode === 'session_cookie' ||
          authCheck.auth.mode === 'relay_token';
        if (authCheck.auth.user) {
          verifiedShortlinkOwnerSub = authCheck.auth.user.sub;
          verifiedShortlinkOwnerEmail = authCheck.auth.user.email || authCheck.auth.user.vzMail || null;
        }
        // Automatically bind shortlink to the verified SSO user's links.vz.gay account
        // when created from sibling VZ apps (builder, desk, files, etc.) with a Bearer SSO token.
        if (!ownerUser && authCheck.auth.user?.canonicalUsername) {
          ownerUser = authCheck.auth.user.canonicalUsername;
        }
        if (hasVerifiedAuth0Sso || authCheck.auth.mode === 'local_dev_fallback') {
          verifiedReclaimOwner = authCheck.auth.user?.canonicalUsername || ownerUser;
        }
      } else if (requestedOwnerUser) {
        // Explicit ownerUser was claimed in request body, so strict auth failure must reject
        return attachCorsHeaders(authCheck.response, shortlinkCorsHeaders);
      }
    }

    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      null;

    const refererHeader = request.headers.get('Referer');
    const rawTargetForGuard = String(parsed.data.targetUrl || '').trim();
    const antiBot = await verifyShortlinkAntiBotGuard({
      hasVerifiedAuth0Sso,
      ecosystemKeyHeader: request.headers.get('X-VZ-Ecosystem-Key'),
      expectedEcosystemApiKey: env.VZ_ECOSYSTEM_API_KEY,
      expectedEcosystemApiKeysCsv: env.VZ_ECOSYSTEM_API_KEYS,
      relayTokenHeader: request.headers.get('X-VZ-Relay-Token'),
      expectedRelayToken: env.RELAY_AUTH_TOKEN,
      originHeader: request.headers.get('Origin'),
      refererHeader,
      cfWorkerHeader: request.headers.get('CF-Worker'),
      targetUrl: rawTargetForGuard,
      extraAllowedOriginsCsv: env.VZ_ECOSYSTEM_ALLOWED_ORIGINS,
      turnstileToken: String(
        parsed.data.turnstileToken ?? parsed.data['cf-turnstile-response'] ?? ''
      ).trim(),
      turnstileSecretKey: env.TURNSTILE_SECRET_KEY,
      turnstileSecretAlias: env.TURNSTILE_SECRET,
      expectedHostnamesCsv: env.TURNSTILE_HOSTNAMES,
      clientIp,
      requestHostname: url.hostname,
      allowLocalDevFallback:
        isLocalDevHostname(url.hostname) || env.ALLOW_LOCAL_DEV_AUTH === 'true',
    });

    if (!antiBot.ok) {
      let refererHost: string | null = null;
      if (refererHeader) {
        try {
          refererHost = new URL(refererHeader).hostname.toLowerCase();
        } catch {
          refererHost = null;
        }
      }
      logInfo('shortlink_antibot_rejected', {
        status: antiBot.status,
        errorCodes: antiBot.errorCodes || [],
        origin: request.headers.get('Origin') || null,
        refererHost,
        cfWorker: request.headers.get('CF-Worker') || null,
        hasAuthHeader: Boolean(rawAuthHeader),
        hasEcosystemKey: Boolean(request.headers.get('X-VZ-Ecosystem-Key')),
        host: url.hostname,
      });
      return jsonResponse(
        {
          ok: false,
          error: antiBot.error,
          errorCodes: antiBot.errorCodes,
        },
        antiBot.status,
        shortlinkCorsHeaders
      );
    }

    // If authenticated via trusted VZ Ecosystem API Key / Origin / Worker and X-VZ-Actor-Email was forwarded
    // by a trusted backend (such as VZ Builder's app/api/shortlinks/route.ts), bind ownerUser to that SSO account
    if (
      !ownerUser &&
      (antiBot.mode === 'vz_ecosystem_api_key' ||
        antiBot.mode === 'vz_ecosystem_origin' ||
        antiBot.mode === 'vz_ecosystem_referer' ||
        antiBot.mode === 'vz_ecosystem_worker')
    ) {
      const forwardedActorEmail = (request.headers.get('X-VZ-Actor-Email') || '').trim().toLowerCase();
      if (forwardedActorEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forwardedActorEmail)) {
        const handleCandidate = sanitizeHandle(forwardedActorEmail.split('@')[0] || '');
        if (handleCandidate) {
          ownerUser = handleCandidate;
        }
      }
    }

    if (antiBot.mode === 'turnstile_verified') {
      logInfo('shortlink_antibot_verified', {
        mode: antiBot.mode,
        turnstileHostname: antiBot.turnstileHostname || null,
        host: url.hostname,
      });
    }

    if (
      (antiBot.mode === 'vz_ecosystem_origin' ||
        antiBot.mode === 'vz_ecosystem_referer' ||
        antiBot.mode === 'vz_ecosystem_worker') &&
      clientIp
    ) {
      const allowedBurst = await checkShortlinkOriginBurstLimit(env, clientIp);
      if (!allowedBurst) {
        return jsonResponse(
          {
            ok: false,
            error:
              'Terlalu banyak permintaan pembuatan shortlink dari IP ini. Coba lagi dalam 1 menit atau gunakan API Key ekosistem VZ.',
          },
          429,
          shortlinkCorsHeaders
        );
      }
    }

    const targetSafety = await runWorkerShortlinkTargetSafety(
      env,
      String(parsed.data.targetUrl || ''),
      ctx
    );
    if (!targetSafety.ok || !targetSafety.safeTarget) {
      logInfo('shortlink_target_blocked', {
        action: 'create',
        blockReason: targetSafety.blockReason || 'invalid_url',
        safeBrowsingThreatType: targetSafety.safeBrowsingThreatType || null,
        host: url.hostname,
      });
      return jsonResponse(
        {
          ok: false,
          error:
            targetSafety.error ||
            'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
        },
        400,
        shortlinkCorsHeaders
      );
    }
    const safeTarget = targetSafety.safeTarget;

    const rawCustom = String(parsed.data.customSlug ?? parsed.data.slug ?? '').trim();
    let finalSlug = '';
    let isCustomSlug = false;
    let reclaimedRetiredSlug = false;

    if (rawCustom) {
      const customSlugCheck = validateCustomShortlinkSlug(rawCustom);
      if (!customSlugCheck.ok) {
        logInfo('shortlink_custom_slug_blocked', {
          action: 'create',
          ruleId: customSlugCheck.ruleId || 'invalid_format',
          host: url.hostname,
        });
        return jsonResponse(
          {
            ok: false,
            error: customSlugCheck.error,
          },
          400,
          shortlinkCorsHeaders
        );
      }
      const cleanCustom = customSlugCheck.slug;
      const [existing, retired] = await Promise.all([
        getShortlinkRecord(env, cleanCustom),
        getRetiredShortlinkRecord(env, cleanCustom),
      ]);
      if (existing || (retired && !canReclaimRetiredSlug(retired, verifiedReclaimOwner))) {
        return jsonResponse(
          {
            ok: false,
            error: `Slug "${cleanCustom}" tidak tersedia. Pilih slug lain atau kosongkan untuk kode acak.`,
          },
          409,
          shortlinkCorsHeaders
        );
      }
      finalSlug = cleanCustom;
      isCustomSlug = true;
      reclaimedRetiredSlug = Boolean(retired);
    } else {
      finalSlug = await generateFreshAvailableShortlinkSlug(env, 6);
    }

    const title = stripHeaderInjection(String(parsed.data.title || ''), 120);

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

    await saveShortlinkRecord(env, record);
    if (
      env.LINKS_DB &&
      (verifiedShortlinkOwnerSub || verifiedShortlinkOwnerEmail) &&
      (await ensureLinksD1Schema(env))
    ) {
      await env.LINKS_DB.prepare(
        'UPDATE shortlinks SET owner_sub = COALESCE(?, owner_sub), owner_email = COALESCE(?, owner_email) WHERE slug = ?'
      )
        .bind(verifiedShortlinkOwnerSub, verifiedShortlinkOwnerEmail, record.slug)
        .run()
        .catch(() => {});
    }
    if (reclaimedRetiredSlug) {
      await clearRetiredShortlinkSlug(env, finalSlug);
    }

    return jsonResponse(
      {
        ok: true,
        storageEngine: getLinksStorageEngine(env),
        antiBotMode: antiBot.mode,
        shortUrl: buildShortlinkFullUrl(primaryDomain, record.slug, 'root'),
        record,
      },
      201,
      shortlinkCorsHeaders
    );
  }

  if (url.pathname.startsWith('/api/links/shortlinks/') && request.method === 'PATCH') {
    const oldSlug = sanitizeSlug(url.pathname.replace('/api/links/shortlinks/', ''));
    if (!oldSlug) {
      return jsonResponse({ ok: false, error: 'Slug shortlink tidak valid.' }, 400);
    }

    const existing = await getShortlinkRecord(env, oldSlug);
    if (!existing) {
      return jsonResponse({ ok: false, error: 'Shortlink tidak ditemukan.' }, 404);
    }

    if (!existing.ownerUser) {
      return jsonResponse(
        {
          ok: false,
          error: 'Shortlink tamu (non-SSO) tidak dapat diedit. Masuk dengan SSO untuk mengelola shortlink akun.',
        },
        403
      );
    }

    const ownershipDenied = requireOwnership(existing.ownerUser);
    if (ownershipDenied) return ownershipDenied;

    const parsed = await readBoundedJson<{
      newSlug?: string;
      slug?: string;
      targetUrl?: string;
      title?: string;
      oldSlugAction?: string;
      pathMode?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const rawNextSlug = String(parsed.data.newSlug ?? parsed.data.slug ?? oldSlug).trim();
    const isSlugChanging = rawNextSlug.toLowerCase() !== oldSlug;
    let finalSlug = oldSlug;

    if (isSlugChanging) {
      const nextSlugCheck = validateCustomShortlinkSlug(rawNextSlug);
      if (!nextSlugCheck.ok) {
        logInfo('shortlink_custom_slug_blocked', {
          action: 'update',
          ruleId: nextSlugCheck.ruleId || 'invalid_format',
        });
        return jsonResponse(
          {
            ok: false,
            error: nextSlugCheck.error,
          },
          400
        );
      }
      const cleanNextSlug = nextSlugCheck.slug;
      if (cleanNextSlug !== oldSlug) {
        const [conflict, retired] = await Promise.all([
          getShortlinkRecord(env, cleanNextSlug),
          getRetiredShortlinkRecord(env, cleanNextSlug),
        ]);
        if (conflict || (retired && !canReclaimRetiredSlug(retired, existing.ownerUser))) {
          return jsonResponse(
            {
              ok: false,
              error: `Slug "${cleanNextSlug}" tidak tersedia. Silakan pilih slug lain.`,
            },
            409
          );
        }
      }
      finalSlug = cleanNextSlug;
    }

    const targetSafety = await runWorkerShortlinkTargetSafety(
      env,
      String(parsed.data.targetUrl ?? existing.targetUrl),
      ctx
    );
    if (!targetSafety.ok || !targetSafety.safeTarget) {
      logInfo('shortlink_target_blocked', {
        action: 'update',
        slug: oldSlug,
        blockReason: targetSafety.blockReason || 'invalid_url',
        safeBrowsingThreatType: targetSafety.safeBrowsingThreatType || null,
      });
      return jsonResponse(
        {
          ok: false,
          error:
            targetSafety.error ||
            'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
        },
        400
      );
    }
    const safeTarget = targetSafety.safeTarget;

    const nextTitle =
      parsed.data.title !== undefined
        ? stripHeaderInjection(String(parsed.data.title || ''), 120)
        : existing.title;

    const oldSlugAction: 'disable' | 'keep_alias' =
      parsed.data.oldSlugAction === 'keep_alias' ? 'keep_alias' : 'disable';
    const requestedPathMode: ShortlinkPathMode | undefined =
      parsed.data.pathMode === 'root' || parsed.data.pathMode === 'legacy_s'
        ? parsed.data.pathMode
        : undefined;

    const updateResult = await updateShortlinkRecord(
      env,
      existing,
      finalSlug,
      safeTarget,
      nextTitle,
      oldSlugAction,
      requestedPathMode
    );

    if (!updateResult.ok) {
      return jsonResponse(
        {
          ok: false,
          error: `Slug "${finalSlug}" tidak tersedia. Silakan pilih slug lain.`,
        },
        409
      );
    }

    logInfo('shortlink_updated', {
      oldSlug,
      newSlug: updateResult.record.slug,
      pathMode: updateResult.record.pathMode || 'root',
      oldSlugAction: finalSlug !== oldSlug ? oldSlugAction : 'unchanged',
      storageEngine: getLinksStorageEngine(env),
    });

    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      previousSlug: oldSlug,
      oldSlugAction: finalSlug !== oldSlug ? oldSlugAction : 'disable',
      shortUrl: buildShortlinkFullUrl(
        primaryDomain,
        updateResult.record.slug,
        updateResult.record.pathMode
      ),
      record: updateResult.record,
      aliasRecord: updateResult.aliasRecord,
    });
  }

  if (url.pathname.startsWith('/api/links/shortlinks/') && request.method === 'DELETE') {
    const slug = sanitizeSlug(url.pathname.replace('/api/links/shortlinks/', ''));
    if (!slug) {
      return jsonResponse({ ok: false, error: 'Slug tidak valid.' }, 400);
    }
    const ownerParam = url.searchParams.get('owner')?.trim();
    const requestedOwner = ownerParam ? sanitizeHandle(ownerParam) : null;
    const mode = url.searchParams.get('mode') === 'recycle' ? 'recycle' : 'permanent';
    const existingRecord = await getShortlinkRecord(env, slug);
    let effectiveOwner: string | null = requestedOwner;

    if (existingRecord?.ownerUser) {
      const authCheck = await requireAuthenticatedUser(existingRecord.ownerUser);
      if (!authCheck.ok) return authCheck.response;
      effectiveOwner = authCheck.auth.user
        ? authCheck.auth.user.canonicalUsername
        : requestedOwner || existingRecord.ownerUser;
    } else if (requestedOwner) {
      const authCheck = await requireAuthenticatedUser(requestedOwner);
      if (!authCheck.ok) return authCheck.response;
    }

    const result = await deleteShortlinkRecord(
      env,
      slug,
      effectiveOwner,
      mode === 'recycle' ? 'recycled' : 'deleted'
    );
    const ownerUser = effectiveOwner;
    if (result.forbidden) {
      return jsonResponse(
        { ok: false, error: 'Anda tidak memiliki izin menghapus shortlink milik akun lain.' },
        403
      );
    }
    let recycleRecord: RecycleBinRecord | null = null;
    if (result.deleted && result.record && mode === 'recycle' && ownerUser) {
      recycleRecord = await addItemToRecycleBin(
        env,
        ownerUser,
        'shortlink',
        buildShortlinkDisplayUrl(primaryDomain, result.record.slug, result.record.pathMode),
        result.record.title || result.record.targetUrl,
        result.record as unknown as Record<string, unknown>
      );
    }
    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      deletedSlug: slug,
      deleted: result.deleted,
      mode,
      movedToRecycleBin: Boolean(recycleRecord),
      recycleId: recycleRecord?.id || null,
    });
  }

  // 7. Recycle Bin API (14-Day Auto-Purge) for All VZ Links Items
  if (url.pathname === '/api/links/recycle-bin' && request.method === 'GET') {
    const ownerParam = url.searchParams.get('owner')?.trim() || '';
    if (!ownerParam) {
      return jsonResponse({ ok: false, error: 'Parameter owner diperlukan.' }, 400);
    }
    const ownerUser = sanitizeHandle(ownerParam);
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const items = await listRecycleBinItems(env, ownerUser);
    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      retentionDays: 14,
      items,
    });
  }

  if (url.pathname === '/api/links/recycle-bin' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      ownerUser?: string;
      itemType?: RecycleBinItemType;
      label?: string;
      summary?: string;
      payload?: Record<string, unknown>;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const ownerUser = sanitizeHandle(String(parsed.data.ownerUser || ''));
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const itemType = parsed.data.itemType;
    if (itemType !== 'bio_link' && itemType !== 'bio_page' && itemType !== 'shortlink') {
      return jsonResponse({ ok: false, error: 'Tipe item Recycle Bin tidak valid.' }, 400);
    }
    const record = await addItemToRecycleBin(
      env,
      ownerUser,
      itemType,
      String(parsed.data.label || itemType),
      String(parsed.data.summary || ''),
      parsed.data.payload && typeof parsed.data.payload === 'object' ? parsed.data.payload : {}
    );
    return jsonResponse({ ok: true, record }, 201);
  }

  if (url.pathname === '/api/links/recycle-bin/restore' && request.method === 'POST') {
    const parsed = await readBoundedJson<{ ownerUser?: string; id?: string }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const ownerUser = sanitizeHandle(String(parsed.data.ownerUser || ''));
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const itemId = String(parsed.data.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    if (!itemId) {
      return jsonResponse({ ok: false, error: 'ID item tidak valid.' }, 400);
    }

    const item = await getRecycleBinItem(env, ownerUser, itemId);
    if (!item) {
      return jsonResponse(
        { ok: false, error: 'Item tidak ditemukan atau sudah kedaluwarsa (> 14 hari).' },
        404
      );
    }

    if (item.itemType === 'shortlink') {
      const rawPayload = item.payload as Partial<ShortlinkRecord>;
      const targetSafety = await runWorkerShortlinkTargetSafety(
        env,
        String(rawPayload.targetUrl || ''),
        ctx
      );
      if (!targetSafety.ok || !targetSafety.safeTarget) {
        await hardDeleteRecycleBinItem(env, ownerUser, itemId);
        return jsonResponse(
          {
            ok: false,
            error: targetSafety.error || 'URL shortlink tidak valid untuk dipulihkan.',
          },
          400
        );
      }
      const safeTarget = targetSafety.safeTarget;
      const restoredSlugCheck = validateCustomShortlinkSlug(String(rawPayload.slug || ''));
      const candidateSlug = restoredSlugCheck.ok ? restoredSlugCheck.slug : null;
      let targetSlug = candidateSlug || (await generateFreshAvailableShortlinkSlug(env, 6));
      let replacedSlugDueToConflict = !candidateSlug;
      if (candidateSlug) {
        const [conflict, retired] = await Promise.all([
          getShortlinkRecord(env, targetSlug),
          getRetiredShortlinkRecord(env, targetSlug),
        ]);
        if (retired?.reason === 'admin_takedown') {
          await hardDeleteRecycleBinItem(env, ownerUser, itemId);
          return jsonResponse(
            {
              ok: false,
              error:
                'Shortlink ini telah dinonaktifkan oleh moderasi dan tidak dapat dipulihkan.',
            },
            403
          );
        }
        if (conflict || (retired && !canReclaimRetiredSlug(retired, ownerUser))) {
          targetSlug = await generateFreshAvailableShortlinkSlug(env, 7);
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
      await saveShortlinkRecord(env, restored);
      await clearRetiredShortlinkSlug(env, restored.slug);
      await hardDeleteRecycleBinItem(env, ownerUser, itemId);
      return jsonResponse({
        ok: true,
        itemType: 'shortlink',
        restoredSlug: restored.slug,
        record: restored,
      });
    }

    // Restoring Bio Link or Bio Page respects the 3-day bio delete cooldown
    const cooldown = await getBioDeleteCooldown(env, ownerUser);
    if (cooldown.active) {
      return jsonResponse(
        {
          ok: false,
          error: 'Profil Bio sedang dalam masa tunggu 3 hari pasca penghapusan permanen.',
          cooldown,
        },
        429
      );
    }

    const existing = await getBioWorkspaceFromStorage(env, ownerUser);
    if (!existing) {
      return jsonResponse(
        { ok: false, error: 'Simpan profil Bio utama terlebih dahulu sebelum memulihkan item ini.' },
        400
      );
    }

    if (item.itemType === 'bio_page') {
      const pagePayload = item.payload as Partial<BioPageRecord>;
      const baseSlug = sanitizePageSlug(String(pagePayload.pageSlug || '')) || `page-${Date.now().toString(36).slice(-4)}`;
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
      const updated = await saveBioWorkspaceToStorage(env, ownerUser, {
        ...existing,
        pages: [...existing.pages, restoredPage],
      });
      await hardDeleteRecycleBinItem(env, ownerUser, itemId);
      return jsonResponse({ ok: true, itemType: 'bio_page', data: updated });
    }

    // itemType === 'bio_link'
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
    const updated = await saveBioWorkspaceToStorage(env, ownerUser, {
      ...existing,
      pages: nextPages,
    });
    await hardDeleteRecycleBinItem(env, ownerUser, itemId);
    return jsonResponse({ ok: true, itemType: 'bio_link', data: updated });
  }

  if (url.pathname === '/api/links/recycle-bin' && request.method === 'DELETE') {
    const ownerParam = url.searchParams.get('owner')?.trim() || '';
    if (!ownerParam) {
      return jsonResponse({ ok: false, error: 'Parameter owner diperlukan.' }, 400);
    }
    const ownerUser = sanitizeHandle(ownerParam);
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const purgedCount = await emptyRecycleBinForOwner(env, ownerUser);
    return jsonResponse({ ok: true, purgedCount });
  }

  if (url.pathname.startsWith('/api/links/recycle-bin/') && request.method === 'DELETE') {
    const ownerParam = url.searchParams.get('owner')?.trim() || '';
    if (!ownerParam) {
      return jsonResponse({ ok: false, error: 'Parameter owner diperlukan.' }, 400);
    }
    const ownerUser = sanitizeHandle(ownerParam);
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;
    const itemId = url.pathname
      .replace('/api/links/recycle-bin/', '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 80);
    if (!itemId) {
      return jsonResponse({ ok: false, error: 'ID item tidak valid.' }, 400);
    }
    await hardDeleteRecycleBinItem(env, ownerUser, itemId);
    return jsonResponse({ ok: true, deletedId: itemId });
  }

  // 8. Multi-Page Link-in-Bio API (`/api/links/bio/:username`, `/status`, DELETE, `/bio-click`)
  if (
    url.pathname.startsWith('/api/links/bio/') &&
    url.pathname.endsWith('/status') &&
    request.method === 'PATCH'
  ) {
    const trimmed = url.pathname
      .replace('/api/links/bio/', '')
      .replace(/\/status$/, '');
    const username = sanitizeHandle(decodeURIComponent(trimmed || ''));
    const ownershipDenied = requireOwnership(username);
    if (ownershipDenied) return ownershipDenied;
    const reserved = checkReservedUsername(username);
    if (reserved.isReserved) {
      return jsonResponse(
        { ok: false, error: `Username "${reserved.canonical}" dicadangkan untuk sistem.` },
        403
      );
    }
    const parsed = await readBoundedJson<{ isDeactivated?: boolean }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const existing = await getBioWorkspaceFromStorage(env, username);
    if (!existing) {
      return jsonResponse(
        { ok: false, error: 'Profil Bio belum tersimpan di server.' },
        404
      );
    }
    const isDeactivated = parsed.data.isDeactivated === true;
    const saved = await saveBioWorkspaceToStorage(env, username, {
      ...existing,
      isDeactivated,
      deactivatedAt: isDeactivated ? new Date().toISOString() : null,
    });
    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      data: saved,
    });
  }

  if (url.pathname.startsWith('/api/links/bio/') && request.method === 'GET') {
    const rawUser = decodeURIComponent(url.pathname.replace('/api/links/bio/', '').split('/')[0] || '');
    const username = sanitizeHandle(rawUser);
    const reserved = checkReservedUsername(username);
    const bypassCache =
      Boolean(request.headers.get('Authorization')) || url.searchParams.get('fresh') === '1';
    const [data, cooldown] = await Promise.all([
      getBioWorkspaceFromStorage(env, username, { useEdgeCache: !bypassCache, ctx }),
      getBioDeleteCooldown(env, username),
    ]);
    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      configured: Boolean(data),
      username,
      reserved: reserved.isReserved,
      cooldown,
      data,
    });
  }

  if (url.pathname.startsWith('/api/links/bio/') && request.method === 'PUT') {
    const rawUser = decodeURIComponent(url.pathname.replace('/api/links/bio/', '').split('/')[0] || '');
    const username = sanitizeHandle(rawUser);
    const ownershipDenied = requireOwnership(username);
    if (ownershipDenied) return ownershipDenied;
    const reserved = checkReservedUsername(username);
    if (reserved.isReserved) {
      return jsonResponse(
        {
          ok: false,
          error: `Username "${reserved.canonical}" dicadangkan untuk sistem resmi ${primaryDomain} dan tidak dapat diklaim.`,
        },
        403
      );
    }
    const cooldown = await getBioDeleteCooldown(env, username);
    if (cooldown.active) {
      return jsonResponse(
        {
          ok: false,
          error:
            'Profil Bio sedang dalam masa tunggu 3 hari pasca penghapusan permanen untuk mencegah penyalahgunaan database.',
          cooldown,
        },
        429
      );
    }
    const parsed = await readBoundedJson<Record<string, unknown>>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const saved = await saveBioWorkspaceToStorage(env, username, parsed.data);
    if (env.LINKS_DB && verifiedAuth?.user && (await ensureLinksD1Schema(env))) {
      const ownerSub = verifiedAuth.user.sub;
      const ownerEmail = verifiedAuth.user.email || verifiedAuth.user.vzMail || null;
      await env.LINKS_DB.batch([
        env.LINKS_DB.prepare(
          'UPDATE bio_profiles SET owner_sub = COALESCE(?, owner_sub), owner_email = COALESCE(?, owner_email) WHERE username = ?'
        ).bind(ownerSub, ownerEmail, username),
        env.LINKS_DB.prepare(
          'UPDATE bio_pages SET owner_sub = COALESCE(?, owner_sub), owner_email = COALESCE(?, owner_email) WHERE username = ?'
        ).bind(ownerSub, ownerEmail, username),
      ]).catch(() => {});
    }
    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      configured: true,
      cooldown: { active: false, deletedAt: null, unlockAt: null, remainingMs: 0 },
      data: saved,
    });
  }

  if (url.pathname.startsWith('/api/links/bio/') && request.method === 'DELETE') {
    const rawUser = decodeURIComponent(url.pathname.replace('/api/links/bio/', '').split('/')[0] || '');
    const username = sanitizeHandle(rawUser);
    const ownershipDenied = requireOwnership(username);
    if (ownershipDenied) return ownershipDenied;
    const cooldown = await hardDeleteBioProfileAndSetCooldown(env, username);
    return jsonResponse({
      ok: true,
      storageEngine: getLinksStorageEngine(env),
      deleted: true,
      username,
      cooldown,
    });
  }

  if (url.pathname === '/api/links/bio-click' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      username?: string;
      pageSlug?: string;
      linkId?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }
    const username = sanitizeHandle(String(parsed.data.username || ''));
    const pageSlug = sanitizePageSlug(String(parsed.data.pageSlug || '')) ?? '';
    const linkId = String(parsed.data.linkId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 80);
    if (!linkId) {
      return jsonResponse({ ok: false, error: 'linkId tidak valid.' }, 400);
    }
    const clicks = await incrementBioLinkClickInStorage(env, username, pageSlug, linkId);
    return jsonResponse({ ok: true, clicks });
  }

  // 9. Dedicated Bio Link AVIF Avatar API (`/api/links/avatar/:username` & `/:pageSlug`)
  //    Primary: Cloudflare R2 (`LINKS_MEDIA_R2`) -> Fallback: D1 (`bio_avatars`) -> KV (`LINKS_KV`)
  if (url.pathname.startsWith('/api/links/avatar/')) {
    const rest = url.pathname.replace('/api/links/avatar/', '').replace(/\/+$/, '');
    const parts = rest.split('/').filter(Boolean);
    const rawUser = decodeURIComponent(parts[0] || '');
    const rawPage = parts[1] ? decodeURIComponent(parts[1]) : '';
    if (!rawUser) {
      return jsonResponse({ ok: false, error: 'Username diperlukan.' }, 400);
    }
    const username = sanitizeHandle(rawUser);
    const pageSlug = rawPage ? sanitizePageSlug(rawPage) : '';
    if (pageSlug === null) {
      return jsonResponse({ ok: false, error: 'Slug halaman tidak valid.' }, 400);
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      const stored = await getAvatarFromStorage(env, username, pageSlug);
      if (!stored) {
        return new Response(null, {
          status: 404,
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      const hasVersion = Boolean(url.searchParams.get('v'));
      return new Response(request.method === 'HEAD' ? null : stored.body, {
        status: 200,
        headers: {
          'Content-Type': stored.contentType,
          'Cache-Control': hasVersion
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'cross-origin',
        },
      });
    }

    if (request.method === 'PUT') {
      const ownershipDenied = requireOwnership(username);
      if (ownershipDenied) return ownershipDenied;
      const reserved = checkReservedUsername(username);
      if (reserved.isReserved) {
        return jsonResponse(
          { ok: false, error: `Username "${reserved.canonical}" dicadangkan untuk sistem.` },
          403
        );
      }
      const cooldown = await getBioDeleteCooldown(env, username);
      if (cooldown.active) {
        return jsonResponse(
          {
            ok: false,
            error: 'Profil Bio sedang dalam masa tunggu 3 hari pasca penghapusan permanen.',
            cooldown,
          },
          429
        );
      }

      // Accept ANY supported image format up to 10 MB for server-side AVIF conversion
      const bin = await readBoundedBinary(request, AVATAR_RAW_UPLOAD_MAX_BYTES);
      if (!bin.ok) {
        return jsonResponse(
          { ok: false, error: 'Ukuran gambar sumber melebihi batas maksimal 10 MB.' },
          bin.status
        );
      }

      const sourceBytes = bin.bytes.byteLength;
      const sourceMime = detectRawImageMime(bin.bytes);
      if (!sourceMime) {
        return jsonResponse(
          {
            ok: false,
            error:
              'Format berkas tidak dikenali sebagai gambar raster yang aman (mendukung JPG, PNG, WebP, GIF, AVIF, HEIC, BMP, TIFF).',
          },
          400
        );
      }

      let finalBytes: Uint8Array = bin.bytes;
      let finalMime: string = sourceMime;
      let convertedBy:
        | 'cloudflare-images-avif'
        | 'client-avif'
        | 'client-webp-fallback'
        | 'passthrough-raw' = 'passthrough-raw';

      const alreadyCompactAvifOrWebp = detectValidatedAvatarMime(bin.bytes);
      const forceServerConvert = url.searchParams.get('convert') === 'server';

      // Server-side Image Converter: convert ANY uploaded image -> AVIF (512x512 cover) via Cloudflare Images Binding
      if (
        env.IMAGES &&
        (forceServerConvert || alreadyCompactAvifOrWebp !== 'image/avif')
      ) {
        try {
          const stream = new Response(bin.bytes.slice()).body;
          if (stream) {
            const transformed = await env.IMAGES.input(stream)
              .transform({ width: 512, height: 512, fit: 'cover' })
              .output({ format: 'image/avif', quality: 80 });
            const avifRes = transformed.response();
            const avifBuf = new Uint8Array(await avifRes.arrayBuffer());
            if (avifBuf.byteLength > 12) {
              finalBytes = avifBuf;
              finalMime = 'image/avif';
              convertedBy = 'cloudflare-images-avif';
            }
          }
        } catch (imgErr) {
          logError('cf_images_avif_convert_fallback', imgErr, {
            username,
            sourceMime,
            sourceBytes,
          });
        }
      }

      if (convertedBy !== 'cloudflare-images-avif') {
        if (alreadyCompactAvifOrWebp === 'image/avif') {
          finalMime = 'image/avif';
          convertedBy = 'client-avif';
        } else if (alreadyCompactAvifOrWebp === 'image/webp') {
          finalMime = 'image/webp';
          convertedBy = 'client-webp-fallback';
        } else if (
          SAFE_STORED_AVATAR_MIMES.has(sourceMime) &&
          sourceBytes <= 2 * 1024 * 1024
        ) {
          finalMime = sourceMime;
          convertedBy = 'passthrough-raw';
        } else {
          return jsonResponse(
            {
              ok: false,
              error:
                'Konverter AVIF Cloudflare Images (env.IMAGES) belum aktif pada akun Cloudflare ini. Gunakan opsi Crop 1:1 untuk kompresi otomatis AVIF di browser atau aktifkan Cloudflare Images Free Tier (5.000/bulan gratis).',
            },
            422
          );
        }
      }

      const mediaEngine = await putAvatarToStorage(
        env,
        username,
        pageSlug,
        finalBytes,
        finalMime
      );
      await invalidateBioEdgeCache(username);
      const version = Date.now().toString(36);
      const avatarPath = pageSlug
        ? `/api/links/avatar/${encodeURIComponent(username)}/${encodeURIComponent(pageSlug)}?v=${version}`
        : `/api/links/avatar/${encodeURIComponent(username)}?v=${version}`;

      return jsonResponse({
        ok: true,
        avatarUrl: avatarPath,
        contentType: finalMime,
        sourceMime,
        sourceBytes,
        byteSize: finalBytes.byteLength,
        convertedBy,
        mediaStorageEngine: mediaEngine,
      });
    }

    if (request.method === 'DELETE') {
      const ownershipDenied = requireOwnership(username);
      if (ownershipDenied) return ownershipDenied;
      await deleteAvatarFromStorage(env, username, pageSlug);
      await invalidateBioEdgeCache(username);
      return jsonResponse({
        ok: true,
        deleted: true,
        username,
        pageSlug,
      });
    }
  }

  // 9.5 Same-Origin Domain Verification Proxy (`GET /api/mail/verify-domain?domain=...`)
  //     Executes Cloudflare DoH (MX, SPF, DMARC, DKIM) & authoritative RDAP at the edge
  //     so strict browser CSP and RDAP CORS never cause false "missing" DNS warnings.
  if (url.pathname === '/api/mail/verify-domain' && request.method === 'GET') {
    const rawDomain = (url.searchParams.get('domain') || '').trim().slice(0, 253);
    if (!rawDomain) {
      return jsonResponse({ ok: false, error: 'Parameter domain diperlukan.' }, 400);
    }
    const result = await verifyDomainAtEdge(rawDomain);
    if (!result) {
      return jsonResponse({ ok: false, error: 'Format domain tidak valid.' }, 400);
    }
    return jsonResponse(result as unknown as Record<string, unknown>, 200, {
      'Cache-Control': 'public, max-age=120',
    });
  }

  // 10. Non-AI VZ Search Grounding Proxy (`GET /api/mail/vz-search?q=...&page=...`)
  //     Fetches live web index results from https://search.vz.gay/api/search?q=...
  if (url.pathname === '/api/mail/vz-search' && request.method === 'GET') {
    const rawQ = (url.searchParams.get('q') || '').trim().slice(0, 240);
    const rawPage = parseInt(url.searchParams.get('page') || '1', 10);
    const page = Number.isFinite(rawPage) ? Math.min(20, Math.max(1, rawPage)) : 1;

    if (!rawQ) {
      return jsonResponse(
        { ok: false, error: 'Parameter pencarian q diperlukan.' },
        400
      );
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
        return jsonResponse(
          {
            ok: false,
            query: rawQ,
            page,
            searchUrl: searchPageUrl,
            error: data?.error || 'Tidak dapat memuat hasil dari search.vz.gay saat ini.',
          },
          502
        );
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

      return jsonResponse({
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
      return jsonResponse(
        {
          ok: false,
          query: rawQ,
          page,
          searchUrl: searchPageUrl,
          error: 'Gagal menghubungi layanan search.vz.gay.',
        },
        502
      );
    }
  }

  // 11. VZ Mail Blocklist Management (`/api/mail/blocklist` & `/api/mail/blocklist/:id`)
  if (url.pathname === '/api/mail/blocklist' && request.method === 'GET') {
    const ownerUser = sanitizeHandle(
      url.searchParams.get('username') || verifiedAuth?.user?.canonicalUsername || ''
    );
    if (!ownerUser) {
      return jsonResponse({ ok: false, error: 'Parameter username diperlukan.' }, 400);
    }
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;

    const items = await listMailBlocklist(env, ownerUser);
    return jsonResponse({
      ok: true,
      ownerUser,
      items,
      total: items.length,
    });
  }

  if (url.pathname === '/api/mail/blocklist' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      username?: string;
      matchType?: string;
      pattern?: string;
      reason?: string;
      note?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const ownerUser = sanitizeHandle(
      String(parsed.data.username || verifiedAuth?.user?.canonicalUsername || '')
    );
    if (!ownerUser) {
      return jsonResponse({ ok: false, error: 'Username pemilik kotak masuk diperlukan.' }, 400);
    }
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;

    const requestedMatchType: BlockMatchType =
      parsed.data.matchType === 'domain' ? 'domain' : 'email';
    const normalizedPattern = normalizeBlockPattern(
      requestedMatchType,
      String(parsed.data.pattern || '')
    );
    if (!normalizedPattern) {
      return jsonResponse(
        {
          ok: false,
          error:
            requestedMatchType === 'domain'
              ? 'Format domain tidak valid (contoh: spammer.tld).'
              : 'Format alamat email pengirim tidak valid.',
        },
        400
      );
    }

    // Prevent user from accidentally locking out their own exact canonical mailbox address
    const ownExactAddress = `${ownerUser}@${primaryDomain}`.toLowerCase();
    if (requestedMatchType === 'email' && normalizedPattern === ownExactAddress) {
      return jsonResponse(
        { ok: false, error: 'Tidak dapat memblokir alamat email utama Anda sendiri.' },
        400
      );
    }

    const added = await addMailBlockRule(
      env,
      ownerUser,
      requestedMatchType,
      normalizedPattern,
      String(parsed.data.reason || parsed.data.note || '')
    );
    if (!added.ok) {
      return jsonResponse({ ok: false, error: added.error }, added.status);
    }
    if (env.LINKS_DB && verifiedAuth?.user && (await ensureLinksD1Schema(env))) {
      await env.LINKS_DB.prepare(
        'UPDATE mail_blocklist SET owner_sub = COALESCE(?, owner_sub), owner_email = COALESCE(?, owner_email) WHERE id = ?'
      )
        .bind(
          verifiedAuth.user.sub,
          verifiedAuth.user.email || verifiedAuth.user.vzMail || null,
          added.rule.id
        )
        .run()
        .catch(() => {});
    }

    logInfo('mail_block_rule_added', {
      ownerUser,
      matchType: added.rule.matchType,
      duplicate: added.duplicate,
    });

    return jsonResponse(
      {
        ok: true,
        rule: added.rule,
        duplicate: added.duplicate,
        total: added.total,
      },
      added.duplicate ? 200 : 201
    );
  }

  const blocklistDeleteMatch = url.pathname.match(/^\/api\/mail\/blocklist\/([a-zA-Z0-9_-]{4,64})$/);
  if (blocklistDeleteMatch && request.method === 'DELETE') {
    const ruleId = blocklistDeleteMatch[1];
    const ownerUser = sanitizeHandle(
      url.searchParams.get('username') || verifiedAuth?.user?.canonicalUsername || ''
    );
    if (!ownerUser) {
      return jsonResponse({ ok: false, error: 'Parameter username diperlukan.' }, 400);
    }
    const ownershipDenied = requireOwnership(ownerUser);
    if (ownershipDenied) return ownershipDenied;

    const removed = await removeMailBlockRule(env, ownerUser, ruleId);
    if (!removed.deleted) {
      return jsonResponse({ ok: false, error: 'Aturan blokir tidak ditemukan.' }, 404);
    }

    return jsonResponse({
      ok: true,
      deleted: true,
      id: ruleId,
      remaining: removed.remaining,
    });
  }

  // 12. Abuse & Spam Reporting (`POST /api/reports`) — VZ Mail + VZ Links (Shortlink & Bio)
  if (url.pathname === '/api/reports' && request.method === 'POST') {
    const parsed = await readBoundedJson<{
      service?: string;
      targetValue?: string;
      category?: string;
      details?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const rawService = String(parsed.data.service || '').trim();
    if (!isValidReportService(rawService)) {
      return jsonResponse(
        {
          ok: false,
          error: 'Layanan laporan tidak valid (gunakan vz_mail, vz_links_shortlink, atau vz_links_bio).',
        },
        400
      );
    }

    const rawCategory = String(parsed.data.category || '').trim();
    if (!isValidReportCategory(rawCategory)) {
      return jsonResponse(
        { ok: false, error: 'Kategori laporan tidak valid.' },
        400
      );
    }

    let reporterUser = 'anonymous';
    if (rawService === 'vz_mail') {
      const authCheck = await requireAuthenticatedUser();
      if (!authCheck.ok) return authCheck.response;
      reporterUser = authCheck.auth.user?.canonicalUsername || 'local-dev';
    } else if (request.headers.get('Authorization')?.trim()) {
      const optionalAuth = await requireAuthenticatedUser(undefined, {
        allowEcosystemClientIds: true,
        allowOpaqueUserinfoFallback: true,
      });
      if (optionalAuth.ok && optionalAuth.auth.user?.canonicalUsername) {
        reporterUser = optionalAuth.auth.user.canonicalUsername;
      }
    }

    const normalizedTarget = normalizeAbuseReportTarget(
      rawService,
      String(parsed.data.targetValue || '')
    );
    if (!normalizedTarget) {
      return jsonResponse(
        { ok: false, error: 'Target laporan tidak valid untuk layanan yang dipilih.' },
        400
      );
    }

    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      'unknown';
    const ipHash = await hashReporterIp(clientIp);
    const allowed = await checkAbuseReportRateLimit(env, ipHash);
    if (!allowed) {
      return jsonResponse(
        {
          ok: false,
          error: 'Terlalu banyak laporan dari koneksi Anda. Silakan coba lagi dalam 1 jam.',
        },
        429
      );
    }

    const nowIso = new Date().toISOString();
    const report: AbuseReportRecord = {
      id: generateSecureId('rep'),
      service: rawService,
      targetType: normalizedTarget.targetType,
      targetValue: normalizedTarget.targetValue,
      category: rawCategory,
      details: stripHeaderInjection(
        String(parsed.data.details || ''),
        MAX_REPORT_DETAILS_CHARS
      ),
      reporterUser,
      reporterIpHash: ipHash,
      status: 'open',
      adminNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await saveAbuseReport(env, report);
    logInfo('abuse_report_created', {
      reportId: report.id,
      service: report.service,
      category: report.category,
      authenticated: reporterUser !== 'anonymous',
    });

    return jsonResponse(
      {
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
      },
      201
    );
  }

  // 13. Admin Moderation Endpoints (`GET /api/admin/reports` & `PATCH /api/admin/reports/:id`)
  if (url.pathname === '/api/admin/reports' && request.method === 'GET') {
    if (!verifiedAuth || !isVerifiedAdminAuth(verifiedAuth, env.ADMIN_OWNER_EMAIL)) {
      return jsonResponse(
        { ok: false, error: 'Akses ditolak. Endpoint moderasi khusus akun Admin VZ.' },
        403
      );
    }

    const rawStatus = (url.searchParams.get('status') || 'all').trim();
    const rawService = (url.searchParams.get('service') || 'all').trim();
    const statusFilter: AbuseReportStatus | 'all' =
      rawStatus === 'all' ? 'all' : isValidReportStatus(rawStatus) ? rawStatus : 'all';
    const serviceFilter: AbuseReportService | 'all' =
      rawService === 'all' ? 'all' : isValidReportService(rawService) ? rawService : 'all';

    const { items, allItems } = await listAbuseReports(env, {
      status: statusFilter,
      service: serviceFilter,
    });

    return jsonResponse({
      ok: true,
      items,
      counts: computeAbuseReportCounts(allItems),
    });
  }

  const adminReportMatch = url.pathname.match(/^\/api\/admin\/reports\/([a-zA-Z0-9_-]{4,64})$/);
  if (adminReportMatch && request.method === 'PATCH') {
    if (!verifiedAuth || !isVerifiedAdminAuth(verifiedAuth, env.ADMIN_OWNER_EMAIL)) {
      return jsonResponse(
        { ok: false, error: 'Akses ditolak. Endpoint moderasi khusus akun Admin VZ.' },
        403
      );
    }

    const reportId = adminReportMatch[1];
    const parsed = await readBoundedJson<{
      status?: string;
      adminNote?: string;
      action?: string;
    }>(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
    }

    const existing = await getAbuseReportById(env, reportId);
    if (!existing) {
      return jsonResponse({ ok: false, error: 'Laporan tidak ditemukan.' }, 404);
    }

    let nextStatus: AbuseReportStatus | undefined;
    if (typeof parsed.data.status === 'string' && parsed.data.status.trim()) {
      const trimmedStatus = parsed.data.status.trim();
      if (!isValidReportStatus(trimmedStatus)) {
        return jsonResponse({ ok: false, error: 'Status moderasi tidak valid.' }, 400);
      }
      nextStatus = trimmedStatus;
    }

    let shortlinkDisabled = false;
    if (
      parsed.data.action === 'disable_shortlink' &&
      existing.service === 'vz_links_shortlink'
    ) {
      const removed = await forceDeleteShortlinkByAdmin(env, existing.targetValue);
      shortlinkDisabled = removed.deleted;
      if (!nextStatus) {
        nextStatus = 'resolved';
      }
    }

    const defaultNote =
      parsed.data.action === 'disable_shortlink' && !parsed.data.adminNote
        ? `Shortlink imy.li/${existing.targetValue} dinonaktifkan oleh Admin.`
        : parsed.data.adminNote;

    const updated = await updateAbuseReportRecord(env, reportId, {
      status: nextStatus,
      adminNote: typeof defaultNote === 'string' ? defaultNote : undefined,
    });

    logInfo('admin_report_moderated', {
      reportId,
      status: updated?.status,
      action: parsed.data.action || 'status_update',
      shortlinkDisabled,
    });

    return jsonResponse({
      ok: true,
      report: updated,
      shortlinkDisabled,
    });
  }

  return jsonResponse({ ok: false, error: 'Endpoint API tidak ditemukan.' }, 404);
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const isHttps = url.protocol === 'https:';

    try {
      // 0. Strictly read-only internal Service Binding RPC endpoints (`vzdashboard` -> `vzmail`)
      if (url.pathname.startsWith('/internal/')) {
        return await handleInternalRpcRequest(request, url, env);
      }

      // 0.5 Akun VZ OIDC Authorization Code + PKCE callback
      if (url.pathname === '/auth/callback' && request.method === 'GET') {
        return await handleOidcCallbackRequest(request, url, env);
      }

      // 1. API endpoints (always JSON, never fall back to SPA index.html)
      if (url.pathname.startsWith('/api/')) {
        return await handleApiRequest(request, url, env, ctx);
      }

      // 2. Dynamic PWA Web App Manifests & Service Worker (Multi-OS PWA for mail.vz.gay & links.vz.gay)
      if (url.pathname === '/manifest.webmanifest' || url.pathname === '/manifest.json') {
        const isLinks =
          host === 'links.vz.gay' ||
          host.startsWith('links.') ||
          url.searchParams.get('host_mode') === 'links' ||
          url.searchParams.get('pwa') === 'links';
        const targetPath = isLinks
          ? '/manifest-links.webmanifest'
          : '/manifest-mail.webmanifest';
        if (env.ASSETS) {
          const manifestReq = new Request(new URL(targetPath, request.url), request);
          const manifestRes = await env.ASSETS.fetch(manifestReq);
          const headers = new Headers(manifestRes.headers);
          headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
          headers.set('Cache-Control', 'public, max-age=3600');
          return new Response(manifestRes.body, { status: manifestRes.status, headers });
        }
      }

      if (url.pathname === '/sw.js') {
        if (env.ASSETS) {
          const swRes = await env.ASSETS.fetch(request);
          const headers = new Headers(swRes.headers);
          headers.set('Content-Type', 'application/javascript; charset=utf-8');
          headers.set('Service-Worker-Allowed', '/');
          headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          return new Response(swRes.body, { status: swRes.status, headers });
        }
      }

      // 3. Dynamic Host-Aware SEO & AI Crawler Discovery Endpoints
      //    (/robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt)
      const isBioSubdomain =
        host.endsWith('.imy.li') && host !== 'www.imy.li' && host !== 'mail.imy.li';
      const bioSubdomainUser = isBioSubdomain
        ? sanitizeHandle(host.slice(0, -'.imy.li'.length))
        : null;

      if (url.pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
        let effectiveMode: BioIndexingMode | null = null;
        if (isBioSubdomain && bioSubdomainUser) {
          const ws = await getBioWorkspaceFromStorage(env, bioSubdomainUser, {
            useEdgeCache: true,
            ctx,
          });
          effectiveMode =
            ws && ws.configured && !ws.isDeactivated
              ? sanitizeBioIndexingMode(ws.indexingMode)
              : 'none';
        }
        return new Response(buildHostRobotsTxt(host, effectiveMode), {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': isBioSubdomain ? 'public, max-age=300' : 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      if (url.pathname === '/sitemap.xml' && (request.method === 'GET' || request.method === 'HEAD')) {
        if (isBioSubdomain) {
          return new Response('Not Found', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
          });
        }
        return new Response(buildHostSitemapXml(host), {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      if (url.pathname === '/llms.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
        return new Response(buildLlmsTxt(), {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      if (url.pathname === '/llms-full.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
        return new Response(buildLlmsFullTxt(), {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      // 4. Shortlink Redirector:
      //    - Primary root format on imy.li / www.imy.li: imy.li/$SLUG
      //    - Dual-alias legacy format: imy.li/s/$SLUG (and links.vz.gay/s/$SLUG)
      //    Uses direct HTTP 302 + no-store for real click counting, and returns a
      //    dedicated HTTP 404 page when a shortlink does not exist or was deleted.
      const isShortlinkApexHost = host === 'imy.li' || host === 'www.imy.li';
      const isGetOrHead = request.method === 'GET' || request.method === 'HEAD';

      const buildShortlinkRedirectOrNotFound = async (
        rawCandidate: string,
        displayPath: string,
        pathKind: 'root' | 'legacy_s'
      ): Promise<Response> => {
        // Pre-filter scanner paths & invalid lengths before touching D1 or KV (0 quota cost)
        const slug = validateRedirectShortlinkSlug(rawCandidate);
        if (slug) {
          const record = await getShortlinkRecord(env, slug, { useEdgeCache: true, ctx });
          if (record) {
            const safeTarget = sanitizeExternalUrl(record.targetUrl, {
              allowMailto: false,
              blockPrivateHosts: true,
            });
            if (safeTarget) {
              if (request.method === 'GET') {
                const visitor = classifyRedirectVisitor({
                  userAgent: request.headers.get('User-Agent'),
                  purpose: request.headers.get('Purpose'),
                  secPurpose: request.headers.get('Sec-Purpose'),
                  xPurpose: request.headers.get('X-Purpose'),
                  xMoz: request.headers.get('X-Moz'),
                });
                let targetHost = 'unknown';
                try {
                  targetHost = new URL(safeTarget).hostname.toLowerCase();
                } catch {
                  targetHost = 'unknown';
                }
                const cfMeta = (request as unknown as { cf?: { country?: string } }).cf;
                ctx.waitUntil(
                  incrementShortlinkClick(env, slug, {
                    isBot: visitor.isBot,
                    category: visitor.category,
                    country: typeof cfMeta?.country === 'string' ? cfMeta.country : null,
                    targetHost,
                    pathKind,
                  })
                );
              }
              return new Response(null, {
                status: 302,
                headers: {
                  Location: safeTarget,
                  'Cache-Control': 'no-store, max-age=0',
                  'X-Content-Type-Options': 'nosniff',
                  'Referrer-Policy': 'no-referrer',
                  'X-Robots-Tag': 'noindex, nofollow',
                },
              });
            }
          }
        }
        const notFoundDomain = (env.PRIMARY_MAIL_DOMAIN || 'imy.li').trim().toLowerCase() || 'imy.li';
        return new Response(buildShortlinkNotFoundHtml(displayPath, notFoundDomain), {
          status: 404,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, max-age=0',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'X-Robots-Tag': 'noindex, nofollow',
            'Content-Security-Policy':
              "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
          },
        });
      };

      if (isGetOrHead && url.pathname.startsWith('/s/')) {
        const rawSlug = url.pathname.replace(/^\/s\//, '').split('/')[0] || '';
        if (rawSlug) {
          return await buildShortlinkRedirectOrNotFound(rawSlug, `s/${rawSlug}`, 'legacy_s');
        }
      }

      if (isGetOrHead && isShortlinkApexHost) {
        const rootCandidate = extractRootShortlinkSlug(url.pathname);
        if (rootCandidate) {
          return await buildShortlinkRedirectOrNotFound(rootCandidate, rootCandidate, 'root');
        }
      }

      // 5. SPA Assets + Dynamic Edge SEO (HTMLRewriter) & PSL-Safe Bio Isolation
      if (env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        const secured = applyHtmlSecurityHeaders(assetResponse, {
          isBioSubdomain,
          isHttps,
          auth0Domain: getWorkerOidcDomain(env),
        });

        const contentType = secured.headers.get('Content-Type') || '';
        if (contentType.includes('text/html')) {
          const routeKind = resolveSeoRouteKind(host, url);
          let bioWorkspace: BioWorkspaceData | null = null;
          let bioPageSlug = '';
          const effectiveBioUser =
            bioSubdomainUser ||
            (url.searchParams.get('bio_user')
              ? sanitizeHandle(url.searchParams.get('bio_user') || '')
              : null);

          if (routeKind === 'bio_public' && effectiveBioUser) {
            bioWorkspace = await getBioWorkspaceFromStorage(env, effectiveBioUser, {
              useEdgeCache: true,
              ctx,
            });
            const rawSegment = isBioSubdomain
              ? url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || ''
              : url.searchParams.get('bio_page') || '';
            bioPageSlug = rawSegment ? sanitizePageSlug(rawSegment) || '' : '';
          }

          const seoMeta = buildServiceSeoMeta({
            routeKind,
            hostname: host,
            pathname: url.pathname,
            bioUsername: effectiveBioUser,
            bioPageSlug,
            bioWorkspace,
          });
          return rewriteHtmlSeo(secured, seoMeta);
        }

        return secured;
      }

      return jsonResponse({
        ok: true,
        service: 'vzmail',
        message: 'VZ Mail & VZ Links 2-in-1 Cloudflare Worker Ready',
      });
    } catch (error) {
      logError('worker_fetch_unhandled', error, {
        method: request.method,
        path: url.pathname,
        host,
      });
      return jsonResponse({ ok: false, error: 'Internal server error' }, 500);
    }
  },

  async email(
    message: ForwardableEmailMessage,
    env: WorkerEnv,
    _ctx: ExecutionContext
  ): Promise<void> {
    try {
      if (message.rawSize > MAX_INBOUND_REJECT_BYTES) {
        message.setReject('Message exceeds 10 MB ephemeral relay size limit.');
        logInfo('inbound_email_rejected_size', {
          rawSize: message.rawSize,
          to: message.to,
        });
        return;
      }

      const resolved = canonicalizeImyRecipient(message.to);
      const matchedBlockRule = await isSenderBlockedForUser(
        env,
        resolved.canonicalUser,
        message.from
      );
      if (matchedBlockRule) {
        message.setReject('550 5.7.1 Message rejected by recipient block policy.');
        logInfo('inbound_email_rejected_blocked', {
          canonicalUser: resolved.canonicalUser,
          matchType: matchedBlockRule.matchType,
          pattern: matchedBlockRule.pattern,
        });
        return;
      }
      const packetId = generateSecureId('cf-in');
      const subject =
        stripHeaderInjection(message.headers.get('subject') || '(No Subject)', 250) ||
        '(No Subject)';
      const fromHeader = message.headers.get('from') || message.from;
      const fromName = sanitizeDisplayName(
        fromHeader.replace(/<[^>]+>/g, ''),
        message.from.split('@')[0] || message.from
      );

      // Read full inbound MIME up to 10 MB so real attachments can be extracted to ephemeral R2
      const scanLimit = env.LINKS_MEDIA_R2
        ? Math.min(message.rawSize || MAX_RAW_EMAIL_SCAN_BYTES, MAIL_ATTACHMENT_MAX_TOTAL_BYTES)
        : MAX_RAW_EMAIL_SCAN_BYTES;
      const { text: rawPrefix, truncated } = await readBoundedStreamText(
        message.raw,
        Math.max(MAX_RAW_EMAIL_SCAN_BYTES, scanLimit)
      );
      const parsedMime = extractBodyAndAttachmentsFromRawMime(rawPrefix);
      let bodyText = parsedMime.bodyText;
      if (truncated) {
        bodyText +=
          '\n\n[VZ Mail Edge Note: Pesan melebihi batas baca edge, sebagian isi dipotong demi keamanan memori.]';
      }

      const now = new Date();
      const inboundAttachments: EphemeralPacketAttachment[] = [];
      if (parsedMime.attachments.length > 0 && env.LINKS_MEDIA_R2) {
        const attExpiresAt = new Date(now.getTime() + MAIL_ATTACHMENT_TTL_MS).toISOString();
        for (const att of parsedMime.attachments) {
          const attId = generateSecureId('att');
          const r2Key = buildEphemeralAttachmentKey(resolved.canonicalUser, attId);
          await env.LINKS_MEDIA_R2.put(r2Key, att.bytes, {
            httpMetadata: {
              contentType: att.mimeType,
              cacheControl: 'private, no-store',
            },
            customMetadata: {
              ownerUser: resolved.canonicalUser,
              filename: att.filename,
              mimeType: att.mimeType,
              sizeBytes: String(att.bytes.byteLength),
              uploadedAt: now.toISOString(),
              expiresAt: attExpiresAt,
            },
          });
          inboundAttachments.push({
            id: attId,
            filename: att.filename,
            mimeType: att.mimeType,
            sizeBytes: att.bytes.byteLength,
            ephemeralId: attId,
            ephemeralOwner: resolved.canonicalUser,
            expiresAt: attExpiresAt,
          });
        }
      }

      const packet: EphemeralMailPacket = {
        id: packetId,
        rfcMessageId: stripHeaderInjection(
          message.headers.get('message-id') || `<${packetId}@${resolved.domain}>`,
          256
        ),
        canonicalUser: resolved.canonicalUser,
        fromName,
        fromAddress: stripHeaderInjection(message.from, 254).toLowerCase(),
        toAddress: stripHeaderInjection(message.to, 254).toLowerCase(),
        plusTag: resolved.plusTag,
        dotNormalized: resolved.dotNormalized,
        subject,
        bodyText: bodyText.slice(0, MAX_EMAIL_BODY_CHARS),
        receivedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + TRANSIT_TTL_SECONDS * 1000).toISOString(),
        attachments: inboundAttachments,
      };

      if (!env.MAIL_TRANSIT_KV) {
        logError(
          'inbound_email_kv_unbound',
          new Error('MAIL_TRANSIT_KV binding is missing on Worker'),
          {
            to: message.to,
            from: message.from,
            canonicalUser: resolved.canonicalUser,
          }
        );
        // Fail-closed: reject with temporary SMTP 451 so Gmail/Yandex retries or sends a bounce instead of silent drop
        message.setReject(
          '451 4.3.0 Temporary mailbox transit storage unavailable. Please retry.'
        );
        return;
      }

      const fromDomain = (packet.fromAddress.split('@')[1] || '').slice(0, 120);
      await Promise.all([
        env.MAIL_TRANSIT_KV.put(
          `q:${resolved.canonicalUser}:${packetId}`,
          JSON.stringify(packet),
          { expirationTtl: TRANSIT_TTL_SECONDS }
        ),
        // Non-sensitive inbound telemetry so Diagnostics can verify Email Routing Worker is receiving mail
        env.MAIL_TRANSIT_KV.put(
          `meta:last_inbound:${resolved.canonicalUser}`,
          JSON.stringify({
            receivedAt: now.toISOString(),
            fromDomain,
            plusTag: resolved.plusTag,
          }),
          { expirationTtl: 30 * 24 * 3600 }
        ),
      ]);

      logInfo('inbound_email_queued', {
        canonicalUser: resolved.canonicalUser,
        plusTag: resolved.plusTag,
        dotNormalized: resolved.dotNormalized,
        rawSize: message.rawSize,
        attachmentCount: inboundAttachments.length,
        kvStored: true,
      });
    } catch (error) {
      logError('inbound_email_failed', error, {
        to: message.to,
        from: message.from,
      });
      message.setReject('Temporary error processing inbound message.');
    }
  },

  async scheduled(
    controller: ScheduledController,
    env: WorkerEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(runScheduledMaintenance(env, controller.cron));
  },
} satisfies ExportedHandler<WorkerEnv>;
