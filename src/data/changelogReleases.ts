export type ChangelogServiceId = 'vz-mail' | 'vz-links';
export type ChangelogCategoryId =
  | 'core'
  | 'privacy_security'
  | 'ux_tools'
  | 'seo_infra';
export type ChangelogReleaseStage = 'alpha' | 'beta' | 'dev';

export interface BilingualText {
  id: string;
  en: string;
}

export interface ChangelogItem {
  id: string;
  category: ChangelogCategoryId;
  title: BilingualText;
  description: BilingualText;
}

export interface ChangelogServiceRelease {
  serviceId: ChangelogServiceId;
  affectedServices: readonly ChangelogServiceId[];
  serviceName: string;
  domains: string[];
  version: string;
  stage: ChangelogReleaseStage;
  releaseDate: string; // ISO YYYY-MM-DD
  codename: BilingualText;
  summary: BilingualText;
  highlights: ChangelogItem[];
}

export const CHANGELOG_VERSION = 'v0.9.9-dev';
export const CHANGELOG_RELEASE_DATE = '2026-12-17';

export const CHANGELOG_STAGE_LABELS: Record<
  ChangelogReleaseStage,
  BilingualText
> = {
  dev: {
    id: 'Pengembangan (Dev)',
    en: 'Active Dev',
  },
  beta: {
    id: 'Tahap Beta',
    en: 'Beta Stage',
  },
  alpha: {
    id: 'Tahap Alpha',
    en: 'Alpha Stage',
  },
};

export const CHANGELOG_CATEGORY_LABELS: Record<
  ChangelogCategoryId,
  BilingualText
> = {
  core: {
    id: 'Fitur Utama',
    en: 'Core Features',
  },
  privacy_security: {
    id: 'Privasi & Keamanan',
    en: 'Privacy & Security',
  },
  ux_tools: {
    id: 'Alat & Pengalaman Pengguna',
    en: 'Tools & User Experience',
  },
  seo_infra: {
    id: 'SEO, AI Crawler & Infrastruktur',
    en: 'SEO, AI Crawlers & Infrastructure',
  },
};

