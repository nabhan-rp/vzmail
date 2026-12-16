/**
 * Unified Anti-Phishing, Anti-Impersonation & PANDI Official Domain Catalog
 * synced from VZ Builder (`lib/domainRules.ts`) for VZ Links (`imy.li` / `links.vz.gay`)
 * and VZ Mail (`@imy.li` / `*.imy.li`).
 *
 * Enforces three precision layers:
 * 1. Custom shortlink slugs (`imy.li/<custom-slug>`)
 * 2. Bio subdomains & usernames (`*.imy.li` / `@imy.li`)
 * 3. Zero-false-positive target URL screening (official allowlist + PANDI institutional zones
 *    + strict clone detection + contextual brand/public-figure phishing detection)
 */

export type AntiPhishingRuleCategory =
  | 'judol_illegal'
  | 'financial_fintech'
  | 'tech_ecommerce'
  | 'government_institution'
  | 'public_figure'
  | 'ecosystem_brand'
  | 'phishing_lure'
  | 'dns_infrastructure';

export interface IdentifierGuardVerdict {
  blocked: boolean;
  ruleId?: AntiPhishingRuleCategory;
  matchedTerm?: string;
  reason?: string;
}

export interface TargetUrlImpersonationVerdict {
  blocked: boolean;
  ruleId?: AntiPhishingRuleCategory | 'punycode_spoof';
  matchedTerm?: string;
  error?: string;
}

/**
 * 1. Judol, adult, malware, and explicit illegal content terms (synced from VZ Builder)
 */
export const JUDOL_ILLEGAL_TERMS: readonly string[] = [
  'slot',
  'gacor',
  'maxwin',
  'togel',
  'judol',
  'judi',
  'judionline',
  'casino',
  'kasino',
  'livecasino',
  'sbobet',
  'pokeronline',
  'pkvgames',
  'sabungayam',
  'bokep',
  'porn',
  'porns',
  'hentai',
  'xxx',
  'openbo',
  'phishing',
  'phising',
  'carding',
  'ransomware',
  'crime',
  'crimes',
  'drug',
  'drugs',
];

/**
 * 2. Indonesian & global banks, fintech, e-wallets, BNPL/pinjol, payment gateways & crypto
 */
export const FINANCIAL_BRAND_TERMS: readonly string[] = [
  'bri',
  'brimo',
  'bni',
  'bjb',
  'bca',
  'mybca',
  'klikbca',
  'mybank',
  'bankjateng',
  'mandiri',
  'livin',
  'bsi',
  'bsimobile',
  'btn',
  'cimb',
  'cimbniaga',
  'danamon',
  'permata',
  'permatabank',
  'ocbc',
  'maybank',
  'panin',
  'seabank',
  'bankjago',
  'jago',
  'neobank',
  'jenius',
  'allobank',
  'bankindonesia',
  'ojk',
  'lps',
  'pegadaian',
  'dana',
  'danakaget',
  'ovo',
  'gopay',
  'linkaja',
  'shopeepay',
  'qris',
  'bifast',
  'midtrans',
  'tripay',
  'duitku',
  'xendit',
  'doku',
  'flip',
  'pinjamduit',
  'adakami',
  'kredivo',
  'akulaku',
  'indodana',
  'kreditpintar',
  'easycash',
  'paylater',
  'spaylater',
  'indodax',
  'tokocrypto',
  'pintu',
  'ajaib',
  'bibit',
  'stockbit',
  'paypal',
  'stripe',
  'wise',
  'binance',
  'metamask',
  'trustwallet',
];

/**
 * 3. Major e-commerce, tech, cloud, telco, logistics, and social brands
 */
export const TECH_ECOMMERCE_BRAND_TERMS: readonly string[] = [
  'gojek',
  'grab',
  'shopee',
  'tokopedia',
  'blibli',
  'lazada',
  'bukalapak',
  'traveloka',
  'tiket',
  'amazon',
  'shopify',
  'google',
  'googles',
  'gmail',
  'youtube',
  'firebase',
  'gemini',
  'meta',
  'facebook',
  'instagram',
  'threads',
  'whatsapp',
  'whatsapps',
  'microsoft',
  'azure',
  'office365',
  'outlook',
  'github',
  'linkedin',
  'apple',
  'iphone',
  'ios',
  'mac',
  'ipod',
  'itunes',
  'icloud',
  'twitter',
  'tiktok',
  'telegram',
  'discord',
  'reddit',
  'line',
  'dubsmash',
  'dubmash',
  'openai',
  'chatgpt',
  'claude',
  'cloudflare',
  'vercel',
  'netlify',
  'aws',
  'gitlab',
  'netflix',
  'spotify',
  'twitch',
  'steam',
  'roblox',
  'garena',
  'yahoo',
  'zoom',
  'slack',
  'notion',
  'canva',
  'adobe',
  'dropbox',
  'wordpress',
  'samsung',
  'nokia',
  'blackberry',
  'lenovo',
  'asus',
  'acer',
  'toshiba',
  'polytron',
  'sharp',
  'telkom',
  'telkomsel',
  'indihome',
  'indosat',
  'smartfren',
  'kai',
  'posindonesia',
  'jne',
  'jnt',
  'sicepat',
  'anteraja',
  'aqua',
  'leminerale',
  'kfc',
  'mcd',
  'mcdonalds',
  'mcdonals',
  'adidas',
];

