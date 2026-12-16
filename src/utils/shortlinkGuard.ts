/**
 * Shared Edge URL Safety, Anti-Loop, Bot-Scanner Pre-Filter, and Click Classifier
 * for VZ Links (`imy.li` / `links.vz.gay`).
 *
 * Runs identically in Cloudflare Workers (`cloudflare/worker-mail-links.ts`)
 * and local Node/Express (`server.ts`) with zero Node-only dependencies.
 */

import { RESERVED_PAGE_SLUGS, sanitizeShortlinkSlugInput } from './linksModel.ts';
import { sanitizeExternalUrl } from './mailSecurity.ts';
import {
  checkIdentifierAntiPhishingGuard,
  checkTargetUrlAntiPhishing,
} from './antiPhishingRules.ts';

export const SAFE_BROWSING_CACHE_TTL_SECONDS = 600;
const SAFE_BROWSING_TIMEOUT_MS = 2500;
const SHORTLINK_SLUG_STRICT_RE = /^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$/;
const IPV4_HOST_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Common automated vulnerability/CMS scanner single-segment paths that should be
 * rejected with HTTP 404 immediately in Worker memory before touching D1 or KV.
 */
const BOT_SCANNER_EXACT_PATHS = new Set([
  'wp-admin',
  'wp-login',
  'wp-content',
  'wp-includes',
  'wp-json',
  'wp-cron',
  'wp-config',
  'wordpress',
  'xmlrpc',
  'phpmyadmin',
  'pma',
  'myadmin',
  'mysql',
  'adminer',
  'cgi-bin',
  'administrator',
  'actuator',
  'server-status',
  'server-info',
  'vendor',
  'node_modules',
  'telescope',
  'horizon',
  'phpinfo',
  'webshell',
  'shell',
  'cpanel',
  'whm',
  'webmail',
  'roundcube',
  'autodiscover',
  'owa',
  'ecp',
  'solr',
  'jenkins',
  'swagger',
  'api-docs',
  'graphql',
  'graphiql',
  'metrics',
  'prometheus',
  'env',
  'dotenv',
  'git',
  'svn',
  'hg',
  'passwd',
  'shadow',
  'backup',
  'backups',
  'db-backup',
  'sql-dump',
  'dump',
  'config',
  'configuration',
  'credentials',
  'secrets',
  'secret',
  'installer',
  'install',
  'setup',
  'console',
  'debug',
  'trace',
  'eval',
  'phpunit',
  'laravel',
  'symfony',
  'drupal',
  'joomla',
  'magento',
  'bitrix',
  'typo3',
  'coldfusion',
  'struts',
  'jboss',
  'tomcat',
  'manager',
  'host-manager',
  'invoker',
  'web-console',
  'jmx-console',
  'geoserver',
  'kibana',
  'grafana',
  'elastic',
  'elasticsearch',
  'redis',
  'memcached',
  'docker',
  'kubernetes',
  'k8s',
  'aws',
  'metadata',
  'latest',
]);

const BOT_SCANNER_PREFIXES = [
  'wp-',
  'phpmyadmin',
  'adminer',
  'cgi-bin',
  'xmlrpc',
  'phpinfo',
  'webshell',
  'sql-dump',
  'db-backup',
];

/**
 * Validates an incoming redirect path candidate BEFORE querying D1 or KV.
 * Returns normalized lowercase slug if eligible for lookup, or `null` to short-circuit 404.
 */
export function validateRedirectShortlinkSlug(rawCandidate: string): string | null {
  const trimmed = rawCandidate.trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 48) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (!SHORTLINK_SLUG_STRICT_RE.test(lower)) {
    return null;
  }
  if (RESERVED_PAGE_SLUGS.has(lower)) {
    return null;
  }
  if (BOT_SCANNER_EXACT_PATHS.has(lower)) {
    return null;
  }
  for (const prefix of BOT_SCANNER_PREFIXES) {
    if (lower.startsWith(prefix)) {
      return null;
    }
  }
  return lower;
}

export type CustomShortlinkSlugValidation =
  | { ok: true; slug: string }
  | { ok: false; error: string; ruleId?: string };