export const CHANGELOG_RELEASES: readonly ChangelogServiceRelease[] = [
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links',
    domains: ['mail.vz.gay', 'links.vz.gay', 'imy.li', '*.imy.li'],
    version: '0.9.9-dev',
    stage: 'dev',
    releaseDate: '2026-12-17',
    codename: {
      id: 'Editor Email Rich Text/Markdown/HTML, Pratinjau Terkirim & Filter Keamanan imy.li',
      en: 'Rich Text/Markdown/HTML Mail Composer, Sent HTML Preview & imy.li Safety Shield',
    },
    summary: {
      id: 'Menghadirkan komposer email multi-mode VZ Mail (Rich Text WYSIWYG bawaan, Markdown .md, Kode HTML, dan Pratinjau langsung) beserta tampilan HTML & penampil kode di Terkirim Lokal, sekaligus memperkuat keamanan anti-phishing, anti-404 bot, dan statistik klik imy.li.',
      en: 'Introduces the multi-mode VZ Mail composer (default Rich Text WYSIWYG, Markdown .md, HTML Code, and live Preview) plus sandboxed HTML rendering & source viewer in Local Sent, alongside strengthened imy.li anti-phishing screening, bot filtering, and cleaner click metrics.',
    },
    highlights: [
      {
        id: 'mail-099-multimode-composer',
        category: 'ux_tools',
        title: {
          id: 'Komposer Multi-Mode: Rich Text (WYSIWYG), Markdown (.md), Kode HTML & Pratinjau',
          en: 'Multi-Mode Composer: Rich Text (WYSIWYG), Markdown (.md), HTML Code & Preview',
        },
        description: {
          id: 'Pesan Baru VZ Mail kini dibuka dengan editor Rich Text visual lengkap (tebal, miring, garis bawah, judul, daftar, kutipan, perataan, warna teks, sisip tautan & gambar) serta pengalih instan ke mode Markdown (.md), editor Kode HTML, dan Pratinjau responsif Desktop/Ponsel yang selaras dengan pilihan HTML Minimalis, Plain-Text, dan HTML Kartu.',
          en: 'VZ Mail New Message now opens in a full Rich Text visual editor (bold, italic, underline, headings, lists, quotes, alignment, colors, inline links & images) with instant switching to Markdown (.md), HTML Code editing, and a responsive Desktop/Mobile Preview synced with Minimal HTML, Plain-Text, and Card HTML delivery formats.',
        },
      },
      {
        id: 'mail-099-sent-html-preview',
        category: 'core',
        title: {
          id: 'Pratinjau HTML Aman & Penampil Kode di Terkirim Lokal + Arsip .eml Multipart',
          en: 'Sandboxed HTML Preview & Code Viewer in Local Sent + Multipart .eml Export',
        },
        description: {
          id: 'Email berformat HTML yang sudah dikirim maupun diterima kini dirender rapi dalam bingkai pratinjau terisolasi yang bebas skrip, lengkap dengan tombol Tampilan HTML, Teks Polos, dan Kode HTML (beserta salin kode). Draf lokal, ekspor .eml, dan cadangan perangkat turut menyimpan format HTML secara utuh.',
          en: 'Sent and received HTML emails now render cleanly inside a script-free isolated preview frame with quick switches for HTML View, Plain Text, and HTML Code (with one-click copy). Local drafts, .eml exports, and device backups preserve the sanitized HTML version alongside plain text.',
        },
      },
      {
        id: 'links-099-url-safety',
        category: 'privacy_security',
        title: {
          id: 'Anti-Phishing Terpadu (Sinkron VZ Builder & Zona Resmi PANDI .id)',
          en: 'Unified Anti-Phishing Shield (Synced with VZ Builder & Official PANDI .id Zones)',
        },
        description: {
          id: 'Custom slug imy.li, subdomain bio *.imy.li, dan URL tujuan kini disaring menggunakan katalog anti-impersonasi bank/fintech, kementerian/lembaga RI, tokoh publik, pola phishing, serta judol/konten ilegal. Domain resmi institusi PANDI (.go.id, .desa.id, .ac.id, .sch.id, .ponpes.id, .kop.id, .mil.id, .net.id) dan situs resmi terverifikasi tetap lolos tanpa false positive, dilengkapi dukungan opsional Google Safe Browsing.',
          en: 'Custom imy.li slugs, *.imy.li bio subdomains, and target URLs are now screened against the unified anti-impersonation catalog (banking/fintech, RI ministries, public figures, phishing lures, gambling/illegal content), while official PANDI regulated zones (.go.id, .desa.id, .ac.id, .sch.id, .ponpes.id, .kop.id, .mil.id, .net.id) and verified brand domains pass with zero false positives, plus optional Google Safe Browsing checks.',
        },
      },
      {
        id: 'links-099-anti-404',
        category: 'seo_infra',
        title: {
          id: 'Penolakan Cepat Scanner Bot & Negative Cache 404',
          en: 'Instant Bot-Scanner Pre-Filter & 404 Negative Caching',
        },
        description: {
          id: 'Permintaan sampah ke jalur pemindai umum dan format slug tidak sah langsung mendapat 404 tanpa membaca basis data, dilengkapi negative cache 60 detik dengan pembersihan otomatis saat slug baru dibuat.',
          en: 'Junk requests targeting common scanner paths or invalid slug formats return 404 immediately without touching storage, backed by 60-second negative caching with automatic invalidation on new link creation.',
        },
      },
      {
        id: 'links-099-clean-clicks',
        category: 'core',
        title: {
          id: 'Statistik Klik Manusia yang Lebih Akurat & Tahan Trafik Viral',
          en: 'Cleaner Human Click Counts & High-Traffic Resilience',
        },
        description: {
          id: 'Bot pratinjau tautan (WhatsApp, Telegram, Discord, crawler) tidak lagi menggelembungkan hitungan klik dasbor, jalur tulis per klik pada penyimpanan KV lama dihapus sepenuhnya, dan dukungan telemetri klik bervolume tinggi kini siap diaktifkan.',
          en: 'Messaging link-preview bots (WhatsApp, Telegram, Discord, crawlers) no longer inflate dashboard click counts, legacy KV per-click writes are removed, and optional high-volume click telemetry is ready to enable.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links',
    domains: ['mail.vz.gay', 'links.vz.gay', 'imy.li', '*.imy.li'],
    version: '0.9.8-dev',
    stage: 'dev',
    releaseDate: '2026-12-09',
    codename: {
      id: 'Migrasi Identitas Terpadu Akun VZ & Opt-In Eksplisit @imy.li',
      en: 'Unified Akun VZ Identity Migration & Explicit @imy.li Opt-In',
    },
    summary: {
      id: 'Mengganti autentikasi lama ke sistem identitas terpadu Akun VZ (accounts.vz.gay) dengan PKCE S256 & ES256, menghadirkan gerbang persetujuan opt-in eksplisit alamat @imy.li, dukungan Dual-Identity Lookup, serta ringkasan read-only terintegrasi untuk myaccount.vz.gay.',
      en: 'Replaces legacy authentication with unified Akun VZ (accounts.vz.gay) PKCE S256 & ES256 sign-in, adds an explicit @imy.li opt-in consent gate with 1x username change reminder, Dual-Identity Lookup, and read-only account summary endpoints for myaccount.vz.gay.',
    },
    highlights: [
      {
        id: 'vzaccounts-pkce-es256-migration',
        category: 'privacy_security',
        title: {
          id: 'Autentikasi Akun VZ Terpadu (PKCE S256, ES256 & Cookie HttpOnly)',
          en: 'Unified Akun VZ Authentication (PKCE S256, ES256 & HttpOnly Sessions)',
        },
        description: {
          id: 'Seluruh alur masuk kini terhubung langsung ke accounts.vz.gay dengan sesi HttpOnly, verifikasi kunci publik ES256/RS256, serta perlindungan anti-CSRF same-origin tanpa menyimpan token sesi di localStorage.',
          en: 'Sign-in now connects directly to accounts.vz.gay using HttpOnly sessions, ES256/RS256 public key verification, and same-origin CSRF protection with zero session tokens in localStorage.',
        },
      },
      {
        id: 'vzmail-explicit-opt-in-gate',
        category: 'core',
        title: {
          id: 'Status Dicadangkan vs Aktif & Gerbang Opt-In Eksplisit VZ Mail',
          en: 'Reserved vs Active Status & Explicit VZ Mail Opt-In Gate',
        },
        description: {
          id: 'Alamat username@imy.li kini dibedakan jelas antara status dicadangkan (belum aktif) dan kotak masuk aktif, lengkap dengan pengingat hak 1x ganti nama pengguna di myaccount.vz.gay serta persetujuan syarat eksplisit sebelum aktivasi.',
          en: 'Clearly distinguishes reserved (inactive) vs active username@imy.li mailboxes, including a 1x username change reminder linking to myaccount.vz.gay and explicit unchecked-by-default terms consent prior to activation.',
        },
      },
      {
        id: 'vzdashboard-readonly-internal-rpc',
        category: 'seo_infra',
        title: {
          id: 'Sinkronisasi Read-Only myaccount.vz.gay & Dual-Identity Lookup',
          en: 'Read-Only myaccount.vz.gay Sync & Dual-Identity Lookup',
        },
        description: {
          id: 'Menambahkan kolom owner_sub & owner_email otomatis serta endpoint internal read-only untuk menampilkan ringkasan VZ Mail, alias +/., blocklist, dan VZ Links di portal myaccount.vz.gay.',
          en: 'Adds automatic owner_sub & owner_email columns and strictly read-only internal endpoints powering VZ Mail, +/. alias, blocklist, and VZ Links summaries inside myaccount.vz.gay.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links',
    domains: ['mail.vz.gay', 'links.vz.gay', 'imy.li', '*.imy.li'],
    version: '0.9.7-dev',
    stage: 'dev',
    releaseDate: '2026-12-05',
    codename: {
      id: 'Optimasi Cloudflare Workers Paid (CPU 30s, Edge Cache & Cron Maintenance)',
      en: 'Cloudflare Workers Paid Optimization (30s CPU, Edge Cache & Cron Maintenance)',
    },
    summary: {
      id: 'Mengaktifkan batas CPU 30 detik, Edge Cache berinvalidasi instan untuk redirect shortlink & halaman Bio, Cron Trigger pembersihan D1/R2 otomatis tiap 6 jam, serta kapasitas body email 512 KB dengan headroom JSON/MIME 1 MB.',
      en: 'Enables 30s Worker CPU ceiling, instant-invalidation Edge Cache for shortlink redirects and Bio pages, 6-hourly Cron Trigger maintenance for expired D1/R2 records, and 512 KB email body capacity with 1 MB JSON/MIME headroom.',
    },
    highlights: [
      {
        id: 'workers-paid-edge-cache-shortlinks-bio',
        category: 'seo_infra',
        title: {
          id: 'Edge Cache Redirect Shortlink & Halaman Bio dengan Invalidasi Instan',
          en: 'Instant-Invalidation Edge Cache for Shortlink Redirects & Bio Pages',
        },
        description: {
          id: 'Lookup redirect imy.li/$slug (TTL 5 menit) dan halaman Bio publik *.imy.li (TTL 60 detik) kini dilayani melalui Cloudflare Edge Cache (caches.default) + cache isolate singkat dengan invalidasi seketika saat ada perubahan/penghapusan, sembari menjaga pencatatan klik tetap asinkron.',
          en: 'Public imy.li/$slug redirects (5m TTL) and *.imy.li Bio workspaces (60s TTL) are served via Cloudflare Edge Cache (caches.default) + short isolate cache with instant invalidation on mutations while preserving asynchronous click tracking.',
        },
      },
      {
        id: 'workers-paid-cron-maintenance-cpu-30s',
        category: 'seo_infra',
        title: {
          id: 'Batas CPU 30 Detik & Cron Trigger Pembersihan D1/R2 Tiap 6 Jam',
          en: '30s CPU Limit & 6-Hourly Cron Trigger for D1/R2 Maintenance',
        },
        description: {
          id: 'Mengonfigurasi cpu_ms = 30000 untuk ekstraksi MIME besar & konversi AVIF, serta jadwal Cron (0 */6 * * *) yang otomatis menyapu Recycle Bin D1, cooldown bio kedaluwarsa, dan lampiran R2 mail-ephemeral/* yang melewati batas retensi 7 hari.',
          en: 'Configures cpu_ms = 30000 for large MIME extraction & AVIF conversion, plus a 6-hourly Cron Trigger (0 */6 * * *) that automatically sweeps expired D1 Recycle Bin rows, bio cooldowns, and R2 mail-ephemeral/* attachments older than 7 days.',
        },
      },
      {
        id: 'workers-paid-email-payload-headroom',
        category: 'core',
        title: {
          id: 'Kapasitas Body Email 512 KB & Headroom JSON/MIME 1 MB (Kuota Tetap 25/Hari)',
          en: '512 KB Email Body & 1 MB JSON/MIME Headroom (25/Day Quota Preserved)',
        },
        description: {
          id: 'Menaikkan MAX_EMAIL_BODY_CHARS ke 512 KB serta MAX_JSON_BODY_BYTES dan MAX_RAW_EMAIL_SCAN_BYTES ke 1 MB agar email panjang beserta metadata/encoding MIME tidak terpotong, sambil tetap menjaga batas kirim harian 25 email/hari per akun.',
          en: 'Raises MAX_EMAIL_BODY_CHARS to 512 KB and MAX_JSON_BODY_BYTES / MAX_RAW_EMAIL_SCAN_BYTES to 1 MB so long messages with MIME/JSON overhead never truncate, while keeping the 25 emails/day per-user outbound limit.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links'],
    serviceName: 'VZ Links (imy.li)',
    domains: ['imy.li', 'links.vz.gay'],
    version: '0.9.6-dev',
    stage: 'dev',
    releaseDate: '2026-12-05',
    codename: {
      id: 'Perlindungan Anti-Reuse Slug (Tombstone Permanen)',
      en: 'Permanent Anti-Reuse Slug Protection (Tombstones)',
    },
    summary: {
      id: 'Menambahkan tabel tombstone permanen untuk setiap slug shortlink imy.li yang dihapus, dipindah ke Recycle Bin, diganti, atau dicabut Admin agar mencegah pembajakan tautan (link hijacking) dan menghindari penggunaan ulang kode acak.',
      en: 'Adds permanent slug tombstones for deleted, recycled, renamed, and moderated imy.li shortlinks to prevent link hijacking and accidental random code reuse while keeping neutral HTTP 404 responses.',
    },
    highlights: [
      {
        id: 'shortlink-tombstone-anti-reuse',
        category: 'privacy_security',
        title: {
          id: 'Tombstone Anti-Reuse Permanen & Generator Acak Bebas Bekas',
          en: 'Permanent Anti-Reuse Tombstones & Reuse-Free Random Generator',
        },
        description: {
          id: 'Menyimpan catatan slug nonaktif di Cloudflare D1 (retired_shortlink_slugs) dan fallback KV (short_retired:) tanpa menambah query pada rute redirect publik. Generator kode acak otomatis melewati seluruh slug aktif maupun bekas, dan respons 404/409 tetap netral tanpa membocorkan riwayat slug.',
          en: 'Records retired slugs in Cloudflare D1 (retired_shortlink_slugs) and KV fallback (short_retired:) with zero extra reads on public redirects. The random slug generator skips all active and retired slugs, while HTTP 404/409 responses stay neutral.',
        },
      },
      {
        id: 'shortlink-owner-reclaim-and-takedown-lock',
        category: 'privacy_security',
        title: {
          id: 'Hak Klaim Ulang Pemilik Asli SSO & Penguncian Mutlak Moderasi',
          en: 'Verified Original Owner Reclaim & Permanent Moderation Lock',
        },
        description: {
          id: 'Pemilik akun SSO terverifikasi tetap dapat memulihkan dari Recycle Bin atau memakai ulang custom slug bekas miliknya sendiri, sementara pengguna lain dan tamu diblokir permanen. Slug yang dicabut melalui moderasi Admin dikunci permanen untuk semua pihak.',
          en: 'Verified original SSO owners can still restore from Recycle Bin or reclaim their own retired custom slugs, while other accounts and anonymous guests are permanently blocked. Admin-moderated takedown slugs are permanently locked for everyone.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links', 'vz-mail'],
    serviceName: 'VZ Links (imy.li)',
    domains: ['imy.li', 'links.vz.gay', 'mail.vz.gay'],
    version: '0.9.5-dev',
    stage: 'dev',
    releaseDate: '2026-12-01',
    codename: {
      id: 'Shortlink Langsung imy.li/$slug & Halaman 404 Khusus',
      en: 'Direct Root imy.li/$slug Shortlinks & Dedicated 404 Page',
    },
    summary: {
      id: 'Pemendek URL VZ Links kini menggunakan format langsung imy.li/$slug untuk tautan yang lebih ringkas, mudah diketik manual, dan langsung mengarahkan (HTTP 302) tanpa halaman perantara, disertai halaman 404 khusus untuk tautan tidak ditemukan.',
      en: 'VZ Links shortlinks now use the direct imy.li/$slug format for shorter, easy-to-type URLs with instant HTTP 302 redirects and a dedicated HTTP 404 page for missing links.',
    },
    highlights: [
      {
        id: 'shortlink-direct-root-slug',
        category: 'core',
        title: {
          id: 'Format Tautan Pendek Langsung imy.li/$slug',
          en: 'Direct imy.li/$slug Shortlink Format',
        },
        description: {
          id: 'Pembuatan shortlink melalui imy.li, links.vz.gay, tab Shortlinks di mail.vz.gay, maupun API ekosistem VZ langsung menghasilkan tautan bersih https://imy.li/$slug dengan pengalihan HTTP 302 instan tanpa mengubah subdomain Bio *.imy.li.',
          en: 'Shortlinks created from imy.li, links.vz.gay, the mail.vz.gay Shortlinks tab, and VZ ecosystem APIs produce clean https://imy.li/$slug URLs with instant HTTP 302 redirects without affecting *.imy.li Bio subdomains.',
        },
      },
      {
        id: 'shortlink-dedicated-404-reserved-guard',
        category: 'ux_tools',
        title: {
          id: 'Halaman 404 Khusus Shortlink & Perlindungan Rute Sistem',
          en: 'Dedicated Shortlink 404 Page & System Route Guard',
        },
        description: {
          id: 'Mengunjungi imy.li/$slug yang tidak terdaftar atau telah dihapus kini mengembalikan halaman HTML 404 khusus yang ringan (tema terang/gelap otomatis & noindex), sementara rute sistem seperti /api, /changelog, /terms, /privacy, dan berkas statis tetap terlindungi.',
          en: 'Visiting an unregistered or deleted imy.li/$slug returns a lightweight HTTP 404 page with automatic light/dark theming and noindex headers, while system routes and static assets remain protected.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links (Block & Report)',
    domains: ['mail.vz.gay', 'links.vz.gay', 'imy.li', '*.imy.li'],
    version: '0.9.4-dev',
    stage: 'dev',
    releaseDate: '2026-11-29',
    codename: {
      id: 'Blokir Pengirim/Domain Edge SMTP 550 & Pelaporan Penyalahgunaan Terpusat',
      en: 'Edge SMTP 550 Sender/Domain Blocking & Centralized Abuse Reporting',
    },
    summary: {
      id: 'Menghadirkan fitur Blokir pengirim/domain pada VZ Mail yang langsung menolak email baru di Cloudflare Edge Worker (SMTP 550) sekaligus memindahkan pesan lama ke Sampah, serta sistem Pelaporan Penyalahgunaan untuk VZ Mail, Shortlink imy.li/s/, dan Halaman Bio dengan panel moderasi di Konsol Admin.',
      en: 'Introduces sender and domain blocking in VZ Mail with immediate Cloudflare Edge Worker SMTP 550 rejection plus local Trash cleanup, alongside abuse reporting for VZ Mail, imy.li shortlinks, and Bio pages with a dedicated Admin Console moderation queue.',
    },
    highlights: [
      {
        id: 'mail-edge-blocklist-smtp-550',
        category: 'privacy_security',
        title: {
          id: 'Blokir Pengirim & Domain di Edge Worker (SMTP 550) + Pembersihan Lokal',
          en: 'Edge Worker Sender & Domain Blocking (SMTP 550) + Local Trash Cleanup',
        },
        description: {
          id: 'Pengguna VZ Mail kini dapat memblokir alamat email tertentu maupun seluruh domain langsung dari detail pesan atau modal Kelola Blokir. Aturan disimpan di D1 & disinkronkan ke KV agar Worker menolak email baru sebelum masuk antrean, sekaligus memindahkan pesan lama ke folder Sampah.',
          en: 'VZ Mail users can block individual sender addresses or entire domains directly from message details or the Blocklist Manager modal. Rules persist in D1 and mirror to KV so the Worker rejects future mail at the edge while moving existing local messages to Trash.',
        },
      },
      {
        id: 'abuse-report-mail-and-links',
        category: 'privacy_security',
        title: {
          id: 'Pelaporan Spam, Phishing & Penyalahgunaan di VZ Mail, Shortlink & Bio',
          en: 'Spam, Phishing & Abuse Reporting Across VZ Mail, Shortlinks & Bio Pages',
        },
        description: {
          id: 'Menambahkan tombol Laporkan pada detail email VZ Mail (dengan opsi blokir sekaligus), footer halaman Bio publik *.imy.li, dan studio Shortlink imy.li/s/ dengan perlindungan rate-limit berbasis hash IP (tanpa menyimpan IP mentah).',
          en: 'Adds abuse reporting actions in VZ Mail message details (with optional one-step sender blocking), public *.imy.li Bio footers, and the imy.li/s/ Shortlink Studio, protected by privacy-preserving SHA-256 IP-hash rate limiting.',
        },
      },
      {
        id: 'admin-moderation-console',
        category: 'core',
        title: {
          id: 'Panel Moderasi Laporan & Penonaktifan Shortlink di Konsol Admin',
          en: 'Admin Console Moderation Queue & One-Click Shortlink Takedown',
        },
        description: {
          id: 'Konsol Admin kini menampilkan antrean laporan yang dapat difilter berdasarkan status dan layanan, dilengkapi catatan moderasi, perubahan status (Ditinjau/Selesai/Ditolak), serta aksi Nonaktifkan Shortlink untuk mencabut tautan imy.li/s/ berbahaya secara instan.',
          en: 'The Admin Console now includes a filterable abuse report queue with status counts, moderator notes, status actions (Reviewing/Resolved/Dismissed), and instant shortlink takedown for abusive imy.li/s/ links.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail'],
    serviceName: 'VZ Mail (mail.vz.gay)',
    domains: ['mail.vz.gay', 'imy.li'],
    version: '0.9.3-dev',
    stage: 'dev',
    releaseDate: '2026-11-29',
    codename: {
      id: 'Pemolesan Toast Pengiriman Produksi & Pembersihan Label Simulasi VZ Mail',
      en: 'VZ Mail Production Delivery Toast Polish & Simulation Label Cleanup',
    },
    summary: {
      id: 'Memperbaiki deteksi status pengiriman live pada VZ Mail sehingga pesan tidak lagi salah menampilkan keterangan "Mode Simulasi Lokal", memperhalus tampilan kotak notifikasi (toast) dengan ikon centang & tombol aksi rapi di mode terang/gelap, serta memindahkan alat uji routing alias (+/.) ke dalam modal Diagnostik.',
      en: 'Fixes live outbound delivery detection in VZ Mail so sent emails no longer show "Local Relay Simulation", polishes the notification toast with a clean checkmark icon and dual-theme styling, and consolidates the alias routing test utility inside the Diagnostics modal.',
    },
    highlights: [
      {
        id: 'mail-live-send-toast-fix',
        category: 'ux_tools',
        title: {
          id: 'Notifikasi Kirim Ringkas & Deteksi Status Pengiriman Live Akurat',
          en: 'Clean Delivery Toast & Accurate Live Outbound Detection',
        },
        description: {
          id: 'Menghapus label "Mode Simulasi Lokal" yang keliru muncul saat pengiriman produksi berhasil; toast kini tampil ringkas ("Email terkirim" · "Ke tujuan@domain") tanpa jargon teknis provider, serta memperbaiki pembacaan providerUsed dan liveEmailDispatched pada tanda terima pesan Terkirim dan Balasan Cepat.',
          en: 'Removes the mistaken "Local Relay Simulation" label on live sends; toast notifications now read cleanly ("Email sent" · "To recipient@domain") without technical relay jargon, and Sent receipts accurately record live provider status across Composer and Quick Reply.',
        },
      },
      {
        id: 'mail-toast-visual-polish',
        category: 'ux_tools',
        title: {
          id: 'Desain Toast Dual-Theme Lebih Halus dengan Ikon Centang & Aksi Rapi',
          en: 'Refined Dual-Theme Toast with Checkmark Badge & Single-Line Action',
        },
        description: {
          id: 'Memperbarui kotak notifikasi mengambang dengan permukaan kontras seimbang untuk mode terang dan gelap, lencana ikon centang zamrud, animasi masuk halus berbasis compositor, dan tombol "Lihat di Terkirim" yang nyaman disentuh di desktop maupun HP.',
          en: 'Upgrades floating notifications with balanced light/dark surfaces, a crisp emerald check icon, smooth compositor-only entrance animation, and a refined "Open Sent" action button across desktop and mobile.',
        },
      },
      {
        id: 'mail-diagnostics-alias-consolidation',
        category: 'core',
        title: {
          id: 'Toolbar Lebih Ringkas & Alat Uji Routing Alias Dipindah ke Diagnostik',
          en: 'Cleaner Workspace Toolbar & Alias Routing Test Moved to Diagnostics',
        },
        description: {
          id: 'Menghapus tombol "Uji Masuk (+/.)" dari toolbar utama dan mengganti tombol simulasi pada kotak masuk kosong dengan aksi harian "Tulis Email Baru" & "Segarkan Antrean", sementara alat "Uji Routing Alias (+/.)" tetap mudah diakses di dalam tab Antrean Inbound pada modal Diagnostik.',
          en: 'Removes the "Test Inbound (+/.)" button from the main toolbar and replaces the empty-inbox simulation CTA with "Compose Email" and "Refresh Queue", relocating "Test Alias Routing (+/.)" neatly inside the Diagnostics modal.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links'],
    serviceName: 'VZ Links & VZ Ecosystem API',
    domains: ['imy.li', 'links.vz.gay', 'builder.vz.gay', 'desk.vz.gay', 'files.vz.gay', '*.vz.gay'],
    version: '0.9.2-dev',
    stage: 'dev',
    releaseDate: '2026-11-29',
    codename: {
      id: 'Autentikasi SSO Ekosistem 9 Aplikasi Resmi, Fallback Referer & Sinkronisasi Akun Otomatis',
      en: '9-App Official VZ Ecosystem SSO Auth, Referer Fallback & Auto Account Ownership Sync',
    },
    summary: {
      id: 'Memperbarui gerbang verifikasi API pembuatan shortlink imy.li agar mendukung seluruh 9 Auth0 Client ID resmi ekosistem VZ (termasuk VZ Web Builder & Blog, VZ Desk, VZ Files, VZ Apps, VZ Games, VZ Social & WHMCS), verifikasi token opaque via /userinfo, fallback Referer HTTPS, multi-kunci API ekosistem, serta penyimpanan otomatis tautan ke akun links.vz.gay pembuatnya.',
      en: 'Upgrades the imy.li shortlink creation API guard to accept all 9 official VZ Ecosystem Auth0 Client IDs (including VZ Web Builder & Blog, VZ Desk, VZ Files, VZ Apps, VZ Games, VZ Social & WHMCS), opaque access token /userinfo verification, HTTPS Referer fallback, multi-key API rotation, and automatic ownership sync into the creator’s links.vz.gay dashboard.',
    },
    highlights: [
      {
        id: 'ecosystem-sso-9-clients',
        category: 'privacy_security',
        title: {
          id: 'Allowlist Eksplisit 9 Auth0 Client ID Ekosistem VZ + Fallback /userinfo',
          en: 'Explicit 9-App VZ Ecosystem Auth0 Client ID Allowlist + /userinfo Fallback',
        },
        description: {
          id: 'Endpoint POST /api/links/shortlinks kini memverifikasi tanda tangan RS256 JWKS dari seluruh 9 aplikasi resmi di tenant accounts.vz.gay (serta mendukung token akses opaque/JWE via https://accounts.vz.gay/userinfo), sementara endpoint sensitif VZ Mail, Bio, dan PATCH/DELETE tetap terisolasi ketat pada Client ID VZ Mail & VZ Links.',
          en: 'POST /api/links/shortlinks now verifies RS256 JWKS signatures across all 9 official accounts.vz.gay applications (plus opaque/JWE access tokens via https://accounts.vz.gay/userinfo), while sensitive VZ Mail, Bio, and PATCH/DELETE endpoints stay strictly isolated to VZ Mail & VZ Links Client IDs.',
        },
      },
      {
        id: 'ecosystem-auto-owner-sync',
        category: 'core',
        title: {
          id: 'Sinkronisasi Otomatis Tautan Lintas Aplikasi ke Akun links.vz.gay',
          en: 'Automatic Cross-App Shortlink Sync to links.vz.gay Accounts',
        },
        description: {
          id: 'Setiap shortlink yang dibuat dari builder.vz.gay atau aplikasi VZ lain menggunakan header Authorization: Bearer otomatis terikat ke username kanonik pengguna SSO sehingga langsung muncul di daftar Tautan Pendek Saya pada links.vz.gay lengkap dengan statistik klik & edit slug.',
          en: 'Shortlinks created from builder.vz.gay or sibling VZ apps with an Authorization: Bearer SSO token automatically bind to the verified user’s canonical handle and immediately appear in their links.vz.gay dashboard with click stats and slug editing.',
        },
      },
      {
        id: 'ecosystem-referer-multikey',
        category: 'seo_infra',
        title: {
          id: 'Fallback Referer HTTPS Tepercaya & Rotasi Multi-Key Ekosistem',
          en: 'Trusted HTTPS Referer Fallback & Multi-Key Ecosystem Rotation',
        },
        description: {
          id: 'Menambahkan validasi fallback header Referer HTTPS untuk layanan saudara yang tidak mengirim Origin (dengan eksklusi keras terhadap links.vz.gay, mail.vz.gay & *.imy.li serta batas burst per-IP), sekaligus dukungan VZ_ECOSYSTEM_API_KEYS dan AUTH0_ECOSYSTEM_CLIENT_IDS tanpa downtime.',
          en: 'Adds strict HTTPS Referer fallback validation for sibling services omitting Origin (hard-excluding links.vz.gay, mail.vz.gay & *.imy.li with per-IP burst limiting), alongside comma-separated VZ_ECOSYSTEM_API_KEYS and AUTH0_ECOSYSTEM_CLIENT_IDS support.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links', 'vz-mail'],
    serviceName: 'VZ Links & VZ Mail (PWA Mobile)',
    domains: ['links.vz.gay', 'mail.vz.gay', 'imy.li', '*.imy.li'],
    version: '0.9.1-dev',
    stage: 'dev',
    releaseDate: '2026-11-28',
    codename: {
      id: 'Perbaikan Bottom Sheet Edit Slug PWA & Tombol Kembali (Back) Seluruh Modal',
      en: 'Mobile PWA Edit Slug Bottom Sheet & App-Wide Hardware Back Button Fix',
    },
    summary: {
      id: 'Memperbaiki bug PWA HP pada modal Edit Slug yang terpotong dan tidak bisa di-scroll dengan tata letak bottom sheet adaptif terhadap keyboard virtual + tombol Simpan sticky, serta menambahkan pengelola tombol Kembali (Back) terpusat di seluruh modal utama VZ Links dan VZ Mail agar tidak keluar dari aplikasi PWA.',
      en: 'Fixes the mobile PWA Edit Slug clipping and non-scrollable trap with a keyboard-adaptive bottom sheet and sticky Save bar, plus a centralized LIFO Back-button handler across all main VZ Links and VZ Mail modals so pressing Back closes modals without exiting the PWA.',
    },
    highlights: [
      {
        id: 'v091-edit-slug-bottom-sheet',
        category: 'ux_tools',
        title: {
          id: 'Bottom Sheet Edit Slug Adaptif Keyboard HP + Header & Tombol Simpan Sticky',
          en: 'Keyboard-Adaptive Edit Slug Bottom Sheet with Sticky Header & Save Bar',
        },
        description: {
          id: 'Modal Edit Shortlink kini tampil sebagai bottom sheet mobile dengan area scroll internal (overscroll-contain), tinggi dinamis mengikuti Visual Viewport saat keyboard muncul, target sentuh 44px, serta tombol Batal dan Simpan Perubahan selalu terlihat di bagian bawah.',
          en: 'Edit Shortlink now opens as a mobile bottom sheet with an internal scrollable form body (overscroll-contain), dynamic Visual Viewport height sizing above the soft keyboard, 44px touch targets, and a permanently pinned Cancel/Save bar.',
        },
      },
      {
        id: 'v091-pwa-back-handler-all-modals',
        category: 'ux_tools',
        title: {
          id: 'Pengelola Tombol Kembali (Back) & Scroll Lock Terpusat Seluruh Modal VZ Links & VZ Mail',
          en: 'Centralized Hardware Back Button & Scroll Lock Across All VZ Links & VZ Mail Modals',
        },
        description: {
          id: 'Menekan tombol atau gestur Kembali di HP kini menutup modal/drawer teratas secara aman (Edit Slug, QR Code, Crop Avatar, Pratinjau Bio, Konfirmasi, VZ Vault, Komposer Email, Diagnostik, Background Sync, Grounding, Drawer Menu & Pasang PWA) tanpa keluar dari aplikasi PWA atau mereset tab aktif.',
          en: 'Pressing hardware or gesture Back on mobile now cleanly dismisses the topmost open modal/drawer across VZ Links and VZ Mail without exiting the installed PWA or resetting the active tab.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links', 'vz-mail'],
    serviceName: 'VZ Links & VZ Mail',
    domains: ['links.vz.gay', 'imy.li', 'www.imy.li', 'mail.vz.gay'],
    version: '0.9.0-dev',
    stage: 'dev',
    releaseDate: '2026-11-28',
    codename: {
      id: 'Edit Shortlink Khusus SSO (Slug, URL & Label) & Timeline Changelog Prarilis',
      en: 'SSO Shortlink Editing (Slug, URL & Label) & Pre-1.0 Changelog Timeline',
    },
    summary: {
      id: 'Menghadirkan penyuntingan shortlink pasca-pembuatan khusus pengguna login Auth0 SSO dengan sinkronisasi atomik D1 & KV, serta merapikan seluruh riwayat pengembangan VZ Mail dan VZ Links ke timeline prarilis bertahap (v0.1.0-alpha hingga v0.9.0-dev) yang kini mudah diakses dari menu drawer HP dan footer dinamis.',
      en: 'Introduces post-creation shortlink editing exclusively for Auth0 SSO users with atomic D1 & KV sync, and reorganizes the complete VZ Mail & VZ Links development history into a chronological pre-1.0 timeline (v0.1.0-alpha through v0.9.0-dev) accessible from the mobile drawer and dynamic footer.',
    },
    highlights: [
      {
        id: 'v090-sso-edit-modal',
        category: 'core',
        title: {
          id: 'Modal Edit Shortlink Ringkas dengan Pratinjau Link Langsung',
          en: 'Compact Shortlink Edit Modal with Live Link Preview',
        },
        description: {
          id: 'Pengguna yang login SSO dapat menyunting slug kustom (2–48 karakter), URL tujuan, dan label catatan sekaligus dengan pratinjau real-time https://imy.li/s/<slug-baru> serta mempertahankan seluruh jumlah klik nyata.',
          en: 'Authenticated SSO users can edit custom slugs (2–48 chars), destination URLs, and notes in one modal with live https://imy.li/s/<new-slug> preview while preserving real click counts.',
        },
      },
      {
        id: 'v090-old-slug-policy',
        category: 'ux_tools',
        title: {
          id: 'Pilihan Nasib Slug Lama (Nonaktifkan atau Alias Redirect)',
          en: 'Per-Edit Old Slug Policy (Deactivate or Keep Redirect Alias)',
        },
        description: {
          id: 'Setiap kali slug diubah, pengguna dapat memilih menonaktifkan slug lama (langsung terhapus di backend D1/KV) atau mempertahankannya sebagai alias redirect aktif menuju URL tujuan terbaru agar tautan lama yang sudah dibagikan tidak mati.',
          en: 'Whenever a slug changes, users can choose to deactivate the old slug (immediately deleted from backend D1/KV) or keep it as a live redirect alias pointing to the latest destination URL.',
        },
      },
      {
        id: 'v090-backend-patch-auth',
        category: 'privacy_security',
        title: {
          id: 'Endpoint PATCH Atomik D1/KV & Verifikasi Kepemilikan SSO Ketat',
          en: 'Atomic D1/KV PATCH Endpoint & Strict SSO Ownership Check',
        },
        description: {
          id: 'Endpoint PATCH /api/links/shortlinks/:slug dilindungi penuh oleh JWT Auth0 RS256, menolak penyuntingan tautan tamu atau milik akun lain (403), mencegah bentrok slug (409), dan memperbarui D1 secara atomik sekaligus membersihkan salinan KV lama.',
          en: 'PATCH /api/links/shortlinks/:slug is strictly protected by Auth0 RS256 JWT verification, blocks editing guest or other accounts’ links (403), prevents slug collisions (409), and atomically updates D1 while clearing stale KV entries.',
        },
      },
      {
        id: 'v090-changelog-timeline-discovery',
        category: 'ux_tools',
        title: {
          id: 'Timeline Changelog Prarilis Bertahap + Akses Menu Drawer HP & Footer Dinamis',
          en: 'Progressive Pre-1.0 Changelog Timeline + Mobile Drawer & Dynamic Footer Access',
        },
        description: {
          id: 'Seluruh riwayat perubahan sejak awal disusun dalam timeline kronologis v0.1.0-alpha hingga v0.9.0-dev dengan filter ganda layanan & kategori, dilengkapi tautan Changelog langsung di menu drawer HP dan footer dinamis tanpa membebani header desktop.',
          en: 'Maps the complete project history into a chronological v0.1.0-alpha to v0.9.0-dev timeline with dual service & category filters, paired with direct Changelog access in the mobile drawer and dynamic footer while keeping the desktop header uncluttered.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links', 'vz-mail'],
    serviceName: 'VZ Links & VZ Ecosystem API',
    domains: ['imy.li', 'www.imy.li', 'links.vz.gay', 'mail.vz.gay', '*.vz.gay'],
    version: '0.8.0-dev',
    stage: 'dev',
    releaseDate: '2026-11-28',
    codename: {
      id: 'Pengerasan Verifikasi Cloudflare Turnstile (siteverify) & Standar Spin',
      en: 'Cloudflare Turnstile siteverify Hardening & Spin Compliance',
    },
    summary: {
      id: 'Menyempurnakan pemuatan widget Turnstile agar hanya aktif saat input sudah berupa URL valid, mewajibkan validasi siteverify setiap kali token dikirim klien, mengeluarkan mail.vz.gay dari bypass Origin tamu anonim, serta mendukung penuh variabel standar Cloudflare Spin (TURNSTILE_SECRET & TURNSTILE_HOSTNAMES).',
      en: 'Refines Turnstile widget loading to trigger only on valid URL input, enforces mandatory siteverify whenever a client supplies a token, removes mail.vz.gay from anonymous Origin bypass, and adds full Cloudflare Spin env compatibility (TURNSTILE_SECRET & TURNSTILE_HOSTNAMES).',
    },
    highlights: [
      {
        id: 'v080-valid-url-debounce',
        category: 'ux_tools',
        title: {
          id: 'Pemicu Widget Berbasis URL Valid (Debounce 450 ms)',
          en: 'Valid-URL Turnstile Trigger (450 ms Debounce)',
        },
        description: {
          id: 'Widget Turnstile tidak lagi membakar tantangan saat pengguna baru mengetik beberapa huruf; hanya aktif otomatis saat input membentuk domain/URL sah (atau seketika saat menempel URL http/https lengkap), serta menampilkan status Terverifikasi Turnstile di banner hasil.',
          en: 'Turnstile no longer burns unused challenges on partial keystrokes; activates only when input resembles a valid URL (instantly on full http/https paste), and displays a clean Turnstile verified confirmation on the result banner.',
        },
      },
      {
        id: 'v080-mandatory-siteverify-mail-exclusion',
        category: 'privacy_security',
        title: {
          id: 'Wajib siteverify untuk Token Klien & Penutupan Bypass Anonim mail.vz.gay',
          en: 'Mandatory siteverify on Supplied Tokens & mail.vz.gay Anonymous Bypass Removal',
        },
        description: {
          id: 'Setiap permintaan yang menyertakan token Turnstile selalu divalidasi ke challenges.cloudflare.com/turnstile/v0/siteverify dengan idempotency_key UUID v4. Pengunjung non-login di mail.vz.gay kini wajib Turnstile, sementara pengguna login Auth0 SSO dan layanan saudara VZ tetap bebas hambatan.',
          en: 'Any request submitting a Turnstile token is always validated against siteverify with a UUID v4 idempotency_key. Anonymous guests on mail.vz.gay now pass Turnstile, while Auth0 SSO users and trusted VZ sibling services stay uninterrupted.',
        },
      },
      {
        id: 'v080-spin-env-observability',
        category: 'seo_infra',
        title: {
          id: 'Standar Cloudflare Spin (TURNSTILE_SECRET, TURNSTILE_HOSTNAMES & Log Terstruktur)',
          en: 'Cloudflare Spin Standards (TURNSTILE_SECRET, TURNSTILE_HOSTNAMES & Structured Logs)',
        },
        description: {
          id: 'Mendukung fallback TURNSTILE_SECRET selain TURNSTILE_SECRET_KEY, allowlist hostname produksi ketat via TURNSTILE_HOSTNAMES (menolak localhost di produksi), serta log shortlink_antibot_verified pada Cloudflare Workers Logs.',
          en: 'Supports TURNSTILE_SECRET alongside TURNSTILE_SECRET_KEY, strict production hostname allowlisting via TURNSTILE_HOSTNAMES (forbidding localhost in production), and structured shortlink_antibot_verified events in Cloudflare Workers Logs.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links'],
    serviceName: 'VZ Links & VZ Ecosystem API',
    domains: [
      'links.vz.gay',
      'imy.li',
      'builder.vz.gay',
      'desk.vz.gay',
      'files.vz.gay',
    ],
    version: '0.7.0-dev',
    stage: 'dev',
    releaseDate: '2026-11-28',
    codename: {
      id: 'Proteksi Anti-Bot Cloudflare Turnstile & Bypass Hibrida Ekosistem VZ',
      en: 'Cloudflare Turnstile Anti-Bot Protection & VZ Ecosystem Hybrid Bypass',
    },
    summary: {
      id: 'Menambahkan verifikasi Cloudflare Turnstile on-demand untuk pembuatan shortlink imy.li/s/ publik (tanpa login SSO), disertai jalur bypass hibrida & CORS terverifikasi agar sub-aplikasi ekosistem VZ (VZ Builder beserta go-blog & business, VZ Desk beserta 20+ subdomain, serta VZ Files) tetap berjalan lancar tanpa terblokir.',
      en: 'Adds on-demand Cloudflare Turnstile verification for public (non-SSO) imy.li/s/ shortlink creation, paired with a hybrid bypass and allowlisted CORS so sibling VZ ecosystem apps (VZ Builder including go-blog & business, VZ Desk with 20+ subdomains, and VZ Files) remain uninterrupted.',
    },
    highlights: [
      {
        id: 'v070-turnstile-ondemand',
        category: 'privacy_security',
        title: {
          id: 'Cloudflare Turnstile On-Demand untuk Shortlink Publik',
          en: 'On-Demand Cloudflare Turnstile for Public Shortlinks',
        },
        description: {
          id: 'Widget Turnstile Managed hanya dimuat dan ditampilkan otomatis saat tamu (non-login SSO) mulai mengetik URL tujuan, dengan verifikasi server-side ketat (fail-closed) di produksi serta bypass otomatis di localhost/preview.',
          en: 'Managed Turnstile widget lazy-loads only when an unauthenticated guest begins typing a URL, backed by strict fail-closed server-side verification in production and automatic local/preview bypass.',
        },
      },
      {
        id: 'v070-vz-ecosystem-hybrid-bypass',
        category: 'seo_infra',
        title: {
          id: 'Bypass Hibrida & CORS Terverifikasi untuk Ekosistem VZ',
          en: 'Hybrid Bypass & Allowlisted CORS for VZ Ecosystem Apps',
        },
        description: {
          id: 'Mendukung 3 jalur bypass resmi tanpa mengganggu pengguna layanan saudara: token Auth0 SSO, API Key konstan-waktu (X-VZ-Ecosystem-Key), serta Origin HTTPS terverifikasi khusus untuk builder.vz.gay (*.builder.vz.gay), desk.vz.gay (*.desk.vz.gay), files.vz.gay (*.files.vz.gay), serta domain saudara VZ.',
          en: 'Supports 3 trusted bypass paths so sibling apps are never blocked: verified Auth0 SSO JWT, constant-time API Key (X-VZ-Ecosystem-Key), and scoped HTTPS Origin allowlist covering builder.vz.gay (*.builder.vz.gay), desk.vz.gay (*.desk.vz.gay), files.vz.gay (*.files.vz.gay), and trusted VZ hosts.',
        },
      },
      {
        id: 'v070-csp-ratelimit-hardening',
        category: 'privacy_security',
        title: {
          id: 'Pengerasan CSP Edge & Rate-Limit Burst Origin',
          en: 'Edge CSP Hardening & Origin Burst Rate-Limiting',
        },
        description: {
          id: 'Memperbarui Content-Security-Policy Cloudflare Worker untuk challenges.cloudflare.com, mengecualikan links.vz.gay dan *.imy.li dari bypass Origin agar tamu publik selalu melewati Turnstile, serta menambahkan batas burst 60 permintaan/menit per IP pada jalur Origin.',
          en: 'Updated Worker CSP for challenges.cloudflare.com, explicitly excluded links.vz.gay and *.imy.li from Origin bypass so public guests always pass Turnstile, and added a 60 req/min per-IP burst limiter for Origin-bypassed calls.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links',
    domains: ['mail.vz.gay', 'links.vz.gay', '*.imy.li'],
    version: '0.6.0-dev',
    stage: 'dev',
    releaseDate: '2026-11-27',
    codename: {
      id: 'Biometrik & Passkey VZ Vault (Standar CipherVault Pro · WebAuthn + PRF)',
      en: 'VZ Vault Biometrics & Passkeys (CipherVault Pro Standard · WebAuthn + PRF)',
    },
    summary: {
      id: 'Menambahkan dukungan opt-in Biometrik & Passkey (Face ID, Touch ID, Biometrik Android, Windows Hello, dan Security Key YubiKey) pada VZ Vault dengan verifikasi WebAuthn ketat, Brankas Frasa Biometrik berbasis ekstensi WebAuthn PRF (HKDF-SHA256 + AES-256-GCM), serta mode enkripsi/dekripsi langsung via Passkey PRF.',
      en: 'Adds opt-in Biometrics & Passkeys (Face ID, Touch ID, Android Biometrics, Windows Hello, and YubiKey security keys) to VZ Vault with strict WebAuthn assertion verification, a WebAuthn PRF Biometric Phrase Locker (HKDF-SHA256 + AES-256-GCM), and direct Passkey PRF backup encryption/decryption.',
    },
    highlights: [
      {
        id: 'vault-passkey-multi-enroll-v060',
        category: 'privacy_security',
        title: {
          id: 'Pendaftaran Multi-Passkey & Biometrik Perangkat (100% Client-Side)',
          en: 'Multi-Passkey & Platform Biometric Enrollment (100% Client-Side)',
        },
        description: {
          id: 'Pengguna dapat mendaftarkan hingga 8 Passkey (Biometrik Perangkat Ini maupun Security Key lintas perangkat), menamai ulang, menguji verifikasi langsung, dan mencabut kredensial tanpa menyimpan kunci privat di server.',
          en: 'Users can enroll up to 8 Passkeys (platform biometrics or cross-platform security keys), rename labels, test assertions live, and revoke credentials with zero server-side key storage.',
        },
      },
      {
        id: 'vault-passkey-unlock-and-pin-fallback-v060',
        category: 'core',
        title: {
          id: 'Buka Vault & Gerbang Aksi Sensitif via Biometrik + Cadangan PIN',
          en: 'Biometric Vault Unlock & Sensitive Action Gate with PIN Fallback',
        },
        description: {
          id: 'Berfungsi mandiri tanpa wajib membuat PIN, atau berdampingan dengan Kunci PIN 4–6 digit sebagai cadangan. Seluruh kebijakan Layar Kunci Penuh, Auto-Lock (1/5/15 menit & pindah tab), dan Gerbang Aksi Sensitif berlaku terpadu.',
          en: 'Works standalone without forcing a PIN, or paired with the 4–6 digit PIN lock as fallback. Full Vault Lock, Auto-Lock (1/5/15m & tab-switch), and Sensitive Action Gates apply uniformly.',
        },
      },
      {
        id: 'vault-webauthn-prf-crypto-v060',
        category: 'ux_tools',
        title: {
          id: 'Brankas Frasa Biometrik & Enkripsi Backup Langsung WebAuthn PRF',
          en: 'WebAuthn PRF Biometric Phrase Locker & Direct Hardware-Key Backups',
        },
        description: {
          id: 'Pada authenticator yang mendukung ekstensi PRF, pengguna dapat mengunci frasa 12-kata dengan kunci non-ekstrak HKDF-SHA256 -> AES-256-GCM untuk isi otomatis 1-ketuk, atau mengenkripsi/mendekripsi arsip .anf/.cvp/.enc langsung dari Passkey. Perangkat Non-PRF tetap mendukung buka biometrik secara otomatis.',
          en: 'On PRF-capable authenticators, users can seal 12-word recovery phrases via non-extractable HKDF-SHA256 -> AES-256-GCM keys for 1-tap autofill, or encrypt/decrypt .anf/.cvp/.enc archives directly via Passkey PRF. Non-PRF devices degrade gracefully to standard biometric unlock.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links',
    domains: ['mail.vz.gay', 'links.vz.gay', '*.imy.li'],
    version: '0.5.0-beta',
    stage: 'beta',
    releaseDate: '2026-11-27',
    codename: {
      id: 'Deliverability Anti-Spam, Diagnostik Inbound, Navigasi 2 Hamburger Mobile & Background Sync Hemat RAM',
      en: 'Anti-Spam Deliverability, Inbound Diagnostics, Dual-Hamburger Mobile Nav & Low-RAM Background Sync',
    },
    summary: {
      id: 'Pembaruan besar tahap beta untuk kualitas pengiriman email (format HTML Minimalis / Plain-Text / Kartu + cek SPF/DKIM/DMARC), perbaikan fail-closed email masuk Cloudflare, penghapusan bug hantu (1) pada Pull & Purge, navigasi mobile 2 hamburger yang intuitif, penguncian overflow toast alamat panjang, serta Background Sync hemat RAM & Notifikasi opt-in.',
      en: 'Major beta upgrade for outbound email deliverability (Minimal HTML / Plain-Text / Rich Card selector + live SPF/DKIM/DMARC check), fail-closed Cloudflare inbound routing, elimination of ghost (1) Pull & Purge badges, dual-hamburger mobile navigation, mobile overflow clamping for long email toasts, and opt-in Low-RAM Background Sync + Notifications.',
    },
    highlights: [
      {
        id: 'outbound-deliverability-formats-v050',
        category: 'core',
        title: {
          id: 'Pilihan Format Kirim Anti-Spam + Header Bersih & Cek DNS SPF/DKIM/DMARC',
          en: 'Anti-Spam Outbound Format Selector + Clean Headers & SPF/DKIM/DMARC Check',
        },
        description: {
          id: 'Komposer kini menyediakan 3 mode pengiriman (HTML Minimalis default ramah Gmail/Yandex, Plain-Text murni tanpa HTML, dan HTML Kartu) dengan pembersihan header kustom serta tombol cek cepat SPF/DKIM/DMARC.',
          en: 'Composer now offers 3 selectable formats (Gmail/Yandex-friendly Minimal HTML default, pure Plain-Text without HTML, and Rich Card HTML), stripped non-standard headers, and a 1-click SPF/DKIM/DMARC checker.',
        },
      },
      {
        id: 'inbound-fail-closed-and-diagnostics-v050',
        category: 'seo_infra',
        title: {
          id: 'Inbound Fail-Closed SMTP 451 & Panel Diagnostik Mail',
          en: 'Inbound Fail-Closed SMTP 451 & Mail Diagnostics Panel',
        },
        description: {
          id: 'Worker email() kini menolak sementara dengan SMTP 451 jika binding KV tidak tersedia (mencegah email hilang diam-diam tanpa bounce), menormalisasi alamat bertanda kurung sudut, menampilkan error sinkronisasi secara jelas, dan dilengkapi panel Diagnostik Inbound + DNS.',
          en: 'Worker email() now fails closed with SMTP 451 when KV transit storage is unbound (preventing silent drops without bounces), normalizes angle-bracket recipients, surfaces sync errors clearly, and adds a live Inbound + DNS Diagnostics modal.',
        },
      },
      {
        id: 'pull-purge-ghost-one-fix-v050',
        category: 'privacy_security',
        title: {
          id: 'Perbaikan Bug Hantu (1) Pull & Purge dengan Tombstone 90 Detik',
          en: 'Pull & Purge Ghost (1) Bug Fix with 90-Second ACK Tombstones',
        },
        description: {
          id: 'Menghilangkan re-seeding berulang paket sambutan dan menambahkan tombstone ACK 90 detik pada KV & klien untuk mengatasi eventual consistency Cloudflare KV list() sehingga lencana (1) tidak muncul kembali setelah di-purge.',
          en: 'Eliminates repeated welcome-packet re-seeding and adds 90-second ACK tombstones across KV and client storage to defeat Cloudflare KV list() eventual consistency so ghost (1) badges never reappear after purging.',
        },
      },
      {
        id: 'dual-hamburger-and-mobile-clamp-v050',
        category: 'ux_tools',
        title: {
          id: 'Navigasi Mobile 2 Hamburger & Anti-Overflow Toast Alamat Panjang',
          en: 'Dual-Hamburger Mobile Navigation & Long-Email Toast Overflow Protection',
        },
        description: {
          id: 'Memisahkan Hamburger Global (header kiri: Links, Mail, Profil) dan Hamburger Menu Mail (toolbar inbox: Kotak Masuk, Terkirim, Draf, Spam, Sampah, Alias) serta mengunci lebar viewport 100vw + overflow-wrap: anywhere agar notifikasi alamat email panjang tidak membuat layar HP zoom atau navbar bawah berantakan.',
          en: 'Separates the Global Hamburger (top-left header: Links, Mail, Profile) from the dedicated Mail Menu Hamburger (inbox toolbar: Inbox, Sent, Drafts, Spam, Trash, Aliases) and clamps viewport width to 100vw with overflow-wrap: anywhere so long email toasts never zoom mobile screens or break the bottom navbar.',
        },
      },
      {
        id: 'low-ram-bg-sync-and-notifications-v050',
        category: 'ux_tools',
        title: {
          id: 'Background Sync Hemat RAM (Opt-In) & Notifikasi Terkendali',
          en: 'Opt-In Low-RAM Background Sync & Dependent Push Notifications',
        },
        description: {
          id: 'Fitur opt-in (default mati) dengan 3 mode: Adaptif Hemat RAM (default, otomatis melambat pada HP RAM <= 4 GB atau Mode Hemat Data), Interval Manual (30 dtk / 60 dtk / 3 mnt / 5 mnt), dan Tab-Resume + Periodic Sync PWA. Menggunakan cek metadata ?metaOnly=1 ringan tanpa WebSocket, serta tombol Notifikasi opsional yang mensyaratkan Background Sync aktif.',
          en: 'Strictly opt-in (default OFF) with 3 selectable modes: Adaptive Low-RAM (default, auto-throttles on <= 4 GB RAM or Save-Data devices), Manual Interval (30s / 60s / 3m / 5m), and Tab-Resume + PWA Periodic Sync. Uses tiny ?metaOnly=1 metadata checks without persistent WebSockets, plus optional Notifications requiring Background Sync.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail', 'vz-links'],
    serviceName: 'VZ Mail & VZ Links',
    domains: ['mail.vz.gay', 'links.vz.gay', '*.imy.li'],
    version: '0.4.0-beta',
    stage: 'beta',
    releaseDate: '2026-11-27',
    codename: {
      id: 'Optimasi Safe-Area Multi-UA, Panduan SSO In-App Browser, Middleware Auth0 JWT & Kunci PIN VZ Vault',
      en: 'Multi-UA Safe-Area Optimization, Inline In-App SSO Guidance, Auth0 JWT Middleware & VZ Vault PIN Lock',
    },
    summary: {
      id: 'Memasuki tahap beta dengan penyempurnaan responsivitas & safe-area di perangkat mobile (notch, Dynamic Island, home indicator, orientasi lanskap), panduan SSO kontekstual langsung di dekat tombol Login untuk In-App Browser, pemusatan middleware verifikasi Auth0 JWT di Worker & Express, serta 3 mode opt-in Kunci PIN VZ Vault.',
      en: 'Enters beta with mobile safe-area responsiveness (notch, Dynamic Island, home indicator, landscape), inline SSO guidance next to Sign-In buttons for In-App WebViews, centralized Auth0 JWT verification middleware in Cloudflare Worker & Express, and 3 opt-in VZ Vault PIN Lock modes.',
    },
    highlights: [
      {
        id: 'vault-pin-lock-3-modes',
        category: 'privacy_security',
        title: {
          id: 'Kunci PIN VZ Vault dengan 3 Opsi Opt-In (Penuh + Auto-Lock, Aksi Sensitif, & Panduan Pertama)',
          en: 'VZ Vault PIN Lock with 3 Opt-In Modes (Full + Auto-Lock, Sensitive Actions, & First-Open Setup)',
        },
        description: {
          id: 'Pengguna dapat mengaktifkan Kunci PIN 4–6 digit lokal (PBKDF2-SHA256 150.000 iterasi, auto-reset setelah 5x salah) dalam mode Layar Kunci Penuh + Auto-Lock (1/5/15 menit & pindah tab), mode PIN Khusus Aksi Sensitif (Ekspor/Impor/Frasa 12-Kata), maupun panduan opt-in saat pertama kali membuka VZ Vault.',
          en: 'Users can enable a local 4–6 digit PIN (PBKDF2-SHA256 150,000 iterations, 5-attempt auto-wipe) in Full Lock Screen + Auto-Lock mode (1/5/15m & tab switch), Sensitive Actions Gate mode (Export/Import/12-Word Phrase), plus an opt-in first-open setup prompt.',
        },
      },
      {
        id: 'worker-express-jwt-middleware',
        category: 'privacy_security',
        title: {
          id: 'Middleware Terpusat Verifikasi Auth0 JWT di Cloudflare Worker & Express',
          en: 'Centralized Auth0 JWT Verification Middleware in Cloudflare Worker & Express',
        },
        description: {
          id: 'Memisahkan lapisan middleware verifikasi Auth0 RS256 JWKS (termasuk validasi klaim azp multi-audiens dan header WWW-Authenticate Bearer pada respons 401) yang ketat di produksi dengan fallback dev lokal otomatis untuk localhost & preview.',
          en: 'Separates centralized Auth0 RS256 JWKS verification middleware (including multi-audience azp validation and WWW-Authenticate Bearer 401 challenges) enforcing strict verification in production with automatic local-dev fallback on localhost and preview hosts.',
        },
      },
      {
        id: 'safe-area-multi-ua-inapp-sso',
        category: 'ux_tools',
        title: {
          id: 'Safe-Area Mobile Menyeluruh & Panduan SSO In-App Browser (Banner Atas + Tombol Login)',
          en: 'Full Mobile Safe-Area Polish & In-App Browser SSO Guidance (Top Banner + Login Buttons)',
        },
        description: {
          id: 'Menambahkan inset env(safe-area-inset-*) pada header sticky, banner atas, bottom navigation, komposer email, tombol pratinjau bio mengambang, drawer, dan toast, serta memperluas deteksi WebView (WhatsApp, Instagram, TikTok, Threads, Discord, LINE, Telegram, Shopee, Gojek, Grab) dengan panduan langsung di sebelah tombol Login SSO.',
          en: 'Applies env(safe-area-inset-*) across sticky header, top banner, bottom navigation, email composer, floating bio preview trigger, drawers, and toasts, and expands WebView detection (WhatsApp, Instagram, TikTok, Threads, Discord, LINE, Telegram, Shopee, Gojek, Grab) with inline guidance beside Auth0 SSO Login buttons.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail'],
    serviceName: 'VZ Mail',
    domains: ['mail.vz.gay', '@imy.li', 'files.vz.gay'],
    version: '0.3.0-alpha',
    stage: 'alpha',
    releaseDate: '2026-11-27',
    codename: {
      id: 'Pengerasan Keamanan API Auth0 JWT, Stabilitas Edge & Kompatibilitas Multi-Browser/OS',
      en: 'Auth0 JWT API Hardening, Edge Stability & Cross-Browser/OS Compatibility',
    },
    summary: {
      id: 'Peningkatan keamanan menyeluruh pada Cloudflare Worker dan server Express dengan verifikasi token RS256 Auth0 OIDC per akun, proteksi sandbox lampiran, perbaikan parser email Quoted-Printable/HTML, serta optimasi lintas browser & OS (iOS Safari, iPadOS, Brave, Firefox, Windows/Linux, dan deteksi In-App Browser).',
      en: 'Comprehensive security hardening across Cloudflare Worker and Express with per-account RS256 Auth0 OIDC JWT verification, sandboxed attachment downloads, Quoted-Printable/HTML email decoding fixes, and cross-browser/OS polish (iOS Safari, iPadOS, Brave, Firefox, Windows/Linux, and In-App Browser detection).',
    },
    highlights: [
      {
        id: 'mail-jwt-ownership-hardening',
        category: 'privacy_security',
        title: {
          id: 'Verifikasi Auth0 RS256 JWT & Isolasi Kepemilikan Akun pada Seluruh API',
          en: 'Auth0 RS256 JWT Verification & Per-Account Ownership Isolation Across APIs',
        },
        description: {
          id: 'Seluruh endpoint privat /api/mail/* dan /api/vzfiles/* kini memverifikasi tanda tangan RS256 ID Token Auth0 melalui JWKS di Edge Worker maupun Express, memastikan pengguna hanya dapat menarik antrean, mengunduh lampiran, atau mengirim email atas nama handle miliknya sendiri.',
          en: 'All private /api/mail/* and /api/vzfiles/* endpoints now verify RS256 Auth0 ID Token signatures against JWKS in both Edge Worker and Express, ensuring users can only access queues, download attachments, or send mail for their own canonical handle.',
        },
      },
      {
        id: 'mail-ssrf-attachment-pin-hardening',
        category: 'privacy_security',
        title: {
          id: 'Allowlist Ketat VZ Files, Sandbox Lampiran & Proteksi Brute-Force PIN Vault',
          en: 'Strict VZ Files Allowlist, Sandboxed Attachments & PIN Vault Brute-Force Lockout',
        },
        description: {
          id: 'Memperketat validasi URL unggahan part VZ Files serta pemblokiran IP privat/IPv6/CGNAT, menambahkan header Content-Security-Policy: sandbox pada unduhan lampiran, membatasi legacy-upload maksimal 20 MB agar aman dari batas memori Worker, serta menghapus otomatis brankas PIN lokal setelah 5 kali salah memasukkan PIN.',
          en: 'Tightened VZ Files multipart upload host allowlists and private/IPv6/CGNAT IP blocking, added Content-Security-Policy: sandbox on attachment downloads, capped legacy-upload at 20 MB to protect Worker memory, and added automatic local PIN vault wipe after 5 failed attempts.',
        },
      },
      {
        id: 'mail-mime-decoder-and-cross-browser',
        category: 'ux_tools',
        title: {
          id: 'Perbaikan Decoder Email Quoted-Printable/HTML & Kompatibilitas Multi-Browser/In-App WebView',
          en: 'Quoted-Printable/HTML Email Decoding Fix & Multi-Browser / In-App WebView Support',
        },
        description: {
          id: 'Menambahkan decoder Quoted-Printable dan fallback ekstraksi teks dari email HTML-only, memperbaiki konsistensi lampiran provider outbound, menghadirkan banner panduan untuk In-App Browser (WhatsApp, Instagram, TikTok, LINE), fallback clipboard lintas browser, serta dukungan refresh token untuk Safari ITP & Brave Shields.',
          en: 'Added Quoted-Printable decoding and clean text extraction for HTML-only emails, aligned outbound attachment handling across providers, added an In-App Browser guidance banner (WhatsApp, Instagram, TikTok, LINE), cross-browser clipboard fallbacks, and refresh-token resilience for Safari ITP & Brave Shields.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links'],
    serviceName: 'VZ Links',
    domains: ['links.vz.gay', '*.imy.li', 'imy.li/s/'],
    version: '0.3.0-alpha',
    stage: 'alpha',
    releaseDate: '2026-11-27',
    codename: {
      id: 'Proteksi Kepemilikan Shortlink/Bio, Pemblokiran SVG Berbahaya & Optimasi Mobile Multi-OS',
      en: 'Shortlink/Bio Ownership Protection, Unsafe SVG Blocking & Multi-OS Mobile Polish',
    },
    summary: {
      id: 'Menutup celah penghapusan shortlink milik akun lain, memblokir unggahan avatar SVG untuk mencegah XSS, menambahkan fallback kompresi JPEG bagi browser lama, serta menyempurnakan tampilan iOS/iPadOS/Android (anti auto-zoom input, safe-area notch, dan fallback tinggi layar).',
      en: 'Closes owned shortlink deletion bypasses, blocks SVG avatar uploads to prevent stored XSS, adds JPEG compression fallback for older browsers, and polishes iOS/iPadOS/Android layout behavior (anti-zoom inputs, safe-area notch support, and viewport fallbacks).',
    },
    highlights: [
      {
        id: 'links-auth-shortlink-svg-fix',
        category: 'privacy_security',
        title: {
          id: 'Otorisasi Mutasi Bio/Recycle Bin, Perbaikan Hapus Shortlink & Blokir Avatar SVG',
          en: 'Authenticated Bio/Recycle Bin Mutations, Shortlink Deletion Fix & SVG Avatar Block',
        },
        description: {
          id: 'Seluruh mutasi Bio, Avatar, Recycle Bin, serta penghapusan shortlink berpemilik kini mewajibkan verifikasi Auth0 JWT yang cocok dengan pemilik akun. Unggahan avatar dibatasi khusus gambar raster aman (AVIF, WebP, PNG, JPEG, GIF) tanpa SVG.',
          en: 'All Bio, Avatar, Recycle Bin mutations and owned shortlink deletions now enforce Auth0 JWT ownership checks. Avatar uploads are restricted to safe raster image formats (AVIF, WebP, PNG, JPEG, GIF) with SVG blocked.',
        },
      },
      {
        id: 'links-mobile-browser-compat',
        category: 'ux_tools',
        title: {
          id: 'Kompatibilitas iOS/iPadOS Safari, Fallback Avatar JPEG & Anti Auto-Zoom Input',
          en: 'iOS/iPadOS Safari Compatibility, JPEG Avatar Fallback & Anti-Zoom Mobile Inputs',
        },
        description: {
          id: 'Menambahkan deteksi PWA iPadOS 13+, fallback encoder avatar JPEG untuk browser tanpa encoder AVIF/WebP, pencegahan zoom otomatis iOS pada kolom input, viewport-fit=cover untuk layar ber-notch, serta pengecualian cache Service Worker untuk callback OAuth.',
          en: 'Added iPadOS 13+ PWA detection, adaptive JPEG fallback in the avatar cropper for browsers without AVIF/WebP encoding, iOS input auto-zoom prevention, viewport-fit=cover notch support, and Service Worker OAuth callback exclusions.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail'],
    serviceName: 'VZ Mail',
    domains: ['mail.vz.gay', '@imy.li', 'files.vz.gay', 'chipervaultro.app.vz.gay'],
    version: '0.2.0-alpha',
    stage: 'alpha',
    releaseDate: '2026-11-26',
    codename: {
      id: 'Standar Enkripsi Ekosistem VZ (.anf & CipherVault Pro) + VZ Files Cloud (>10 MB)',
      en: 'VZ Ecosystem Encryption Standard (.anf & CipherVault Pro) + VZ Files Cloud (>10 MB)',
    },
    summary: {
      id: 'Pembaruan skema ekspor & enkripsi Vault lokal ke standar ekosistem VZ menggunakan format .anf (Advanced/Archival Neural File — kompatibel lintas VZ Mail & VZ Desk) serta mesin CipherVault Pro (.cvp) dan kompatibilitas .enc, dilengkapi mode Polyglot Stealth, generator frasa 12-kata + brankas PIN, serta transfer file besar >10 MB via VZ Files (files.vz.gay).',
      en: 'Upgrades local Vault backup & encryption to the VZ ecosystem standard using .anf (Advanced/Archival Neural File — interoperable across VZ Mail & VZ Desk), native CipherVault Pro (.cvp), and .enc compatibility, complete with Polyglot Stealth mode, a 12-word Mnemonic + PIN key manager, and >10 MB cloud transfers via VZ Files (files.vz.gay).',
    },
    highlights: [
      {
        id: 'mail-anf-ciphervault-upgrade',
        category: 'privacy_security',
        title: {
          id: 'Standar Enkripsi Ekosistem VZ .anf (Advanced/Archival Neural File) + Opsi .cvp & .enc',
          en: 'VZ Ecosystem .anf (Advanced/Archival Neural File) Standard + .cvp & .enc Options',
        },
        description: {
          id: 'Skema ekspor dan pemulihan email lokal kini ditingkatkan ke standar platform CipherVault Pro (chipervaultro.app.vz.gay) seperti pada VZ Desk (desk.vz.gay). Format default .anf (vz-anf-v1, AES-256-GCM + PBKDF2-SHA256 200.000 iterasi) dirancang khusus untuk ekosistem VZ (Mail & Desk), disertai 2 opsi tambahan: .cvp (format bawaan CipherVault Pro v3, 100.000 iterasi) dan .enc (standar MyVault 310.000 iterasi untuk kompatibilitas aplikasi dekripsi lain).',
          en: 'Local email export and recovery now adopts the CipherVault Pro (chipervaultro.app.vz.gay) platform architecture shared with VZ Desk (desk.vz.gay). The default .anf format (vz-anf-v1, AES-256-GCM + PBKDF2-SHA256 200,000 iterations) powers VZ ecosystem archival across Mail & Desk, alongside two selectable options: .cvp (native CipherVault Pro v3, 100,000 iterations) and .enc (standard MyVault 310,000 iterations for cross-tool decryption compatibility).',
        },
      },
      {
        id: 'mail-polyglot-stealth-mnemonic',
        category: 'privacy_security',
        title: {
          id: 'Mode Kontainer Standard JSON & Polyglot Stealth + Generator Frasa 12-Kata & PIN',
          en: 'Standard JSON & Polyglot Stealth Container Modes + 12-Word Mnemonic & PIN Vault',
        },
        description: {
          id: 'Ekspor .anf dan .cvp mendukung mode Standard JSON maupun Polyglot Stealth (menyisipkan ciphertext AES-256-GCM di balik header biner PDF atau ZIP sintetis dengan penanda ---VZ_ANF_v1_SIG--- / ---CV_PRO_v3_SIG---). Dilengkapi Generator Frasa Pemulihan 12-Kata (CSPRNG) yang dapat dikunci di perangkat menggunakan PIN 4–6 digit (PBKDF2 150.000 iterasi).',
          en: 'Both .anf and .cvp exports support Standard JSON and Polyglot Stealth modes (embedding raw AES-256-GCM ciphertext behind synthetic PDF or ZIP binary headers with ---VZ_ANF_v1_SIG--- / ---CV_PRO_v3_SIG--- metadata trailers). Includes a CSPRNG 12-Word Recovery Phrase Generator with optional 4–6 digit local PIN lock (PBKDF2 150,000 iterations).',
        },
      },
      {
        id: 'mail-vzfiles-external-links',
        category: 'core',
        title: {
          id: 'Transfer File Besar (>10 MB) via VZ Files (files.vz.gay) & Media Inline Langsung',
          en: 'Large File Transfer (>10 MB) via VZ Files (files.vz.gay) & Direct Inline Media',
        },
        description: {
          id: 'Mendukung pengiriman file berukuran di atas batas lampiran 10 MB dengan unggah langsung ke layanan VZ Files (https://files.vz.gay) dari dalam komposer email maupun penempelan tautan eksternal (Google Drive, Imgur, atau direct file). Tautan gambar langsung (direct image URL) otomatis dirender inline di dalam isi email.',
          en: 'Supports transferring files over the 10 MB attachment limit via direct in-composer upload to VZ Files (https://files.vz.gay) or external link insertion (Google Drive, Imgur, or direct files). Direct image links automatically render inline inside the email body.',
        },
      },
      {
        id: 'mail-outbound-delivery-infra',
        category: 'seo_infra',
        title: {
          id: 'Penyempurnaan Pengiriman Brevo / Resend & Stabilitas Runtime Edge/Dev',
          en: 'Brevo / Resend Outbound Delivery Hardening & Edge/Dev Runtime Stability',
        },
        description: {
          id: 'Standarisasi header Reply-To pada provider Brevo dan Resend, penanganan validasi format lampiran secara transparan dengan opsi simpan ke Draf Lokal, sinkronisasi lockfile npm untuk Cloudflare Workers Builds, serta penonaktifan WebSocket HMR standalone untuk mencegah konflik port.',
          en: 'Standardized Reply-To headers across Brevo and Resend providers, transparent attachment format validation with one-click Local Draft fallback, synchronized npm lockfile for Cloudflare Workers Builds, and disabled standalone HMR WebSocket to prevent port collisions.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-mail',
    affectedServices: ['vz-mail'],
    serviceName: 'VZ Mail',
    domains: ['mail.vz.gay', '@imy.li'],
    version: '0.1.0-alpha',
    stage: 'alpha',
    releaseDate: '2026-11-25',
    codename: {
      id: 'Pondasi Awal Zero-Retention Local-First',
      en: 'Initial Zero-Retention Local-First Foundation',
    },
    summary: {
      id: 'Rilis awal tahap alpha layanan email percakapan lokal privat (@imy.li) tanpa penyimpanan kotak surat permanen di server, ditenagai Cloudflare Email Routing, IndexedDB terenkripsi perangkat, dan integrasi SSO Universal vz.gay.',
      en: 'Initial alpha release of local-first private conversational email (@imy.li) with zero permanent server mailbox storage, powered by Cloudflare Email Routing, device-local IndexedDB, and vz.gay Universal SSO.',
    },
    highlights: [
      {
        id: 'mail-pop-and-purge',
        category: 'core',
        title: {
          id: 'Arsitektur Zero-Retention Pop-and-Purge + IndexedDB Lokal',
          en: 'Zero-Retention Pop-and-Purge + Local IndexedDB Storage',
        },
        description: {
          id: 'Email masuk diantrekan sementara pada Cloudflare MAIL_TRANSIT_KV (TTL otomatis 72 jam). Setelah ditarik ke IndexedDB browser pengguna dan terkonfirmasi, salinan transit langsung dimusnahkan permanen dari edge.',
          en: 'Inbound emails are queued transiently in Cloudflare MAIL_TRANSIT_KV (72h auto-TTL). Once pulled into the user’s local IndexedDB and acknowledged, the transit copy is immediately purged from the edge.',
        },
      },
      {
        id: 'mail-aliases-routing',
        category: 'core',
        title: {
          id: 'Alias Tak Terbatas (+tag dan titik .) + Pengiriman Email Keluar',
          en: 'Unlimited (+tag & dot .) Aliases + Outbound Email Delivery',
        },
        description: {
          id: 'Mendukung normalisasi alias ala Gmail (contoh: nama+tag@imy.li dan na.ma@imy.li masuk ke kotak utama) serta pengiriman email keluar via Brevo/Cloudflare/Relay dengan kuota harian terukur.',
          en: 'Supports Gmail-style alias canonicalization (e.g., name+tag@imy.li and na.me@imy.li route to the primary handle) alongside outbound delivery via Brevo/Cloudflare/Relay with daily rate quotas.',
        },
      },
      {
        id: 'mail-qr-vcard',
        category: 'ux_tools',
        title: {
          id: 'QR Code Alamat Utama & Semua Alias (mailto: & vCard)',
          en: 'QR Codes for Primary Address & All Aliases (mailto: & vCard)',
        },
        description: {
          id: 'Setiap alamat utama @imy.li maupun alias (+ dan .) dapat langsung diubah menjadi QR Code mode mailto: (langsung buka aplikasi email) atau vCard 3.0 (simpan kontak instan) dengan unduhan PNG/SVG.',
          en: 'Every primary @imy.li address and (+ / .) alias can generate instant QR codes in mailto: mode (open email composer) or vCard 3.0 mode (save contact card) with HD PNG/SVG download.',
        },
      },
      {
        id: 'mail-vault-grounding',
        category: 'privacy_security',
        title: {
          id: 'Cadangan MyVault Terenkripsi AES-GCM & Verifikasi Pengirim (DNS/RDAP/VZ Search)',
          en: 'AES-GCM Encrypted MyVault Backup & Sender Verification (DNS/RDAP/VZ Search)',
        },
        description: {
          id: 'Ekspor dan pulihkan seluruh arsip percakapan lokal dalam berkas terenkripsi berbasis kata sandi di browser, dilengkapi panel verifikasi domain SPF/DKIM/DMARC/RDAP dan pencarian grounding search.vz.gay.',
          en: 'Export and restore full local conversation archives into password-encrypted files directly in-browser, paired with SPF/DKIM/DMARC/RDAP domain checks and search.vz.gay grounding.',
        },
      },
      {
        id: 'mail-seo-pwa',
        category: 'seo_infra',
        title: {
          id: 'Multi-OS PWA, Dynamic Edge SEO & Dukungan AI Crawler (llms.txt)',
          en: 'Multi-OS PWA, Dynamic Edge SEO & AI Crawler Discovery (llms.txt)',
        },
        description: {
          id: 'Dapat dipasang sebagai aplikasi mandiri (iOS, Android, macOS, Windows, Linux) lengkap dengan injeksi meta OpenGraph/JSON-LD dinamis di Cloudflare Worker HTMLRewriter serta dokumentasi resmi /llms.txt dan /llms-full.txt.',
          en: 'Installable across iOS, Android, macOS, Windows, and Linux with dynamic Cloudflare Worker HTMLRewriter OpenGraph/JSON-LD injection plus standards-compliant /llms.txt and /llms-full.txt discovery.',
        },
      },
    ],
  },
  {
    serviceId: 'vz-links',
    affectedServices: ['vz-links'],
    serviceName: 'VZ Links',
    domains: ['links.vz.gay', '*.imy.li', 'imy.li/s/'],
    version: '0.1.0-alpha',
    stage: 'alpha',
    releaseDate: '2026-11-25',
    codename: {
      id: 'Pondasi Awal Multi-Page Bio, Shortlink & QR Studio',
      en: 'Initial Multi-Page Bio, Shortlink & QR Studio Foundation',
    },
    summary: {
      id: 'Rilis awal tahap alpha layanan Link-in-Bio multi-halaman ($USERNAME.imy.li dan /$PAGE) berpasangan 1:1 dengan akun VZ Mail, pemendek URL mandiri imy.li/s/, kustomisasi QR Code penuh, serta kontrol privasi indeksasi mesin pencari & AI bergaya Meta.',
      en: 'Initial alpha release of multi-page Link-in-Bio ($USERNAME.imy.li and /$PAGE) paired 1:1 with VZ Mail handles, standalone imy.li/s/ URL shortener, customizable QR studio, and Meta-style opt-in Search/AI indexing controls.',
    },
    highlights: [
      {
        id: 'links-multipage-bio',
        category: 'core',
        title: {
          id: 'Link-in-Bio Multi-Halaman ($USERNAME.imy.li/$PAGE) & Foto Profil AVIF',
          en: 'Multi-Page Link-in-Bio ($USERNAME.imy.li/$PAGE) & AVIF Avatars',
        },
        description: {
          id: 'Satu akun mendukung halaman utama dan sub-halaman tak terbatas (misalnya /promo, /event) dengan tema warna per halaman, 16 ikon media sosial, kompresi foto profil AVIF/WebP otomatis ke Cloudflare R2/D1, dan hitungan klik nyata.',
          en: 'Single account supports a primary Bio plus unlimited sub-pages (e.g., /promo, /event) with per-page themes, 16 social icons, automatic AVIF/WebP profile photo encoding to Cloudflare R2/D1, and real click counters.',
        },
      },
      {
        id: 'links-shortener-d1',
        category: 'core',
        title: {
          id: 'Pemendek URL Mandiri imy.li/s/ + Auto-Bootstrap Cloudflare D1 & Fallback KV',
          en: 'Standalone imy.li/s/ Shortener + Auto-Bootstrapping Cloudflare D1 & KV Fallback',
        },
        description: {
          id: 'Pemendek tautan cepat dengan kode acak atau slug kustom, redirect HTTP 302 bebas cache untuk pencatatan klik akurat, serta migrasi tabel otomatis di Cloudflare D1 (vzlinks-db) dengan fallback baca data lama dari LINKS_KV.',
          en: 'Fast URL shortener with random codes or custom slugs, uncached HTTP 302 redirects for accurate click counting, and automatic Cloudflare D1 schema bootstrapping with seamless legacy LINKS_KV read fallback.',
        },
      },
      {
        id: 'links-qr-customizer',
        category: 'ux_tools',
        title: {
          id: 'Studio Desain QR Code Kustom untuk Bio, Sub-Halaman & Semua Tautan',
          en: 'Custom QR Code Design Studio for Bio, Sub-Pages & Every Link',
        },
        description: {
          id: 'Kustomisasi warna QR, bentuk dot (square/rounded/dots/classy), gaya sudut, bingkai teks CTA, dan foto profil Bio di tengah QR secara langsung. Desain tersimpan ke D1/KV dan tersedia bagi pengunjung publik halaman Bio.',
          en: 'Customize QR colors, dot patterns (square/rounded/dots/classy), corner eyes, CTA text frames, and centered Bio avatar/monogram live. Designs persist in D1/KV and appear directly on public Bio pages.',
        },
      },
      {
        id: 'links-recycle-cooldown',
        category: 'privacy_security',
        title: {
          id: 'Recycle Bin 14 Hari, Nonaktifkan Sementara & Proteksi Cooldown 3 Hari',
          en: '14-Day Recycle Bin, Temporary Deactivation & 3-Day Delete Cooldown',
        },
        description: {
          id: 'Tautan, sub-halaman, dan shortlink yang dihapus dapat dipulihkan hingga 14 hari. Penghapusan permanen profil Bio membersihkan D1/KV/R2 secara nyata dengan masa tunggu 3 hari (72 jam) anti-brute-force serta isolasi Zero-Cookie PSL.',
          en: 'Deleted links, sub-pages, and shortlinks can be restored for up to 14 days. Permanent Bio erasure hard-deletes D1/KV/R2 records with an anti-abuse 3-day cooldown alongside Zero-Cookie PSL isolation.',
        },
      },
      {
        id: 'links-optin-indexing',
        category: 'seo_infra',
        title: {
          id: 'Kontrol Opt-In Indeksasi Mesin Pencari & AI Crawler untuk Halaman Bio',
          en: 'Opt-In Search Engine & AI Crawler Indexing Controls for Bio Pages',
        },
        description: {
          id: 'Default privat (noindex, noai) seperti ekosistem Meta: pemilik Bio dapat memilih secara granular apakah $USERNAME.imy.li diizinkan untuk Tidak Diindeks, Mesin Pencari Saja, AI Crawler Saja, atau Mesin Pencari + AI, diterapkan langsung lewat edge robots.txt, X-Robots-Tag, dan meta HTML.',
          en: 'Private by default (noindex, noai) inspired by Meta controls: Bio owners choose whether $USERNAME.imy.li allows No Indexing, Search Engines Only, AI Crawlers Only, or Both Search & AI—enforced at the edge via per-subdomain robots.txt, X-Robots-Tag, and HTML meta tags.',
        },
      },
    ],
  },
] as const;