/**
 * 4. Government institutions, RI ministries, military/police, and official public services
 */
export const GOVERNMENT_INSTITUTION_TERMS: readonly string[] = [
  'gov',
  'govt',
  'govs',
  'police',
  'polices',
  'polisi',
  'polri',
  'militer',
  'military',
  'militaries',
  'tni',
  'tniad',
  'tnial',
  'tniau',
  'presiden',
  'wapres',
  'istana',
  'istananegara',
  'setneg',
  'setkab',
  'kabinet',
  'ri1',
  'dpr',
  'dprri',
  'mpr',
  'mprri',
  'dpd',
  'dpdri',
  'bpk',
  'bpkp',
  'mahkamahagung',
  'mahkamahkonstitusi',
  'kejaksaan',
  'kejagung',
  'kpu',
  'bawaslu',
  'dkpp',
  'kpk',
  'ombudsman',
  'komnasham',
  'kominfo',
  'komdigi',
  'kemkominfo',
  'kemenkomdigi',
  'kemnaker',
  'kemkes',
  'kemenkes',
  'kemenkeu',
  'kemendikbud',
  'kemendikbudristek',
  'kemdikbud',
  'kemendagri',
  'kemlu',
  'kemenlu',
  'kemhan',
  'kemenhan',
  'kemenag',
  'kemenhub',
  'kemensos',
  'kemenkop',
  'kemenkopukm',
  'kemenpora',
  'kemenparekraf',
  'kemenperin',
  'kemendag',
  'kementan',
  'kemenlhk',
  'kemenkumham',
  'kemenkum',
  'kemenpan',
  'kemenpanrb',
  'kemendesa',
  'kemenbumn',
  'kemenpppa',
  'kemenesdm',
  'kemenpupr',
  'kemenatr',
  'kemenko',
  'bappenas',
  'bkpm',
  'bnn',
  'bnpt',
  'bnpb',
  'basarnas',
  'bmkg',
  'bpom',
  'bps',
  'brin',
  'bulog',
  'bssn',
  'bin',
  'bpjs',
  'bpjskesehatan',
  'bpjsketenagakerjaan',
  'pajak',
  'djp',
  'coretax',
  'efaktur',
  'emeterai',
  'prakerja',
  'bansos',
  'cekbansos',
  'sscasn',
  'cpns',
  'bkn',
  'dukcapil',
  'imigrasi',
  'satusehat',
  'pertamina',
  'mypertamina',
  'pln',
  'pdam',
  'pandi',
];

/**
 * 5. National public figures & leadership names (anti-impersonation & giveaway-scam protection)
 */
export const PUBLIC_FIGURE_TERMS: readonly string[] = [
  'soekarno',
  'sukarno',
  'soeharto',
  'suharto',
  'habibie',
  'bjhabibie',
  'gusdur',
  'abdurrahmanwahid',
  'megawati',
  'megawatisoekarnoputri',
  'sby',
  'susilobambangyudhoyono',
  'jokowi',
  'jokowidodo',
  'prabowo',
  'prabowosubianto',
  'gibran',
  'gibranrakabuming',
  'anies',
  'aniesbaswedan',
  'ganjar',
  'ganjarpranowo',
  'mahfud',
  'mahfudmd',
  'kaesang',
  'puan',
  'puanmaharani',
  'airlangga',
  'srimulyani',
  'erickthohir',
  'luhut',
  'bahlil',
  'ahok',
  'ridwankamil',
  'khofifah',
];

/**
 * 6. Official VZ ecosystem projects & brands (excludes personal admin handles so account owners are never locked out)
 */
export const ECOSYSTEM_PROJECT_TERMS: readonly string[] = [
  'vzbuilder',
  'vzgay',
  'vzmail',
  'vzlinks',
  'vzchat',
  'vzfiles',
  'vzdesk',
  'vzroom',
  'vzcast',
  'vztalk',
  'vzaccounts',
  'vzdashboard',
  'vzprofile',
  'imyli',
  'jajanserver',
  'jajanservers',
  'skripx',
  'qiospay',
  'qioslink',
  'omnipostai',
  'omnipost',
  'lovelogicai',
  'lovelogicalai',
  'wiyataxlms',
  'lensastudio',
  'marimenulis',
  'republikjomokerto',
  'jomokerto',
  'myvault',
  'ciphervaultpro',
  'pdftoblade',
  'directqr',
  'inkframeflipbook',
  'inkframe',
  'reaksicepat',
  'semangatliterasi',
  'wisatamasalalu',
  'narprastore',
  'narpra',
  'narpradigital',
  'visionzinc',
  'unulai',
  'galbay',
  'goblog',
];