/**
 * Validates a user-chosen custom shortlink slug (`imy.li/<slug>`) against format rules,
 * system routes, bot scanner paths, and the unified VZ Builder anti-phishing / anti-impersonation catalog.
 */
export function validateCustomShortlinkSlug(rawSlug: string): CustomShortlinkSlugValidation {
  const clean = sanitizeShortlinkSlugInput(rawSlug);
  if (!clean) {
    return {
      ok: false,
      ruleId: 'invalid_format',
      error:
        'Custom slug harus 2–48 karakter (huruf kecil, angka, tanda hubung) dan bukan kata sistem.',
    };
  }
  if (!validateRedirectShortlinkSlug(clean)) {
    return {
      ok: false,
      ruleId: 'scanner_path_reserved',
      error: `Slug "${clean}" dicadangkan oleh sistem. Pilih slug lain atau kosongkan untuk kode acak.`,
    };
  }
  const guard = checkIdentifierAntiPhishingGuard(clean, 'shortlink_slug');
  if (guard.blocked) {
    return {
      ok: false,
      ruleId: guard.ruleId,
      error: `Slug "${clean}" ditolak: ${guard.reason || 'Nama ini dicadangkan untuk mencegah phishing atau peniruan.'}`,
    };
  }
  return { ok: true, slug: clean };
}

