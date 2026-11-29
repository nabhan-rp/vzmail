/**
 * Shared Block & Report domain models, normalizers, validators, and privacy helpers.
 * Zero-dependency Web Standards module shared by Cloudflare Worker (`worker-mail-links.ts`),
 * Express dev server (`server.ts`), and React UI components.
 */

import { sanitizeHandle } from './mailIdentity.ts';
import { sanitizeShortlinkSlugInput } from './linksModel.ts';

export const MAX_BLOCKLIST_RULES_PER_USER = 200;
export const MAX_REPORT_DETAILS_CHARS = 500;

export type BlockMatchType = 'email' | 'domain';

export interface MailBlockRule {
  id: string;
  ownerUser: string;
  matchType: BlockMatchType;
  pattern: string;
  reason: string;
  createdAt: string;
}

export type AbuseReportService =
  | 'vz_mail'
  | 'vz_links_shortlink'
  | 'vz_links_bio';

export type AbuseReportTargetType =
  | 'sender_email'
  | 'sender_domain'
  | 'shortlink_slug'
  | 'bio_page';

export type AbuseReportCategory =
  | 'spam'
  | 'phishing'
  | 'malware'
  | 'scam'
  | 'harassment'
  | 'illegal_content'
  | 'other';

export type AbuseReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface AbuseReportRecord {
  id: string;
  service: AbuseReportService;
  targetType: AbuseReportTargetType;
  targetValue: string;
  category: AbuseReportCategory;
  details: string;
  reporterUser: string;
  reporterIpHash: string;
  status: AbuseReportStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface AbuseReportCounts {
  total: number;
  open: number;
  reviewing: number;
  resolved: number;
  dismissed: number;
}

export const VALID_REPORT_SERVICES: readonly AbuseReportService[] = [
  'vz_mail',
  'vz_links_shortlink',
  'vz_links_bio',
] as const;

export const VALID_REPORT_TARGET_TYPES: readonly AbuseReportTargetType[] = [
  'sender_email',
  'sender_domain',
  'shortlink_slug',
  'bio_page',
] as const;

export const VALID_REPORT_CATEGORIES: readonly AbuseReportCategory[] = [
  'spam',
  'phishing',
  'malware',
  'scam',
  'harassment',
  'illegal_content',
  'other',
] as const;

export const VALID_REPORT_STATUSES: readonly AbuseReportStatus[] = [
  'open',
  'reviewing',
  'resolved',
  'dismissed',
] as const;

export const REPORT_CATEGORY_LABELS: Record<
  AbuseReportCategory,
  { id: string; en: string; descId: string; descEn: string }
> = {
  spam: {
    id: 'Spam / Promosi Massal',
    en: 'Spam / Bulk Unsolicited',
    descId: 'Pesan berulang, iklan tidak diminta, atau tautan spam.',
    descEn: 'Repetitive messages, unsolicited ads, or spam links.',
  },
  phishing: {
    id: 'Phishing / Pencurian Akun',
    en: 'Phishing / Credential Theft',
    descId: 'Menyamar sebagai layanan resmi untuk mencuri kata sandi atau OTP.',
    descEn: 'Impersonating a trusted service to steal passwords or OTPs.',
  },
  malware: {
    id: 'Malware / Tautan Berbahaya',
    en: 'Malware / Dangerous Link',
    descId: 'Mengandung berkas berbahaya, virus, atau pengalihan situs jahat.',
    descEn: 'Contains malicious files, exploits, or harmful redirects.',
  },
  scam: {
    id: 'Penipuan / Finansial',
    en: 'Scam / Fraud',
    descId: 'Undian palsu, penipuan pembayaran, atau penyalahgunaan identitas.',
    descEn: 'Fake giveaways, payment fraud, or deceptive financial offers.',
  },
  harassment: {
    id: 'Pelecehan / Ancaman',
    en: 'Harassment / Threats',
    descId: 'Pesan intimidasi, ancaman, doxing, atau konten merendahkan.',
    descEn: 'Intimidation, threats, doxing, or abusive behavior.',
  },
  illegal_content: {
    id: 'Konten Melanggar Hukum',
    en: 'Illegal or Prohibited Content',
    descId: 'Konten berbahaya atau melanggar kebijakan layanan ekosistem VZ.',
    descEn: 'Content violating laws or VZ platform terms of service.',
  },
  other: {
    id: 'Pelanggaran Lainnya',
    en: 'Other Abuse',
    descId: 'Masalah keamanan atau penyalahgunaan lain yang perlu ditinjau.',
    descEn: 'Another safety or abuse issue needing moderator review.',
  },
};

export const REPORT_STATUS_LABELS: Record<
  AbuseReportStatus,
  { id: string; en: string }
> = {
  open: { id: 'Terbuka', en: 'Open' },
  reviewing: { id: 'Ditinjau', en: 'Reviewing' },
  resolved: { id: 'Selesai', en: 'Resolved' },
  dismissed: { id: 'Ditolak', en: 'Dismissed' },
};

export const REPORT_SERVICE_LABELS: Record<
  AbuseReportService,
  { id: string; en: string }
> = {
  vz_mail: { id: 'VZ Mail', en: 'VZ Mail' },
  vz_links_shortlink: { id: 'Shortlink imy.li', en: 'imy.li Shortlink' },
  vz_links_bio: { id: 'Halaman Bio', en: 'Bio Page' },
};

const STRICT_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const STRICT_DOMAIN_REGEX =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function extractEmailAddress(raw: string): string {
  const trimmed = (raw || '').trim();
  const angleMatch = trimmed.match(/<([^<>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : trimmed).trim().toLowerCase();
  return candidate;
}

export function extractDomainFromEmailOrHost(raw: string): string {
  let candidate = extractEmailAddress(raw);
  if (!candidate) return '';
  if (candidate.includes('@')) {
    candidate = candidate.split('@').pop() || '';
  }
  candidate = candidate.replace(/^https?:\/\//i, '');
  const slashIdx = candidate.indexOf('/');
  if (slashIdx !== -1) candidate = candidate.slice(0, slashIdx);
  const portIdx = candidate.indexOf(':');
  if (portIdx !== -1) candidate = candidate.slice(0, portIdx);
  return candidate.replace(/^\.+|\.+$/g, '').trim().toLowerCase();
}

export function normalizeBlockPattern(
  matchType: BlockMatchType,
  rawPattern: string
): string | null {
  if (matchType === 'email') {
    const email = extractEmailAddress(rawPattern);
    if (!email || email.length > 254 || !STRICT_EMAIL_REGEX.test(email)) {
      return null;
    }
    return email;
  }

  const domain = extractDomainFromEmailOrHost(rawPattern);
  if (!domain || domain.length > 190 || !STRICT_DOMAIN_REGEX.test(domain)) {
    return null;
  }
  return domain;
}

export function doesSenderMatchBlockRule(
  senderRaw: string,
  rule: Pick<MailBlockRule, 'matchType' | 'pattern'>
): boolean {
  const senderEmail = extractEmailAddress(senderRaw);
  if (!senderEmail) return false;

  const pattern = (rule.pattern || '').trim().toLowerCase();
  if (!pattern) return false;

  if (rule.matchType === 'email') {
    return senderEmail === pattern;
  }

  const senderDomain = senderEmail.includes('@')
    ? senderEmail.split('@').pop() || ''
    : senderEmail;
  if (!senderDomain) return false;
  return senderDomain === pattern || senderDomain.endsWith(`.${pattern}`);
}

export function doesSenderMatchAnyBlockRule(
  senderRaw: string,
  rules: readonly Pick<MailBlockRule, 'matchType' | 'pattern'>[]
): Pick<MailBlockRule, 'matchType' | 'pattern'> | null {
  for (const rule of rules) {
    if (doesSenderMatchBlockRule(senderRaw, rule)) {
      return rule;
    }
  }
  return null;
}

export function isValidReportService(value: unknown): value is AbuseReportService {
  return (
    typeof value === 'string' &&
    (VALID_REPORT_SERVICES as readonly string[]).includes(value)
  );
}

export function isValidReportCategory(value: unknown): value is AbuseReportCategory {
  return (
    typeof value === 'string' &&
    (VALID_REPORT_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isValidReportStatus(value: unknown): value is AbuseReportStatus {
  return (
    typeof value === 'string' &&
    (VALID_REPORT_STATUSES as readonly string[]).includes(value)
  );
}

export function normalizeAbuseReportTarget(
  service: AbuseReportService,
  rawTarget: string,
  preferredTargetType?: AbuseReportTargetType
): { targetType: AbuseReportTargetType; targetValue: string } | null {
  const trimmed = (rawTarget || '').trim();
  if (!trimmed || trimmed.length > 320) return null;

  if (service === 'vz_mail') {
    if (preferredTargetType === 'sender_domain' || (!trimmed.includes('@') && trimmed.includes('.'))) {
      const domain = normalizeBlockPattern('domain', trimmed);
      if (domain) {
        return { targetType: 'sender_domain', targetValue: domain };
      }
    }
    const email = normalizeBlockPattern('email', trimmed);
    if (email) {
      return { targetType: 'sender_email', targetValue: email };
    }
    const fallbackDomain = normalizeBlockPattern('domain', trimmed);
    if (fallbackDomain) {
      return { targetType: 'sender_domain', targetValue: fallbackDomain };
    }
    return null;
  }

  if (service === 'vz_links_shortlink') {
    let candidate = trimmed;
    try {
      const withProto = /^https?:\/\//i.test(candidate)
        ? candidate
        : candidate.includes('/')
          ? `https://${candidate}`
          : '';
      if (withProto) {
        const parsed = new URL(withProto);
        const pathParts = parsed.pathname.split('/').filter(Boolean);
        if (pathParts[0] === 's' && pathParts[1]) {
          candidate = pathParts[1];
        } else if (pathParts[0]) {
          candidate = pathParts[pathParts.length - 1];
        }
      }
    } catch {
      // Fall through to raw slug parsing
    }
    const cleanSlug = sanitizeShortlinkSlugInput(candidate);
    if (!cleanSlug) return null;
    return { targetType: 'shortlink_slug', targetValue: cleanSlug };
  }

  // vz_links_bio
  let bioHandle = trimmed.toLowerCase();
  let subpageSlug = '';
  try {
    if (bioHandle.startsWith('http://') || bioHandle.startsWith('https://')) {
      const parsed = new URL(bioHandle);
      const hostParts = parsed.hostname.toLowerCase().split('.');
      if (hostParts.length >= 3) {
        bioHandle = hostParts[0];
      }
      const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '');
      if (pathPart) {
        subpageSlug = pathPart.split('/')[0];
      }
    } else if (bioHandle.includes('.imy.li')) {
      const [hostPart, ...rest] = bioHandle.split('/');
      bioHandle = hostPart.replace(/\.imy\.li$/i, '');
      if (rest[0]) subpageSlug = rest[0];
    }
  } catch {
    // Keep simple string parsing
  }

  bioHandle = bioHandle.replace(/^@+/, '');
  const cleanHandle = sanitizeHandle(bioHandle);
  if (!cleanHandle || cleanHandle === 'user') return null;

  const cleanSub = subpageSlug
    ? subpageSlug.replace(/[^a-z0-9-]/g, '').slice(0, 40)
    : '';
  return {
    targetType: 'bio_page',
    targetValue: cleanSub ? `${cleanHandle}.imy.li/${cleanSub}` : `${cleanHandle}.imy.li`,
  };
}

export async function hashReporterIp(ip?: string | null): Promise<string> {
  const clean = (ip || '').trim();
  if (!clean) return 'unknown';
  try {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`vz-abuse-ip:${clean}`)
    );
    return Array.from(new Uint8Array(digest))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return 'unknown';
  }
}

export function computeAbuseReportCounts(
  items: readonly Pick<AbuseReportRecord, 'status'>[]
): AbuseReportCounts {
  const counts: AbuseReportCounts = {
    total: items.length,
    open: 0,
    reviewing: 0,
    resolved: 0,
    dismissed: 0,
  };
  for (const item of items) {
    if (item.status === 'open') counts.open += 1;
    else if (item.status === 'reviewing') counts.reviewing += 1;
    else if (item.status === 'resolved') counts.resolved += 1;
    else if (item.status === 'dismissed') counts.dismissed += 1;
  }
  return counts;
}