/**
 * 7. Phishing lure keywords (used for custom slugs, bio handles, and contextual target URL matching)
 */
export const PHISHING_LURE_TERMS: readonly string[] = [
  'login',
  'signin',
  'verify',
  'verifikasi',
  'resetpassword',
  'helpdesk',
  'bansos',
  'cekbansos',
  'undian',
];

/**
 * 8. PANDI .id SLD hyphenated tokens & DNS protocol infrastructure records
 */
export const PANDI_SLD_RESERVED_TERMS: readonly string[] = [
  'orid',
  'acid',
  'goid',
  'coid',
  'webid',
  'schid',
  'milid',
  'desaid',
  'ponpesid',
  'kopid',
  'aiid',
  'bizid',
  'myid',
  'netid',
];

const FINANCIAL_SET = new Set(FINANCIAL_BRAND_TERMS);
const TECH_SET = new Set(TECH_ECOMMERCE_BRAND_TERMS);
const GOV_SET = new Set(GOVERNMENT_INSTITUTION_TERMS);
const PUBLIC_FIGURE_SET = new Set(PUBLIC_FIGURE_TERMS);
const ECOSYSTEM_SET = new Set(ECOSYSTEM_PROJECT_TERMS);
const LURE_SET = new Set(PHISHING_LURE_TERMS);
const JUDOL_SET = new Set(JUDOL_ILLEGAL_TERMS);
const PANDI_SLD_SET = new Set(PANDI_SLD_RESERVED_TERMS);

/**
 * High-specificity terms that should NEVER appear on non-official hostnames even without extra lure words
 * (unique banking apps, Indonesian ministries, official public-service portals, and VZ ecosystem brands).
 */
const STRICT_NON_OFFICIAL_HOST_TERMS = new Set<string>([
  // Unique Indonesian banking / fintech / e-wallet brand apps
  'brimo',
  'klikbca',
  'mybca',
  'livin',
  'bsimobile',
  'shopeepay',
  'gopay',
  'linkaja',
  'bankjago',
  'seabank',
  'allobank',
  'bankindonesia',
  'ojk',
  'danakaget',
  'pinjamduit',
  'indodax',
  'tokocrypto',
  'spaylater',
  // Unique RI government ministries & official public service portals
  'polri',
  'dprri',
  'mprri',
  'dpdri',
  'bpkp',
  'mahkamahagung',
  'mahkamahkonstitusi',
  'kejaksaan',
  'kejagung',
  'bawaslu',
  'komnasham',
  'kominfo',
  'komdigi',
  'kemkominfo',
  'kemenkomdigi',
  'kemnaker',
  'kemkes',
  'kemenkes',
  'kemenkeu',
  'kemendikbud',
  'kemendikbudristek',
  'kemdikbud',
  'kemendagri',
  'kemenlu',
  'kemenhan',
  'kemenag',
  'kemenhub',
  'kemensos',
  'kemenkop',
  'kemenkopukm',
  'kemenpora',
  'kemenparekraf',
  'kemenperin',
  'kemendag',
  'kementan',
  'kemenlhk',
  'kemenkumham',
  'kemenkum',
  'kemenpan',
  'kemenpanrb',
  'kemendesa',
  'kemenbumn',
  'kemenpppa',
  'kemenesdm',
  'kemenpupr',
  'kemenatr',
  'kemenko',
  'bappenas',
  'basarnas',
  'bmkg',
  'bpom',
  'bssn',
  'bpjs',
  'bpjskesehatan',
  'bpjsketenagakerjaan',
  'coretax',
  'efaktur',
  'emeterai',
  'prakerja',
  'cekbansos',
  'sscasn',
  'dukcapil',
  'imigrasi',
  'satusehat',
  'mypertamina',
  // Unique VZ ecosystem brands
  'vzbuilder',
  'vzgay',
  'vzmail',
  'vzlinks',
  'vzaccounts',
  'vzdashboard',
  'imyli',
  'jajanserver',
  'wisatamasalalu',
  'wiyataxlms',
  'lovelogicai',
  'omnipostai',
  'narprastore',
  'ciphervaultpro',
  'inkframeflipbook',
  'republikjomokerto',
  'qiospay',
  'qioslink',
]);

/**
 * Phishing lure keywords used strictly in contextual checks when paired with a brand,
 * government agency, or public figure on a non-official hostname.
 */
const CONTEXTUAL_PHISHING_LURE_RE =
  /(?:^|[./_-])(login|signin|sign-in|verify|verifikasi|verification|reset-password|resetpassword|update-akun|klaim|claim|hadiah|undian|giveaway|bansos|cekbansos|kaget|tarif|ubah-tarif|blokir|aktivasi|aktifasi|bantuan|otp|pin|helpdesk|resmi|official|support|security|secure|auth|akun|account|saldo|gratis|voucher|bonus|cs|customer-service|layanan-resmi)(?:$|[./_-])/i;