const DANGEROUS_EXECUTABLE_EXT_RE = /\.(?:scr|hta|vbs|bat|cmd|ps1|pif|cpl|jar)(?:$|[?#])/i;
const RAW_IP_INSTALLER_EXT_RE = /\.(?:apk|exe|msi|dmg|sh|bin|elf|scr|hta|vbs|bat|cmd|ps1)(?:$|[?#])/i;

export interface SafeBrowsingCacheEntry {
  safe: boolean;
  threatType?: string | null;
}

export interface ShortlinkTargetSafetyOptions {
  primaryDomain?: string;
  linksDomain?: string;
  safeBrowsingApiKey?: string;
  readSafeBrowsingCache?: (cacheKey: string) => Promise<SafeBrowsingCacheEntry | null>;
  writeSafeBrowsingCache?: (cacheKey: string, value: SafeBrowsingCacheEntry) => Promise<void> | void;
  onSafeBrowsingError?: (reason: string) => void;
}

export interface ShortlinkTargetSafetyResult {
  ok: boolean;
  safeTarget?: string;
  error?: string;
  blockReason?:
    | 'invalid_url'
    | 'self_loop'
    | 'gambling_pattern'
    | 'phishing_pattern'
    | 'brand_impersonation'
    | 'government_impersonation'
    | 'public_figure_impersonation'
    | 'ecosystem_impersonation'
    | 'dangerous_payload'
    | 'punycode_spoof'
    | 'safe_browsing';
  safeBrowsingChecked?: boolean;
  safeBrowsingThreatType?: string | null;
}

async function sha256HexUrl(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function checkLocalUrlSafety(
  parsed: URL,
  primaryDomain: string,
  linksDomain: string
): Omit<ShortlinkTargetSafetyResult, 'safeTarget'> {
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  const fullNormalized = `${host}${pathname}${parsed.search.toLowerCase()}`;

  // 1. Prevent infinite redirect loops back to imy.li apex or legacy /s/* shortlinks
  const cleanPrimary = primaryDomain.trim().toLowerCase() || 'imy.li';
  const cleanLinks = linksDomain.trim().toLowerCase() || 'links.vz.gay';
  if (
    host === cleanPrimary ||
    host === `www.${cleanPrimary}` ||
    (host === cleanLinks && pathname.startsWith('/s/'))
  ) {
    return {
      ok: false,
      blockReason: 'self_loop',
      error: `URL tujuan tidak boleh mengarah kembali ke shortlink ${cleanPrimary} sendiri untuk mencegah pengalihan melingkar.`,
    };
  }

  // 2. Block dangerous script/executable payload links & raw-IP installer droppers
  if (
    DANGEROUS_EXECUTABLE_EXT_RE.test(fullNormalized) ||
    (IPV4_HOST_RE.test(host) && RAW_IP_INSTALLER_EXT_RE.test(fullNormalized))
  ) {
    return {
      ok: false,
      blockReason: 'dangerous_payload',
      error: 'URL tujuan diblokir karena mengarah langsung ke berkas eksekusi berisiko tinggi.',
    };
  }

  // 3. Zero-false-positive anti-phishing & impersonation screening (synced with VZ Builder + PANDI official .id allowlist)
  const antiPhish = checkTargetUrlAntiPhishing(parsed);
  if (antiPhish.blocked) {
    const mappedReason: ShortlinkTargetSafetyResult['blockReason'] =
      antiPhish.ruleId === 'punycode_spoof'
        ? 'punycode_spoof'
        : antiPhish.ruleId === 'judol_illegal'
          ? 'gambling_pattern'
          : antiPhish.ruleId === 'government_institution'
            ? 'government_impersonation'
            : antiPhish.ruleId === 'public_figure'
              ? 'public_figure_impersonation'
              : antiPhish.ruleId === 'ecosystem_brand'
                ? 'ecosystem_impersonation'
                : antiPhish.ruleId === 'financial_fintech' || antiPhish.ruleId === 'tech_ecommerce'
                  ? 'brand_impersonation'
                  : 'phishing_pattern';
    return {
      ok: false,
      blockReason: mappedReason,
      error:
        antiPhish.error ||
        'URL tujuan diblokir oleh filter keamanan otomatis untuk mencegah phishing atau penipuan.',
    };
  }

  return { ok: true };
}

async function checkGoogleSafeBrowsing(
  normalizedUrl: string,
  apiKey: string,
  options: Pick<
    ShortlinkTargetSafetyOptions,
    'readSafeBrowsingCache' | 'writeSafeBrowsingCache' | 'onSafeBrowsingError'
  >
): Promise<{ checked: boolean; safe: boolean; threatType: string | null }> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return { checked: false, safe: true, threatType: null };
  }

  let cacheKey = '';
  try {
    cacheKey = await sha256HexUrl(normalizedUrl);
    if (options.readSafeBrowsingCache) {
      const cached = await options.readSafeBrowsingCache(cacheKey);
      if (cached && typeof cached.safe === 'boolean') {
        return {
          checked: true,
          safe: cached.safe,
          threatType: cached.threatType ?? null,
        };
      }
    }
  } catch {
    // Continue directly to API check if cache lookup fails
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SAFE_BROWSING_TIMEOUT_MS);

  try {
    const endpoint = `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(trimmedKey)}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client: {
          clientId: 'vzlinks-imyli',
          clientVersion: '1.0.0',
        },
        threatInfo: {
          threatTypes: [
            'MALWARE',
            'SOCIAL_ENGINEERING',
            'UNWANTED_SOFTWARE',
            'POTENTIALLY_HARMFUL_APPLICATION',
          ],
          platformTypes: ['ANY_PLATFORM'],
          threatEntryTypes: ['URL'],
          threatEntries: [{ url: normalizedUrl }],
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      options.onSafeBrowsingError?.(`http_${response.status}`);
      // Fail-open on external API quota/service error so legitimate users are not locked out
      return { checked: false, safe: true, threatType: null };
    }

    const payload = (await response.json()) as {
      matches?: Array<{ threatType?: string }>;
    };
    const firstMatch = Array.isArray(payload?.matches) ? payload.matches[0] : undefined;
    const verdict: SafeBrowsingCacheEntry = firstMatch
      ? { safe: false, threatType: String(firstMatch.threatType || 'THREAT') }
      : { safe: true, threatType: null };

    if (cacheKey && options.writeSafeBrowsingCache) {
      try {
        await options.writeSafeBrowsingCache(cacheKey, verdict);
      } catch {
        // Non-fatal cache write failure
      }
    }

    return {
      checked: true,
      safe: verdict.safe,
      threatType: verdict.threatType ?? null,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    options.onSafeBrowsingError?.(isAbort ? 'timeout' : 'network_error');
    // Fail-open on network timeout
    return { checked: false, safe: true, threatType: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Full target URL validation pipeline for shortlink creation, editing, and Recycle Bin restoration.
 */
export async function evaluateShortlinkTargetSafety(
  rawTargetInput: string,
  options: ShortlinkTargetSafetyOptions = {}
): Promise<ShortlinkTargetSafetyResult> {
  const rawTarget = String(rawTargetInput || '').trim();
  if (!rawTarget) {
    return {
      ok: false,
      blockReason: 'invalid_url',
      error: 'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
    };
  }

  const withProtocol = /^https?:\/\//i.test(rawTarget) ? rawTarget : `https://${rawTarget}`;
  const safeTarget = sanitizeExternalUrl(withProtocol, {
    allowMailto: false,
    blockPrivateHosts: true,
  });
  if (!safeTarget) {
    return {
      ok: false,
      blockReason: 'invalid_url',
      error: 'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(safeTarget);
  } catch {
    return {
      ok: false,
      blockReason: 'invalid_url',
      error: 'URL tujuan tidak valid atau diblokir. Gunakan alamat https:// publik yang sah.',
    };
  }

  const localVerdict = checkLocalUrlSafety(
    parsed,
    options.primaryDomain || 'imy.li',
    options.linksDomain || 'links.vz.gay'
  );
  if (!localVerdict.ok) {
    return localVerdict;
  }

  if (options.safeBrowsingApiKey && options.safeBrowsingApiKey.trim()) {
    const sb = await checkGoogleSafeBrowsing(safeTarget, options.safeBrowsingApiKey, options);
    if (!sb.safe) {
      return {
        ok: false,
        blockReason: 'safe_browsing',
        safeBrowsingChecked: true,
        safeBrowsingThreatType: sb.threatType,
        error:
          'URL tujuan terdeteksi berbahaya (phishing/malware) dan diblokir untuk menjaga keamanan pengguna imy.li.',
      };
    }
    return {
      ok: true,
      safeTarget,
      safeBrowsingChecked: sb.checked,
      safeBrowsingThreatType: null,
    };
  }

  return {
    ok: true,
    safeTarget,
    safeBrowsingChecked: false,
    safeBrowsingThreatType: null,
  };
}

export type VisitorClickCategory = 'human' | 'preview' | 'crawler' | 'prefetch';

export interface RedirectVisitorClassification {
  isBot: boolean;
  category: VisitorClickCategory;
}

const PREVIEW_BOT_UA_RE =
  /(whatsapp|telegrambot|discordbot|slackbot|slack-imgproxy|facebookexternalhit|facebot|twitterbot|linkedinbot|pinterest|line\/|skypeuripreview|viber|snapchat|embedly|vkshare|bitlybot|outbrain|quora link preview|redditbot|applebot|duckduckbot)/i;

const CRAWLER_OR_CLIENT_UA_RE =
  /(googlebot|bingbot|baiduspider|yandexbot|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|oai-searchbot|perplexitybot|meta-externalagent|amazonbot|headlesschrome|phantomjs|playwright|puppeteer|curl\/|wget\/|python-requests|python-urllib|httpx\/|aiohttp|go-http-client|java\/|okhttp|axios\/|node-fetch|undici|uptimerobot|pingdom|statuscake|checkly|better\s*stack|datadog|site24x7|newrelicpinger|cloudflare-healthchecks|lighthouse|pagespeed|gtmetrix|\b(?:bot|crawler|spider|scraper|slurp|fetcher)\b)/i;

/**
 * Classifies whether a shortlink redirect request comes from a real human click
 * versus a messaging link-previewer, prefetch hint, or automated crawler/monitor.
 */
export function classifyRedirectVisitor(headers: {
  userAgent?: string | null;
  purpose?: string | null;
  secPurpose?: string | null;
  xPurpose?: string | null;
  xMoz?: string | null;
}): RedirectVisitorClassification {
  const purposeSignals = [
    headers.purpose,
    headers.secPurpose,
    headers.xPurpose,
    headers.xMoz,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toLowerCase();

  if (purposeSignals.includes('prefetch') || purposeSignals.includes('preview') || purposeSignals.includes('prerender')) {
    return { isBot: true, category: 'prefetch' };
  }

  const ua = (headers.userAgent || '').trim();
  if (!ua || ua.length < 8) {
    return { isBot: true, category: 'crawler' };
  }

  if (PREVIEW_BOT_UA_RE.test(ua)) {
    return { isBot: true, category: 'preview' };
  }

  if (CRAWLER_OR_CLIENT_UA_RE.test(ua)) {
    return { isBot: true, category: 'crawler' };
  }

  return { isBot: false, category: 'human' };
}
