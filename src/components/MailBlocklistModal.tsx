import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Loader2,
  Mail,
  Plus,
  ShieldBan,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/apiAuthClient';
import { useModalBackHandler, useVisualViewportHeight } from '../hooks/useModalBackHandler';
import {
  REPORT_CATEGORY_LABELS,
  extractDomainFromEmailOrHost,
  type AbuseReportCategory,
  type BlockMatchType,
  type MailBlockRule,
} from '../utils/blockReportModel';

export interface BlockPrefillContext {
  senderEmail: string;
  senderName?: string;
  subject?: string;
  messageId?: string;
}

interface MailBlocklistModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string;
  rules: MailBlockRule[];
  isLoadingRules: boolean;
  prefill?: BlockPrefillContext | null;
  onRuleAdded: (
    rule: MailBlockRule,
    options: {
      moveOldToTrash: boolean;
      reported?: boolean;
    }
  ) => void;
  onRuleRemoved: (ruleId: string, removedRule: MailBlockRule) => void;
  onRefreshRules: () => void;
}

const REPORT_CATEGORIES: AbuseReportCategory[] = [
  'spam',
  'phishing',
  'malware',
  'scam',
  'harassment',
  'illegal_content',
  'other',
];

export const MailBlocklistModal: React.FC<MailBlocklistModalProps> = ({
  isOpen,
  onClose,
  username,
  rules,
  isLoadingRules,
  prefill,
  onRuleAdded,
  onRuleRemoved,
  onRefreshRules,
}) => {
  const [matchType, setMatchType] = useState<BlockMatchType>('email');
  const [patternInput, setPatternInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [moveOldToTrash, setMoveOldToTrash] = useState(true);
  const [alsoReport, setAlsoReport] = useState(false);
  const [reportCategory, setReportCategory] = useState<AbuseReportCategory>('spam');
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const prefillEmail = (prefill?.senderEmail || '').trim().toLowerCase();
  const prefillDomain = useMemo(() => extractDomainFromEmailOrHost(prefillEmail), [prefillEmail]);

  useModalBackHandler({
    isOpen,
    onClose,
    disabled: submitting || Boolean(removingId),
    id: 'mail-blocklist-modal',
  });

  const viewportHeight = useVisualViewportHeight(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (prefillEmail) {
      setMatchType('email');
      setPatternInput(prefillEmail);
      setNoteInput('');
      setMoveOldToTrash(true);
      setAlsoReport(false);
      setReportCategory('spam');
    } else {
      setMatchType('email');
      setPatternInput('');
      setNoteInput('');
      setMoveOldToTrash(true);
      setAlsoReport(false);
    }
  }, [isOpen, prefillEmail]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !removingId) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, submitting, removingId]);

  if (!isOpen) return null;

  const handleSelectPrefillMode = (nextType: BlockMatchType) => {
    setMatchType(nextType);
    setErrorMsg(null);
    if (prefillEmail) {
      setPatternInput(nextType === 'domain' && prefillDomain ? prefillDomain : prefillEmail);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const rawPattern = patternInput.trim();
    if (!rawPattern) {
      setErrorMsg(
        matchType === 'domain'
          ? 'Masukkan domain pengirim yang ingin diblokir (contoh: spammer.tld).'
          : 'Masukkan alamat email pengirim yang ingin diblokir.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/mail/blocklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          matchType,
          pattern: rawPattern,
          reason: noteInput.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        rule?: MailBlockRule;
        duplicate?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.rule) {
        setErrorMsg(data?.error || 'Gagal menyimpan aturan blokir.');
        return;
      }

      let reported = false;
      if (alsoReport) {
        const targetToReport =
          prefillEmail || (data.rule.matchType === 'email' ? data.rule.pattern : `abuse@${data.rule.pattern}`);
        try {
          const repRes = await apiFetch('/api/reports', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              service: 'vz_mail',
              targetValue: targetToReport,
              category: reportCategory,
              details: [
                prefill?.subject ? `Subjek: ${prefill.subject}` : '',
                noteInput.trim(),
              ]
                .filter(Boolean)
                .join(' — '),
            }),
          });
          if (repRes.ok) {
            reported = true;
          }
        } catch {
          // Block succeeded even if optional report had a transient error
        }
      }

      onRuleAdded(data.rule, { moveOldToTrash, reported });

      if (prefillEmail) {
        onClose();
        return;
      }

      setPatternInput('');
      setNoteInput('');
      setAlsoReport(false);
      setInfoMsg(
        data.duplicate
          ? 'Aturan blokir tersebut sudah aktif sebelumnya.'
          : `Aturan blokir ${data.rule.matchType === 'domain' ? `@${data.rule.pattern}` : data.rule.pattern} diaktifkan di Edge Worker.`
      );
    } catch {
      setErrorMsg('Koneksi ke server gagal. Periksa internet Anda dan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRule = async (rule: MailBlockRule) => {
    setErrorMsg(null);
    setInfoMsg(null);
    setRemovingId(rule.id);
    try {
      const res = await apiFetch(
        `/api/mail/blocklist/${encodeURIComponent(rule.id)}?username=${encodeURIComponent(username)}`,
        { method: 'DELETE' }
      );
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Gagal menghapus aturan blokir.');
        return;
      }
      onRuleRemoved(rule.id, rule);
      setInfoMsg(
        `Blokir untuk ${rule.matchType === 'domain' ? `@${rule.pattern}` : rule.pattern} telah dicabut.`
      );
    } catch {
      setErrorMsg('Gagal menghubungi server saat mencabut blokir.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !removingId) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mail-blocklist-modal-title"
    >
      <div
        className="w-full sm:max-w-xl bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-[#1E293B] rounded-t-2xl sm:rounded-xl shadow-2xl flex flex-col overflow-hidden"
        style={{
          maxHeight: viewportHeight ? `${Math.max(360, viewportHeight - 24)}px` : '88vh',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
              <ShieldBan className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="mail-blocklist-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-white truncate"
              >
                {prefillEmail ? 'Blokir Pengirim Email' : 'Kelola Daftar Blokir Email'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Pesan baru dari daftar ini ditolak otomatis di Edge Worker (SMTP 550)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting || Boolean(removingId)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors shrink-0"
            aria-label="Tutup modal blokir"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Add / Quick-block form */}
          <form onSubmit={handleAddRule} className="space-y-3.5">
            {prefillEmail ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Pilih cakupan pemblokiran
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectPrefillMode('email')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-lg border text-left transition-colors ${
                      matchType === 'email'
                        ? 'border-rose-500 dark:border-rose-400 bg-rose-50/70 dark:bg-rose-500/10'
                        : 'border-slate-200 dark:border-[#1E293B] hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                      <Mail className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>Alamat Email Ini</span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                      {prefillEmail}
                    </p>
                  </button>

                  {prefillDomain && (
                    <button
                      type="button"
                      onClick={() => handleSelectPrefillMode('domain')}
                      className={`min-h-[44px] px-3 py-2.5 rounded-lg border text-left transition-colors ${
                        matchType === 'domain'
                          ? 'border-rose-500 dark:border-rose-400 bg-rose-50/70 dark:bg-rose-500/10'
                          : 'border-slate-200 dark:border-[#1E293B] hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                        <Globe className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>Seluruh Domain</span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                        @{prefillDomain}
                      </p>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tambah Pengirim atau Domain ke Daftar Blokir
                  </label>
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E293B] p-0.5 bg-slate-50 dark:bg-[#0B0F17]">
                    <button
                      type="button"
                      onClick={() => {
                        setMatchType('email');
                        setErrorMsg(null);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                        matchType === 'email'
                          ? 'bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      Email
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMatchType('domain');
                        setErrorMsg(null);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                        matchType === 'domain'
                          ? 'bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      Domain
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={patternInput}
                    onChange={(e) => setPatternInput(e.target.value)}
                    placeholder={
                      matchType === 'domain'
                        ? 'contoh: promo-spam.tld atau @promo-spam.tld'
                        : 'contoh: spammer@domain.tld'
                    }
                    className="flex-1 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-[#243247] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/40 focus:border-rose-500"
                    disabled={submitting}
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>Blokir</span>
                  </button>
                </div>
              </div>
            )}

            {/* Options */}
            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={moveOldToTrash}
                  onChange={(e) => setMoveOldToTrash(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-rose-600 focus:ring-rose-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Pindahkan semua pesan lama dari pengirim/domain ini di brankas lokal ke folder{' '}
                  <strong className="font-semibold text-slate-900 dark:text-white">Sampah</strong>
                </span>
              </label>

              {prefillEmail && (
                <>
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={alsoReport}
                      onChange={(e) => setAlsoReport(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      Sekaligus laporkan sebagai spam/phishing ke tim moderasi Admin VZ
                    </span>
                  </label>

                  {alsoReport && (
                    <div className="pl-6 space-y-2">
                      <select
                        value={reportCategory}
                        onChange={(e) => setReportCategory(e.target.value as AbuseReportCategory)}
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-[#243247] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                      >
                        {REPORT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {REPORT_CATEGORY_LABELS[cat].id}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        maxLength={200}
                        placeholder="Catatan singkat (opsional)"
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-[#243247] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            {prefillEmail && (
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldBan className="w-4 h-4" />
                  )}
                  <span>
                    {alsoReport ? 'Blokir & Laporkan' : 'Blokir Sekarang'}
                  </span>
                </button>
              </div>
            )}
          </form>

          {/* Active Rules List */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                Daftar Blokir Aktif · {rules.length}
              </p>
              <button
                type="button"
                onClick={onRefreshRules}
                disabled={isLoadingRules}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors"
              >
                {isLoadingRules ? 'Memuat...' : 'Segarkan'}
              </button>
            </div>

            {isLoadingRules && rules.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Memuat daftar blokir...</span>
              </div>
            ) : rules.length === 0 ? (
              <div className="py-6 px-4 rounded-lg border border-dashed border-slate-200 dark:border-[#1E293B] text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Belum ada pengirim atau domain yang diblokir.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-[#1E293B] border border-slate-200 dark:border-[#1E293B] rounded-lg overflow-hidden">
                {rules.map((rule) => {
                  const isDeleting = removingId === rule.id;
                  const formattedDate = new Date(rule.createdAt).toLocaleDateString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  });
                  return (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-[#0B0F17]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          {rule.matchType === 'domain' ? (
                            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span className="text-xs font-mono font-medium text-slate-900 dark:text-white truncate">
                            {rule.matchType === 'domain' ? `@${rule.pattern}` : rule.pattern}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {rule.matchType === 'domain' ? 'Domain' : 'Email'} · {formattedDate}
                          {rule.reason ? ` · ${rule.reason}` : ''}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule)}
                        disabled={isDeleting || submitting}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                      >
                        {isDeleting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>Buka Blokir</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