/**
 * Official institutional TLDs/SLDs verified by PANDI (Indonesia) and global government/academic registries.
 * Regulated PANDI institutional zones require official legal decrees/permits to register:
 * - `.go.id` (Pemerintah RI), `.mil.id` (Militer/TNI), `.desa.id` (Pemerintahan Desa)
 * - `.ac.id` (Perguruan Tinggi), `.sch.id` (Sekolah), `.ponpes.id` (Pondok Pesantren)
 * - `.kop.id` (Badan Hukum Koperasi), `.net.id` (Penyelenggara Jaringan/ISP)
 *
 * Open-registration `.id` zones (`.my.id`, `.biz.id`, `.web.id`, `.ai.id`, `.id`, `.co.id`, `.or.id`)
 * are intentionally NOT blanketed here so legitimate sites pass normally while phishing clones
 * like `cekbansos-2026.my.id`, `brimo-verify.biz.id`, or `bca-login.ai.id` are still caught.
 */
export const OFFICIAL_INSTITUTIONAL_SUFFIXES: readonly string[] = [
  '.go.id',
  '.mil.id',
  '.desa.id',
  '.ac.id',
  '.sch.id',
  '.ponpes.id',
  '.kop.id',
  '.net.id',
  '.gov',
  '.mil',
  '.edu',
];

const GLOBAL_INSTITUTIONAL_MULTI_SLD_RE = /\.(?:gov|edu|ac|mil)\.[a-z]{2}$/i;

/**
 * Verified official brand, financial, tech, media, PANDI, and VZ ecosystem domains.
 * Matched strictly by apex or true subdomain (`host === d || host.endsWith('.' + d)`).
 * Deliberately excludes user-hosted static/blog platforms (`github.io`, `pages.dev`, `workers.dev`,
 * `web.app`, `firebaseapp.com`, `blogspot.com`, `wordpress.com`, `vercel.app`, `netlify.app`)
 * so legitimate user sites pass while phishing clones like `brimo-verify.pages.dev` are caught.
 */
export const OFFICIAL_BRAND_AND_ECOSYSTEM_DOMAINS: ReadonlySet<string> = new Set([
  // VZ Ecosystem official domains (apex imy.li is still blocked earlier by anti-loop guard)
  'vz.gay',
  'kaca.blog',
  'jajanan.online',
  'orgz.top',
  'kopi.pw',
  'imy.li',
  'jajanserver.com',
  'jajanserver.web.id',
  'jajanserver.biz.id',
  // PANDI official registry
  'pandi.id',
  'domain.id',
  // Indonesian Banks, Fintech, E-Wallets, Crypto & Financial Services
  'bca.co.id',
  'klikbca.com',
  'bri.co.id',
  'bni.co.id',
  'bankbjb.co.id',
  'bankjateng.co.id',
  'bankmandiri.co.id',
  'bankbsi.co.id',
  'btn.co.id',
  'cimbniaga.co.id',
  'danamon.co.id',
  'permatabank.com',
  'ocbc.id',
  'maybank.co.id',
  'panin.co.id',
  'seabank.co.id',
  'jago.com',
  'bankneocommerce.co.id',
  'jenius.com',
  'allobank.com',
  'pegadaian.co.id',
  'dana.id',
  'ovo.id',
  'gopay.co.id',
  'linkaja.id',
  'shopeepay.co.id',
  'midtrans.com',
  'tripay.co.id',
  'duitku.com',
  'xendit.co',
  'doku.com',
  'flip.id',
  'adakami.id',
  'kredivo.com',
  'akulaku.com',
  'indodana.id',
  'kreditpintar.com',
  'indodax.com',
  'tokocrypto.com',
  'pintu.co.id',
  'ajaib.co.id',
  'bibit.id',
  'stockbit.com',
  // Indonesian E-Commerce, Telco, BUMN, Logistics & Consumer Brands
  'gojek.com',
  'grab.com',
  'shopee.co.id',
  'shopee.com',
  'shp.ee',
  'tokopedia.com',
  'tokopedia.link',
  'blibli.com',
  'lazada.co.id',
  'bukalapak.com',
  'traveloka.com',
  'tiket.com',
  'telkom.co.id',
  'telkomsel.com',
  'indihome.co.id',
  'ioh.co.id',
  'indosatooredoo.com',
  'smartfren.com',
  'pertamina.com',
  'mypertamina.id',
  'pln.co.id',
  'kai.id',
  'posindonesia.co.id',
  'jne.co.id',
  'jet.co.id',
  'sicepat.com',
  'anteraja.id',
  'sehataqua.co.id',
  'leminerale.com',
  'kfcku.com',
  'mcdonalds.co.id',
  'mcdonalds.com',
  'adidas.co.id',
  'adidas.com',
  // Global Tech, Payments, Cloud, Social & Productivity
  'google.com',
  'google.co.id',
  'goo.gl',
  'g.co',
  'forms.gle',
  'youtu.be',
  'youtube.com',
  'gmail.com',
  'meta.com',
  'facebook.com',
  'fb.com',
  'fb.me',
  'm.me',
  'instagram.com',
  'instagr.am',
  'threads.net',
  'whatsapp.com',
  'wa.me',
  'microsoft.com',
  'live.com',
  'outlook.com',
  'office.com',
  'office365.com',
  'azure.com',
  'aka.ms',
  'github.com',
  'gitlab.com',
  'linkedin.com',
  'lnkd.in',
  'apple.com',
  'icloud.com',
  'apple.co',
  'twitter.com',
  'x.com',
  't.co',
  'tiktok.com',
  'telegram.org',
  't.me',
  'discord.com',
  'discord.gg',
  'reddit.com',
  'redd.it',
  'line.me',
  'openai.com',
  'chatgpt.com',
  'anthropic.com',
  'claude.ai',
  'cloudflare.com',
  'vercel.com',
  'netlify.com',
  'amazon.com',
  'amzn.to',
  'shopify.com',
  'paypal.com',
  'paypal.me',
  'stripe.com',
  'wise.com',
  'binance.com',
  'metamask.io',
  'trustwallet.com',
  'netflix.com',
  'spotify.com',
  'twitch.tv',
  'steampowered.com',
  'steamcommunity.com',
  'roblox.com',
  'garena.co.id',
  'garena.com',
  'yahoo.com',
  'zoom.us',
  'slack.com',
  'notion.so',
  'canva.com',
  'adobe.com',
  'dropbox.com',
  'wordpress.org',
  'samsung.com',
  'nokia.com',
  'lenovo.com',
  'asus.com',
  'acer.com',
  'hp.com',
  'toshiba.com',
  'polytron.co.id',
  'sharp.id',
  'calendly.com',
  'cal.com',
  // Trusted Encyclopedia & Major News/Editorial Publishers
  'wikipedia.org',
  'wikimedia.org',
  'medium.com',
  'substack.com',
  'kompas.com',
  'detik.com',
  'tempo.co',
  'cnnindonesia.com',
  'cnbcindonesia.com',
  'kumparan.com',
  'liputan6.com',
  'tribunnews.com',
  'antaranews.com',
  'republika.co.id',
  'katadata.co.id',
  'bisnis.com',
  'kontan.co.id',
  'idntimes.com',
  'tirto.id',
]);

