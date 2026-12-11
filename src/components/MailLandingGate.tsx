import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Info,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Language } from '../data/i18n';
import type { SsoSession } from '../hooks/useSsoSession';
import {
  generateAliasExamples,
  resolveCanonicalEmail,
} from '../utils/mailIdentity';
import { checkReservedUsername } from '../utils/reservedUsernames';
import { InAppSsoNotice } from './InAppSsoNotice';
import type { ActiveHostView } from './MailLinksTopBar';

interface MailLandingGateProps {
  lang: Language;
  session: SsoSession;
  isActivatingMail?: boolean;
  mailActivationError?: string | null;
  onActivateMail: (acceptTerms: boolean) => void | Promise<unknown>;
  onLoginWithAuth0: () => void;
  onSelectHost: (host: ActiveHostView) => void;
}

export function MailLandingGate({
  lang,
  session,
  isActivatingMail = false,
  mailActivationError = null,
  onActivateMail,
  onLoginWithAuth0,
  onSelectHost,
}: MailLandingGateProps) {
  const user = session.isAuthenticated ? session.username : 'fadhil';
  const domain = session.primaryDomain || 'imy.li';
  const reservedAddress = session.vzMail || `${user}@${domain}`;
  const [testInput, setTestInput] = useState(
    `${user.slice(0, 2)}.${user.slice(2) || 'id'}+github@${domain}`
  );
  // Explicit opt-in requirement: always start unchecked by default (never auto-checked from localStorage)
  const [legalAccepted, setLegalAccepted] = useState(false);

  const reservedCheck = session.isAuthenticated
    ? checkReservedUsername(session.username)
    : { isReserved: false, canonical: '', matchedWord: null, category: null };

  useEffect(() => {
    setTestInput(`${user.slice(0, 2)}.${user.slice(2) || 'id'}+github@${domain}`);
  }, [user, domain]);

  useEffect(() => {
    setLegalAccepted(false);
  }, [session.isAuthenticated, session.username]);

  const needsExplicitOptIn = session.isAuthenticated && !session.vzMailActivated;
  const canActivate =
    session.isAuthenticated &&
    !reservedCheck.isReserved &&
    !isActivatingMail &&
    (session.vzMailActivated || legalAccepted);

  const resolved = resolveCanonicalEmail(testInput, [domain, 'vz.gay']);
  const aliasExamples = generateAliasExamples(user, domain);

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12">
      {/* Hero Split: Mail Opt-In & Akun VZ Gate */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-6 sm:p-8">
          <div className="space-y-4">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              <span>mail.vz.gay</span>
              <span aria-hidden="true"> · </span>
              <span>@{domain} Primary Identity</span>
              <span aria-hidden="true"> · </span>
              <span>
                {lang === 'id' ? 'Simpan Lokal Perangkat' : 'Zero Server Retention'}
              </span>
            </div>

            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white font-display text-balance">
              {lang === 'id'
                ? `Email Privat Berbasis Perangkat Lokal dengan Identitas @${domain}`
                : `Local-First Conversational Email Powered by @${domain}`}
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-[65ch]">
              {lang === 'id'
                ? `VZ Mail menjaga privasi surat elektronik Anda tanpa arsip permanen di server. Seperti aplikasi pesan instan, riwayat kotak masuk tersimpan langsung di perangkat Anda—antrean sementara otomatis dihapus begitu pesan berhasil ditarik.`
                : `VZ Mail keeps your email private without permanent cloud mailbox retention. Like modern messaging apps, your inbox history lives directly on your device—temporary transit copies are purged immediately once synced.`}
            </p>
          </div>

          {/* Akun VZ Explicit Opt-In Consent Gate */}
          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-[#232732] space-y-4">
            {session.isAuthenticated ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {lang === 'id' ? 'Akun VZ aktif:' : 'Signed in to Akun VZ:'}
                    </span>{' '}
                    <span className="font-mono">@{session.username}</span>
                  </div>
                  <span className="font-mono">
                    {session.vzMailActivated
                      ? lang === 'id'
                        ? `Kotak Masuk Aktif: ${reservedAddress}`
                        : `Active Mailbox: ${reservedAddress}`
                      : lang === 'id'
                        ? `Dicadangkan (Belum Aktif): ${reservedAddress}`
                        : `Reserved (Not Active Yet): ${reservedAddress}`}
                  </span>
                </div>

                {reservedCheck.isReserved ? (
                  <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-200 space-y-1.5">
                    <div className="font-semibold flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>
                        {lang === 'id'
                          ? `Nama pengguna sistem "${session.username}" dilindungi`
                          : `System username "${session.username}" is reserved`}
                      </span>
                    </div>
                    <p className="leading-relaxed">
                      {lang === 'id'
                        ? `Alamat ${session.username}@${domain} dicadangkan khusus untuk operasional resmi sistem (seperti admin, webmaster, noreply, cs, support). Perbarui nama pengguna Anda di myaccount.vz.gay untuk mengaktifkan kotak surat pribadi.`
                        : `Address ${session.username}@${domain} is reserved for official system operations (e.g., admin, webmaster, noreply, support). Update your username on myaccount.vz.gay to activate a personal mailbox.`}
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Reserved Address Summary Card */}
                    <div className="p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0B0D11] border border-slate-200 dark:border-[#232732] space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {lang === 'id'
                            ? 'Alamat Email Dicadangkan untuk Akun Anda'
                            : 'Reserved Email Address for Your Account'}
                        </span>
                        <span className="font-mono text-amber-600 dark:text-amber-400">
                          {session.vzMailActivated
                            ? lang === 'id'
                              ? 'Sudah Diaktifkan'
                              : 'Activated'
                            : lang === 'id'
                              ? 'Dicadangkan · Belum Aktif'
                              : 'Reserved · Inactive'}
                        </span>
                      </div>
                      <div className="font-mono text-sm font-semibold text-blue-600 dark:text-blue-400 break-all">
                        {reservedAddress}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {lang === 'id'
                          ? `Alamat ${reservedAddress} dicadangkan khusus agar tidak dapat dipakai orang lain, tetapi kotak masuk tidak aktif sampai Anda menyetujui ketentuan di bawah dan menekan tombol aktivasi.`
                          : `Address ${reservedAddress} is reserved exclusively for your account so no one else can claim it, and your inbox stays inactive until you explicitly agree and activate below.`}
                      </p>
                    </div>

                    {/* Subtle 1x Username Change Reminder when eligible */}
                    {needsExplicitOptIn && session.oneTimeUsernameEligible && (
                      <div className="p-3.5 rounded-lg bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/90 dark:border-amber-900/60 text-xs text-amber-950 dark:text-amber-100 flex items-start gap-2.5">
                        <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1 leading-relaxed">
                          <div className="font-semibold">
                            {lang === 'id'
                              ? 'Ingin mengganti nama pengguna sebelum mengaktifkan @imy.li?'
                              : 'Want to change your username before activating @imy.li?'}
                          </div>
                          <p className="text-amber-900/90 dark:text-amber-200/90">
                            {lang === 'id'
                              ? 'Akun VZ Anda masih memiliki hak 1× ganti nama pengguna. Setelah VZ Mail diaktifkan, alamat email terikat pada nama pengguna saat ini.'
                              : 'Your Akun VZ still has its 1× username change available. Once VZ Mail is activated, your email address is bound to your current username.'}{' '}
                            <a
                              href="https://myaccount.vz.gay/?section=personal"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold underline hover:text-amber-700 dark:hover:text-amber-300 inline-flex items-center gap-1"
                            >
                              <span>
                                {lang === 'id'
                                  ? 'Ubah nama pengguna di myaccount.vz.gay'
                                  : 'Change username on myaccount.vz.gay'}
                              </span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Explicit Unchecked-by-Default Consent Checkbox */}
                    {needsExplicitOptIn && (
                      <label className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0B0D11] border border-slate-200 dark:border-[#232732] text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={legalAccepted}
                          onChange={(e) => setLegalAccepted(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0"
                        />
                        <span className="leading-relaxed">
                          {lang === 'id' ? (
                            <>
                              Saya menyetujui{' '}
                              <a
                                href="https://vz.gay/legal/terms"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                Syarat &amp; Ketentuan
                              </a>{' '}
                              dan{' '}
                              <a
                                href="https://vz.gay/legal/privacy"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                Kebijakan Privasi
                              </a>{' '}
                              VZ Mail (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  onSelectHost('terms');
                                }}
                                className="underline hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                              >
                                baca ringkasan lokal
                              </button>
                              ), termasuk kepatuhan domain{' '}
                              <span className="font-mono">.gay</span> (anti-kebencian) &amp;{' '}
                              <span className="font-mono">.li</span> (anti-spam/phishing).
                            </>
                          ) : (
                            <>
                              I agree to the VZ Mail{' '}
                              <a
                                href="https://vz.gay/legal/terms"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                Terms of Service
                              </a>{' '}
                              and{' '}
                              <a
                                href="https://vz.gay/legal/privacy"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                Privacy Policy
                              </a>{' '}
                              (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  onSelectHost('terms');
                                }}
                                className="underline hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                              >
                                local summary
                              </button>
                              ), including <span className="font-mono">.gay</span> Rights
                              Protections Policy and <span className="font-mono">.li</span>{' '}
                              anti-abuse rules.
                            </>
                          )}
                        </span>
                      </label>
                    )}

                    {mailActivationError && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300"
                      >
                        {mailActivationError}
                      </div>
                    )}
                  </>
                )}

                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 pt-1">
                  <button
                    type="button"
                    disabled={!canActivate}
                    onClick={() => void onActivateMail(legalAccepted || session.vzMailActivated)}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isActivatingMail ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Mail className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">
                      {isActivatingMail
                        ? lang === 'id'
                          ? 'Mengaktifkan VZ Mail...'
                          : 'Activating VZ Mail...'
                        : session.vzMailActivated
                          ? lang === 'id'
                            ? `Buka Kotak Masuk ${reservedAddress}`
                            : `Open ${reservedAddress} Inbox`
                          : lang === 'id'
                            ? `Aktifkan VZ Mail (${reservedAddress})`
                            : `Activate VZ Mail (${reservedAddress})`}
                    </span>
                    {!isActivatingMail && <ArrowRight className="w-4 h-4 shrink-0" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectHost('links.vz.gay')}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#1B202B] hover:bg-slate-200 dark:hover:bg-[#232936] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span className="truncate">
                      {lang === 'id'
                        ? `Buka VZ Links (${user}.${domain})`
                        : `Explore VZ Links (${user}.${domain})`}
                    </span>
                  </button>

                  <a
                    href="https://myaccount.vz.gay"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{lang === 'id' ? 'Kelola Akun VZ' : 'Manage VZ Account'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {lang === 'id'
                    ? 'Masuk dengan Akun VZ (accounts.vz.gay). Alamat @imy.li Anda otomatis dicadangkan dan hanya aktif jika Anda menyetujuinya.'
                    : 'Sign in with your Akun VZ (accounts.vz.gay). Your @imy.li address is reserved automatically and only activates when you opt in.'}
                </p>
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={onLoginWithAuth0}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>
                      {lang === 'id'
                        ? 'Masuk dengan Akun VZ'
                        : 'Sign In with Akun VZ'}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectHost('links.vz.gay')}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#1B202B] rounded-lg hover:bg-slate-200 dark:hover:bg-[#232936] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {lang === 'id'
                      ? 'Buka links.vz.gay'
                      : 'Open links.vz.gay'}
                  </button>
                </div>
                <InAppSsoNotice lang={lang} />
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Gmail-Style + and . Canonical Alias Simulator */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              <span>Canonical Resolver</span>
              <span aria-hidden="true"> · </span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {lang === 'id'
                  ? 'Alias + & . (Fasilitas Gratis)'
                  : '+ & . Aliases (100% Free)'}
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              {lang === 'id'
                ? 'Uji Resolusi Alias Email (+ & .) Otomatis — Gratis'
                : 'Test Free Automatic (+ & .) Email Alias Resolution'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {lang === 'id'
                ? `Fasilitas gratis untuk setiap Akun VZ: 1 kotak surat utama (${user}@${domain}) sudah mencakup variasi tanda titik (.) dan subaddressing (+) tak terbatas ke kotak masuk yang sama.`
                : `Included free with every Akun VZ: 1 primary mailbox (${user}@${domain}) with unlimited dot (.) variations and plus (+) subaddresses routed to the same inbox.`}
            </p>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {lang === 'id'
                ? 'Ketik variasi alamat tujuan:'
                : 'Type any recipient alias variation:'}
            </label>
            <input
              type="text"
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              className="w-full px-3.5 py-2 text-xs sm:text-sm font-mono bg-[#FAFAFA] dark:bg-[#0B0D11] border border-slate-300 dark:border-[#2A303D] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
            />

            <div className="p-4 rounded-lg bg-[#FAFAFA] dark:bg-[#0B0D11] border border-slate-200 dark:border-[#232732] space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-500 shrink-0">Canonical Inbox:</span>
                <span className="font-semibold text-blue-600 dark:text-blue-400 truncate">
                  {resolved.canonicalEmail}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-500 shrink-0">Plus Filter Tag:</span>
                <span className="text-slate-800 dark:text-slate-200 truncate">
                  {resolved.plusTag ? `+${resolved.plusTag}` : 'none (primary)'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-500 shrink-0">Dots Stripped:</span>
                <span className="text-slate-800 dark:text-slate-200 truncate">
                  {resolved.dotCount} dot(s) normalized
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-slate-500 shrink-0">Paired Link-in-Bio:</span>
                <span className="text-emerald-600 dark:text-emerald-400 truncate">
                  https://{resolved.pairedBioDomain}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'id'
                  ? 'Klik contoh alias gratis (+ / .) untuk mencoba:'
                  : 'Click a free (+ / .) alias example to test:'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {aliasExamples.map((ex) => (
                  <button
                    key={ex.address}
                    type="button"
                    onClick={() => setTestInput(ex.address)}
                    className="px-2.5 py-1 text-xs font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-[#1B202B] hover:bg-slate-200 dark:hover:bg-[#252C3B] rounded transition-colors cursor-pointer"
                  >
                    {ex.address}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-[#232732] space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
              <span>
                {lang === 'id'
                  ? '1 Mailbox Utama + Alias (+ & .) di Atas:'
                  : '1 Primary Mailbox + (+ & .) Aliases Above:'}
              </span>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                {lang === 'id' ? 'Gratis · Aktif' : 'Free · Active'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
              <span>
                {lang === 'id'
                  ? 'Tambah Mailbox & Alias Tanpa + / . (1 Akun VZ):'
                  : 'Add Extra Mailbox & Custom Alias Without + / . (1 Akun VZ):'}
              </span>
              <span className="font-mono text-amber-600 dark:text-amber-400">
                {lang === 'id'
                  ? 'Coming Soon · Paket Berbayar'
                  : 'Coming Soon · Paid Package'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Feature Proof Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
            <span>01. Local-First</span>
            <HardDrive className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
            {lang === 'id'
              ? 'Penyimpanan Perangkat (Mirip WhatsApp)'
              : 'Device-Local Storage (WhatsApp Model)'}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {lang === 'id'
              ? 'Kotak masuk tidak disimpan permanen di server. Begitu pesan ditarik ke penyimpanan perangkat Anda, salinan antrean sementara langsung dikosongkan.'
              : 'Your inbox is never stored permanently on remote servers. Once pulled to your device storage, the temporary transit queue is immediately purged.'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
            <span>02. Dual Inbox UI</span>
            <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
            {lang === 'id'
              ? 'Gelembung Percakapan & Tabel Klasik'
              : 'Conversational Bubbles & Classic Grid'}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {lang === 'id'
              ? 'Balas email secepat chat dengan tampilan gelembung yang terhubung ke ekosistem vz.gay, atau beralih ke tabel email klasik berdensitas tinggi.'
              : 'Reply to emails as fast chat bubbles across the vz.gay ecosystem, or switch anytime to a high-density classic inbox table.'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
            <span>03. MyVault Portability</span>
            <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
            {lang === 'id'
              ? 'Ekspor & Impor .eml, .mbox, .enc'
              : 'Portable .eml, .mbox & .enc Vaults'}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {lang === 'id'
              ? 'Pindahkan seluruh riwayat email antar perangkat lewat berkas standar .eml/.mbox atau kontainer terenkripsi AES-256-GCM (.enc MyVault).'
              : 'Migrate your email history across devices using standard .eml/.mbox files or password-encrypted .enc MyVault containers.'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
            <span>04. Identitas 1:1</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
            {lang === 'id'
              ? `Terintegrasi ${user}.${domain} & ${domain}/`
              : `Paired with ${user}.${domain} & ${domain}/`}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {lang === 'id'
              ? `Satu identitas Akun VZ menghubungkan mail.vz.gay, links.vz.gay, halaman bio statis ${user}.${domain}, serta pemendek tautan ${domain}/$SLUG.`
              : `One Akun VZ identity connects mail.vz.gay, links.vz.gay, static ${user}.${domain} bio pages, and ${domain}/$SLUG shortlinks.`}
          </p>
        </div>
      </section>

      {/* Active Ecosystem Status & myaccount.vz.gay Table */}
      <section className="bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl p-6 sm:p-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-display">
              {lang === 'id'
                ? 'Status Modul Akun VZ Anda (mail.vz.gay & links.vz.gay)'
                : 'Your Akun VZ Service Status (mail.vz.gay & links.vz.gay)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'id'
                ? 'Setiap layanan bersifat opt-in dan dapat dikelola dari sini maupun melalui portal terpadu myaccount.vz.gay.'
                : 'Each service is opt-in and can be managed here or through the unified myaccount.vz.gay portal.'}
            </p>
          </div>
          {session.isAuthenticated ? (
            <a
              href="https://myaccount.vz.gay"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#1B202B] hover:bg-slate-200 dark:hover:bg-[#242B3A] rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <span>{lang === 'id' ? 'Kelola Akun VZ' : 'Manage VZ Account'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={onLoginWithAuth0}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'id' ? 'Masuk dengan Akun VZ' : 'Sign In with Akun VZ'}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#232732] text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Layanan / Service</th>
                <th className="py-2.5 px-4 font-medium">Domain &amp; Identitas</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 pl-4 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#232732] font-mono text-xs">
              <tr className="h-11">
                <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 dark:text-white">
                  VZ Mail (mail.vz.gay)
                </td>
                <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                  {reservedAddress} (+ / . aliases)
                </td>
                <td className="py-2.5 px-4">
                  {session.vzMailActivated ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{lang === 'id' ? 'Aktif' : 'Active'}</span>
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400">
                      {lang === 'id'
                        ? 'Dicadangkan (Belum Aktif)'
                        : 'Reserved (Inactive)'}
                    </span>
                  )}
                </td>
                <td className="py-2.5 pl-4 text-right font-sans">
                  <button
                    type="button"
                    disabled={session.isAuthenticated && !canActivate}
                    onClick={() => void onActivateMail(legalAccepted || session.vzMailActivated)}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {session.vzMailActivated
                      ? lang === 'id'
                        ? 'Buka Kotak Masuk'
                        : 'Open Inbox'
                      : lang === 'id'
                        ? 'Aktifkan Sekarang'
                        : 'Activate Now'}
                  </button>
                </td>
              </tr>
              <tr className="h-11">
                <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 dark:text-white">
                  VZ Links (links.vz.gay)
                </td>
                <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                  {user}.{domain} &amp; {domain}/$SLUG
                </td>
                <td className="py-2.5 px-4">
                  {session.linksActivated ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{lang === 'id' ? 'Aktif' : 'Active'}</span>
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      {lang === 'id' ? 'Tersedia (Opt-In)' : 'Available (Opt-In)'}
                    </span>
                  )}
                </td>
                <td className="py-2.5 pl-4 text-right font-sans">
                  <button
                    type="button"
                    onClick={() => onSelectHost('links.vz.gay')}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {lang === 'id' ? 'Buka links.vz.gay' : 'Open links.vz.gay'}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
