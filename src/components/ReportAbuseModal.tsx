import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Flag,
  Loader2,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/apiAuthClient';
import { useModalBackHandler, useVisualViewportHeight } from '../hooks/useModalBackHandler';
import {
  MAX_REPORT_DETAILS_CHARS,
  REPORT_CATEGORY_LABELS,
  REPORT_SERVICE_LABELS,
  type AbuseReportCategory,
  type AbuseReportService,
} from '../utils/blockReportModel';

interface ReportAbuseModalProps {
  isOpen: boolean;
  onClose: () => void;
  service: AbuseReportService;
  initialTarget?: string;
  targetDisplayLabel?: string;
  targetMeta?: Record<string, string | number | boolean>;
  /** Optional callback for VZ Mail so user can report + block sender in one step. */
  onAlsoBlockSender?: (senderEmail: string) => Promise<void> | void;
  onSubmitted?: (reportId: string, alsoBlocked: boolean) => void;
}

const REPORT_CATEGORIES: AbuseReportCategory[] = [
  'phishing',
  'spam',
  'scam',
  'malware',
  'harassment',
  'illegal_content',
  'other',
];

export const ReportAbuseModal: React.FC<ReportAbuseModalProps> = ({
  isOpen,
  onClose,
  service,
  initialTarget = '',
  targetDisplayLabel,
  targetMeta,
  onAlsoBlockSender,
  onSubmitted,
}) => {
  const [targetValue, setTargetValue] = useState(initialTarget);
  const [category, setCategory] = useState<AbuseReportCategory>(
    service === 'vz_mail' ? 'spam' : 'phishing'
  );
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(Boolean(onAlsoBlockSender));
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const isTargetEditable = service === 'vz_links_shortlink' && !initialTarget.trim();

  useModalBackHandler({
    isOpen,
    onClose,
    disabled: submitting,
    id: 'report-abuse-modal',
  });

  const viewportHeight = useVisualViewportHeight(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    setTargetValue(initialTarget);
    setCategory(service === 'vz_mail' ? 'spam' : 'phishing');
    setDetails('');
    setAlsoBlock(Boolean(onAlsoBlockSender));
    setErrorMsg(null);
    setSubmittedId(null);
  }, [isOpen, initialTarget, service, onAlsoBlockSender]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, submitting]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedTarget = targetValue.trim();
    if (!trimmedTarget) {
      setErrorMsg(
        service === 'vz_links_shortlink'
          ? 'Masukkan URL atau kode tautan pendek imy.li/s/... yang ingin dilaporkan.'
          : 'Target laporan tidak boleh kosong.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const extraContext =
        targetMeta && typeof targetMeta.subject === 'string' && targetMeta.subject
          ? `Subjek: ${targetMeta.subject}`
          : '';
      const combinedDetails = [extraContext, details.trim()]
        .filter(Boolean)
        .join(' — ')
        .slice(0, MAX_REPORT_DETAILS_CHARS);

      const res = await apiFetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service,
          targetValue: trimmedTarget,
          category,
          details: combinedDetails,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        report?: { id: string };
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.report?.id) {
        setErrorMsg(data?.error || 'Gagal mengirim laporan. Silakan coba lagi.');
        return;
      }

      let blockedNow = false;
      if (alsoBlock && onAlsoBlockSender && service === 'vz_mail') {
        try {
          await onAlsoBlockSender(trimmedTarget);
          blockedNow = true;
        } catch {
          // Report still succeeded even if optional block failed
        }
      }

      setSubmittedId(data.report.id);
      onSubmitted?.(data.report.id, blockedNow);
    } catch {
      setErrorMsg('Koneksi ke server gagal. Periksa internet Anda dan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-abuse-modal-title"
    >
      <div
        className="w-full sm:max-w-lg bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-[#1E293B] rounded-t-2xl sm:rounded-xl shadow-2xl flex flex-col overflow-hidden"
        style={{
          maxHeight: viewportHeight ? `${Math.max(360, viewportHeight - 24)}px` : '88vh',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <Flag className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="report-abuse-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-white truncate"
              >
                Laporkan Penyalahgunaan
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {REPORT_SERVICE_LABELS[service].id} · Ditinjau oleh Admin VZ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors shrink-0"
            aria-label="Tutup modal laporan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {submittedId ? (
            <div className="py-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Laporan Berhasil Dikirim
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                  Terima kasih telah membantu menjaga keamanan ekosistem VZ. Laporan Anda masuk ke
                  antrean moderasi Admin.
                </p>
              </div>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                ID Laporan: {submittedId}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 transition-opacity"
                >
                  Selesai
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Target */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {service === 'vz_mail'
                    ? 'Pengirim yang Dilaporkan'
                    : service === 'vz_links_bio'
                      ? 'Halaman Bio yang Dilaporkan'
                      : 'Tautan Pendek imy.li yang Dilaporkan'}
                </label>
                {isTargetEditable ? (
                  <input
                    type="text"
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    placeholder="Contoh: https://imy.li/s/promo123 atau promo123"
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-[#243247] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                    disabled={submitting}
                    required
                  />
                ) : (
                  <div className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono text-slate-800 dark:text-slate-200 break-all">
                    {targetDisplayLabel || targetValue}
                  </div>
                )}
              </div>

              {/* Category */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Kategori Pelanggaran
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {REPORT_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`min-h-[40px] px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors ${
                          active
                            ? 'border-amber-500 dark:border-amber-400 bg-amber-50/70 dark:bg-amber-500/10 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        {REPORT_CATEGORY_LABELS[cat].id}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Details */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Keterangan Tambahan (Opsional)
                  </label>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {details.length} / {MAX_REPORT_DETAILS_CHARS}
                  </span>
                </div>
                <textarea
                  value={details}
                  onChange={(e) => setDetails(e.target.value.slice(0, MAX_REPORT_DETAILS_CHARS))}
                  rows={3}
                  placeholder="Jelaskan secara singkat indikasi spam, penipuan, atau tautan berbahaya..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-[#243247] bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 resize-none"
                  disabled={submitting}
                />
              </div>

              {/* Optional simultaneous block for VZ Mail */}
              {service === 'vz_mail' && onAlsoBlockSender && (
                <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={alsoBlock}
                    onChange={(e) => setAlsoBlock(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-rose-600 focus:ring-rose-500"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    Sekaligus blokir pengirim ini di Edge Worker dan pindahkan pesan lama ke{' '}
                    <strong className="font-semibold text-slate-900 dark:text-white">Sampah</strong>
                  </span>
                </label>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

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
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Flag className="w-4 h-4" />
                  )}
                  <span>Kirim Laporan</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