export function isOfficialInstitutionalDomain(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  if (OFFICIAL_INSTITUTIONAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return true;
  }
  return GLOBAL_INSTITUTIONAL_MULTI_SLD_RE.test(host);
}

export function isOfficialBrandOrEcosystemDomain(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  if (OFFICIAL_BRAND_AND_ECOSYSTEM_DOMAINS.has(host)) {
    return true;
  }
  const parts = host.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (OFFICIAL_BRAND_AND_ECOSYSTEM_DOMAINS.has(parent)) {
      return true;
    }
  }
  return false;
}

const DNS_INFRA_TOKEN_RE =
  /^(cname|cnames|aname|txt|srv|ptr|soa|caa|naptr|dnskey|dnssec|ddns|dyndns|rdap|doh|dkim|spf|dmarc|bimi|mta-sts|tls-rpt|dane|acme|pki|ocsp|crl|wpad|isatap|teredo|autodiscover|autoconfig|cloudflared|wrangler|opennext|workerd|miniflare|zerotrust|zero-trust|hyperdrive|vectorize|well-known|custom-domain|customdomain|fallback-origin|phpmyadmin|pgadmin|adminer|wp-admin|wp-login|wp-json|xmlrpc|grafana|prometheus|kibana|traefik|haproxy|postfix|dovecot|roundcube|mailcow)$/;

const IDENTIFIER_JUDOL_RE =
  /(slot|gacor|maxwin|togel|judol|judi|casino|kasino|sbobet|bokep|porn|hentai|xxx|openbo|phishing|phising|carding|ransomware)/i;

const IDENTIFIER_INFRA_PREFIX_RE = /^(admin|auth|sso|internal|system|cpanel|webmail|vz)-/i;
const IDENTIFIER_INFRA_SUFFIX_RE =
  /-(admin|auth|sso|internal|system|api|mail|webmail|status|health|cpanel)$/i;
const IDENTIFIER_NUMBERED_INFRA_RE =
  /^(www|api|cdn|mx|mail|smtp|app|web|edge|node|srv|server|db|cache|ns)\d+$/i;

function splitNormalizedTokens(raw: string): string[] {
  return raw
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Evaluates a custom shortlink slug (`imy.li/<slug>`) or bio/mail handle (`<handle>.imy.li`)
 * against the full VZ Builder anti-phishing & anti-impersonation catalog.
 */
export function checkIdentifierAntiPhishingGuard(
  rawIdentifier: string,
  mode: 'shortlink_slug' | 'bio_username'
): IdentifierGuardVerdict {
  const lowered = String(rawIdentifier || '').trim().toLowerCase();
  if (!lowered) return { blocked: false };

  // Strip @domain and +tag when inspecting email-style handles
  const localBase = lowered.includes('@') ? lowered.slice(0, lowered.indexOf('@')) : lowered;
  const cleanRaw = localBase.includes('+') ? localBase.slice(0, localBase.indexOf('+')) : localBase;
  const canonical = cleanRaw.replace(/[^a-z0-9]/g, '');
  const tokens = splitNormalizedTokens(cleanRaw);

  if (!canonical) return { blocked: false };

  // 1. Structural & DNS infrastructure patterns
  if (cleanRaw.startsWith('xn--') || cleanRaw.startsWith('_')) {
    return {
      blocked: true,
      ruleId: 'dns_infrastructure',
      matchedTerm: cleanRaw.slice(0, 16),
      reason: 'Prefiks teknis sistem (xn-- atau _) tidak diperbolehkan.',
    };
  }
  if (mode === 'bio_username' && /^\d+$/.test(canonical)) {
    return {
      blocked: true,
      ruleId: 'dns_infrastructure',
      matchedTerm: canonical,
      reason: 'Username atau subdomain bio tidak boleh hanya berisi angka.',
    };
  }
  if (
    IDENTIFIER_INFRA_PREFIX_RE.test(cleanRaw) ||
    IDENTIFIER_INFRA_SUFFIX_RE.test(cleanRaw) ||
    IDENTIFIER_NUMBERED_INFRA_RE.test(cleanRaw) ||
    DNS_INFRA_TOKEN_RE.test(cleanRaw) ||
    tokens.some((t) => DNS_INFRA_TOKEN_RE.test(t)) ||
    PANDI_SLD_SET.has(canonical)
  ) {
    return {
      blocked: true,
      ruleId: 'dns_infrastructure',
      matchedTerm: cleanRaw,
      reason: 'Nama yang menyerupai infrastruktur sistem, prefiks vz-*, atau record DNS dicadangkan.',
    };
  }

  // 2. Judol, adult, and explicit illegal content
  const judolMatch = cleanRaw.match(IDENTIFIER_JUDOL_RE);
  if (judolMatch || JUDOL_SET.has(canonical) || tokens.some((t) => JUDOL_SET.has(t))) {
    return {
      blocked: true,
      ruleId: 'judol_illegal',
      matchedTerm: judolMatch?.[0] || canonical,
      reason: 'Kata kunci konten ilegal, perjudian, dewasa, atau penyalahgunaan tidak diperbolehkan.',
    };
  }

  // 3. Official VZ ecosystem project impersonation
  if (
    ECOSYSTEM_SET.has(canonical) ||
    tokens.some((t) => ECOSYSTEM_SET.has(t)) ||
    ECOSYSTEM_PROJECT_TERMS.some((term) => term.length >= 8 && canonical.includes(term))
  ) {
    return {
      blocked: true,
      ruleId: 'ecosystem_brand',
      matchedTerm: canonical,
      reason: 'Nama layanan atau proyek resmi ekosistem vz.gay dicadangkan oleh sistem.',
    };
  }

  // 4. Financial, banking, fintech, e-wallet & crypto brand impersonation
  const matchedFinancial = FINANCIAL_SET.has(canonical)
    ? canonical
    : tokens.find((t) => FINANCIAL_SET.has(t));
  if (matchedFinancial) {
    return {
      blocked: true,
      ruleId: 'financial_fintech',
      matchedTerm: matchedFinancial,
      reason:
        'Nama bank, fintech, dompet digital, atau layanan pembayaran tidak diperbolehkan untuk mencegah phishing.',
    };
  }

  // 5. Government institutions, RI ministries, military/police & official public services
  const matchedGov = GOV_SET.has(canonical)
    ? canonical
    : tokens.find((t) => GOV_SET.has(t));
  if (matchedGov) {
    return {
      blocked: true,
      ruleId: 'government_institution',
      matchedTerm: matchedGov,
      reason:
        'Nama instansi pemerintah, kementerian, atau layanan publik resmi tidak diperbolehkan untuk mencegah peniruan.',
    };
  }

  // 6. Major tech, e-commerce, telco, logistics & social brands
  const matchedTech = TECH_SET.has(canonical)
    ? canonical
    : tokens.find((t) => TECH_SET.has(t));
  if (matchedTech) {
    return {
      blocked: true,
      ruleId: 'tech_ecommerce',
      matchedTerm: matchedTech,
      reason:
        'Nama merek teknologi, e-commerce, atau platform populer tidak diperbolehkan untuk mencegah phishing.',
    };
  }

  // 7. National public figures & leadership names
  const matchedFigure = PUBLIC_FIGURE_SET.has(canonical)
    ? canonical
    : tokens.find((t) => PUBLIC_FIGURE_SET.has(t));
  if (matchedFigure) {
    return {
      blocked: true,
      ruleId: 'public_figure',
      matchedTerm: matchedFigure,
      reason:
        'Nama tokoh publik atau pimpinan nasional tidak diperbolehkan untuk mencegah peniruan identitas.',
    };
  }

  // 8. Phishing lure patterns (login, signin, verify, verifikasi, reset-password, bansos, undian)
  const matchedLure = LURE_SET.has(canonical)
    ? canonical
    : tokens.find((t) => LURE_SET.has(t));
  if (matchedLure || /(^|-)reset-password(-|$)/.test(cleanRaw)) {
    return {
      blocked: true,
      ruleId: 'phishing_lure',
      matchedTerm: matchedLure || 'reset-password',
      reason: 'Pola tautan sensitif atau rawan phishing tidak diperbolehkan.',
    };
  }

  return { blocked: false };
}

/**
 * Target URL gambling/adult patterns designed for ZERO false positives on normal scheduling/tech words
 * (e.g. `calendly.com/user/time-slot`, `parking-slot`, `sim-slot` remain allowed).
 */
const TARGET_HOST_ADULT_GAMBLING_RE =
  /(?:^|[.-])(judol|judionline|judi-online|judi|togel|bandartogel|bandar-togel|togelonline|togel-online|sbobet|maxwin|gacor|gacor\d+|slotgacor|slot-gacor|slot\d+|situs-slot|situsslot|depo-slot|deposlot|rtpslot|rtp-slot|slot-dana|slotdana|slot-qris|slotqris|daftar-slot|agen-slot|agenslot|link-gacor|zeus-slot|casino|kasino|livecasino|pokeronline|pkvgames|sabungayam|sabung-ayam|bokep|porn|pornhub|hentai|xxx|openbo|carding|ransomware|phishing|phising)(?:$|[.-])/i;

const TARGET_PATH_GAMBLING_ADULT_RE =
  /(?:^|[/_-])(slotgacor|slot-gacor|judol|judionline|judi-online|bandartogel|bandar-togel|togelonline|togel-online|sbobet|maxwin|slot88|slot777|gacor77|gacor88|gacor777|rtpslot|rtp-slot|situs-slot|situsslot|depo-slot|deposlot|slot-dana|slot-qris|sabungayam|livecasino|pokeronline|pkvgames|bokep|openbo)(?:$|[/_-])/i;

const SAFE_SLOT_CONTEXT_RE =
  /(time|book|booking|parking|car|delivery|calendar|schedule|appointment|class|exam|interview|meeting|queue|ram|sim|sd|pcie|usb|mail|ad|news|job)/i;

const PROTECTED_HOMOGRAPH_TOKENS = [
  'imy',
  'vzgay',
  'google',
  'paypal',
  'apple',
  'microsoft',
  'whatsapp',
  'telegram',
  'facebook',
  'instagram',
  'shopee',
  'tokopedia',
  'bca',
  'bri',
  'bni',
  'mandiri',
  'dana',
  'gopay',
  'ovo',
  'kemenkeu',
  'kemensos',
  'komdigi',
  'polri',
  'bpjs',
  'pajak',
];

const STRICT_SUBSTRING_HOST_TERMS: readonly string[] = [
  'brimo',
  'klikbca',
  'mybca',
  'bsimobile',
  'shopeepay',
  'danakaget',
  'pinjamduit',
  'cekbansos',
  'coretax',
  'satusehat',
  'sscasn',
  'kemenkeu',
  'kemensos',
  'kemenkes',
  'kemendikbud',
  'kemenkomdigi',
  'bpjskesehatan',
  'vzgay',
  'vzmail',
  'vzlinks',
  'vzbuilder',
  'vzaccounts',
  'vzdashboard',
  'imyli',
  'jajanserver',
  'wisatamasalalu',
  'wiyataxlms',
  'lovelogicai',
  'omnipostai',
  'narprastore',
  'ciphervaultpro',
  'inkframeflipbook',
  'republikjomokerto',
];

function hasSpoofedOfficialDomainPrefix(nonOfficialHost: string): string | null {
  for (const official of OFFICIAL_BRAND_AND_ECOSYSTEM_DOMAINS) {
    if (nonOfficialHost.startsWith(`${official}.`) || nonOfficialHost.includes(`.${official}.`)) {
      return official;
    }
  }
  if (/(?:^|\.)[a-z0-9-]+\.(?:go|mil|ac|sch|desa|ponpes|kop)\.id\./i.test(nonOfficialHost)) {
    return 'official-id-domain-spoof';
  }
  return null;
}

/**
 * Zero-false-positive anti-phishing evaluator for shortlink target URLs (`targetUrl`).
 * - Official PANDI institutional zones (`.go.id`, `.desa.id`, `.ac.id`, `.sch.id`, `.ponpes.id`, `.kop.id`, `.mil.id`, `.net.id`)
 *   and verified official brand/media/ecosystem domains pass immediately.
 * - Non-official hostnames are checked for spoofed official prefixes, illegal/gambling/adult content,
 *   strict high-specificity bank/ministry/ecosystem clones, and contextual brand/public-figure + phishing-lure combinations.
 */
export function checkTargetUrlAntiPhishing(parsed: URL): TargetUrlImpersonationVerdict {
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const pathname = parsed.pathname.toLowerCase();
  const pathAndQuery = `${pathname}${parsed.search.toLowerCase()}`;

  // 1. Official institutional zones (PANDI regulated + global gov/edu/mil) & verified brand/ecosystem domains
  if (isOfficialInstitutionalDomain(host) || isOfficialBrandOrEcosystemDomain(host)) {
    return { blocked: false };
  }

  // 2. Spoofed official domain embedded as subdomain prefix (e.g. `bca.co.id.evil.xyz`, `google.com.fake.my.id`)
  const spoofedPrefix = hasSpoofedOfficialDomainPrefix(host);
  if (spoofedPrefix) {
    return {
      blocked: true,
      ruleId: 'phishing_lure',
      matchedTerm: spoofedPrefix,
      error:
        'URL tujuan diblokir karena menggunakan nama domain resmi sebagai subdomain pada domain tidak resmi.',
    };
  }

  // 3. Punycode homograph attacks impersonating protected brands or institutions
  if (host.includes('xn--')) {
    const compactHost = host.replace(/[^a-z0-9]/g, '');
    const spoofMatch = PROTECTED_HOMOGRAPH_TOKENS.find((token) => compactHost.includes(token));
    if (spoofMatch) {
      return {
        blocked: true,
        ruleId: 'punycode_spoof',
        matchedTerm: spoofMatch,
        error:
          'URL tujuan diblokir karena domain internasionalisasi (punycode) menyerupai layanan resmi.',
      };
    }
  }

  // 4. Gambling, adult, and explicit illegal content on non-official domains (safe-context aware for `slot`)
  const hostTokens = splitNormalizedTokens(host);
  const hostWithoutTld = host.split('.').slice(0, -1).join('.');
  const hostCompactTokens = hostWithoutTld
    .split('.')
    .map((label) => label.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);

  if (
    TARGET_HOST_ADULT_GAMBLING_RE.test(host) ||
    TARGET_PATH_GAMBLING_ADULT_RE.test(pathname) ||
    (hostTokens.includes('slot') && !SAFE_SLOT_CONTEXT_RE.test(hostWithoutTld))
  ) {
    return {
      blocked: true,
      ruleId: 'judol_illegal',
      matchedTerm: 'judol_illegal',
      error:
        'URL tujuan diblokir oleh filter keamanan otomatis karena terindikasi konten ilegal atau perjudian.',
    };
  }

  // 5. Strict impersonation on non-official hostnames (unique banking apps, RI ministries, VZ projects)
  const strictCandidateTokens = new Set<string>([...hostTokens, ...hostCompactTokens]);
  for (const token of strictCandidateTokens) {
    const matchedStrict = STRICT_NON_OFFICIAL_HOST_TERMS.has(token)
      ? token
      : STRICT_SUBSTRING_HOST_TERMS.find((sub) => token.includes(sub));
    if (matchedStrict) {
      const isGov = GOV_SET.has(matchedStrict);
      const isEco = ECOSYSTEM_SET.has(matchedStrict);
      return {
        blocked: true,
        ruleId: isEco
          ? 'ecosystem_brand'
          : isGov
            ? 'government_institution'
            : 'financial_fintech',
        matchedTerm: matchedStrict,
        error: isEco
          ? 'URL tujuan diblokir karena domain tidak resmi meniru layanan ekosistem vz.gay.'
          : isGov
            ? 'URL tujuan diblokir karena domain tidak resmi meniru instansi pemerintah atau layanan publik RI.'
            : 'URL tujuan diblokir karena domain tidak resmi meniru layanan perbankan atau finansial.',
      };
    }
  }

  // 5. Contextual phishing detection: non-official hostname carries a brand/institution/public-figure token
  //    AND hostname or path/query carries a phishing lure (login, verify, bansos, undian, kaget, tarif, dll.)
  const hasLureSignal =
    CONTEXTUAL_PHISHING_LURE_RE.test(hostWithoutTld) ||
    CONTEXTUAL_PHISHING_LURE_RE.test(pathAndQuery);

  if (hasLureSignal) {
    for (const token of strictCandidateTokens) {
      if (FINANCIAL_SET.has(token)) {
        return {
          blocked: true,
          ruleId: 'financial_fintech',
          matchedTerm: token,
          error:
            'URL tujuan diblokir karena terindikasi situs phishing yang meniru bank, fintech, atau dompet digital.',
        };
      }
      if (GOV_SET.has(token)) {
        return {
          blocked: true,
          ruleId: 'government_institution',
          matchedTerm: token,
          error:
            'URL tujuan diblokir karena terindikasi situs phishing yang meniru instansi pemerintah.',
        };
      }
      if (TECH_SET.has(token)) {
        return {
          blocked: true,
          ruleId: 'tech_ecommerce',
          matchedTerm: token,
          error:
            'URL tujuan diblokir karena terindikasi situs phishing yang meniru layanan teknologi atau e-commerce.',
        };
      }
      if (PUBLIC_FIGURE_SET.has(token)) {
        return {
          blocked: true,
          ruleId: 'public_figure',
          matchedTerm: token,
          error:
            'URL tujuan diblokir karena terindikasi penipuan/undian palsu yang mencatut nama tokoh publik.',
        };
      }
    }
  }

  return { blocked: false };
}
