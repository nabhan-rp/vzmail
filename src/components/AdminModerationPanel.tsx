import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Flag,
  Loader2,
  RefreshCw,
  ShieldBan,
} from 'lucide-react';
import type { Language } from '../data/i18n';
import { apiFetch } from '../utils/apiAuthClient';
import {
  REPORT_CATEGORY_LABELS,
  REPORT_SERVICE_LABELS,
  REPORT_STATUS_LABELS,
  type AbuseReportCounts,
  type AbuseReportRecord,
  type AbuseReportService,
  type AbuseReportStatus,
} from '../utils/blockReportModel';

interface AdminModerationPanelProps {
  lang: Language;
}

const STATUS_TABS: Array<{ id: AbuseReportStatus | 'all'; labelId: string; labelEn: string }> = [
  { id: 'all', labelId: 'Semua', labelEn: 'All' },
  { id: 'open', labelId: 'Terbuka', labelEn: 'Open' },
  { id: 'reviewing', labelId: 'Ditinjau', labelEn: 'Reviewing' },
  { id: 'resolved', labelId: 'Selesai', labelEn: 'Resolved' },
  { id: 'dismissed', labelId: 'Ditolak', labelEn: 'Dismissed' },
];

const SERVICE_FILTERS: Array<{ id: AbuseReportService | 'all'; label: string }> = [
  { id: 'all', label: 'Semua Layanan' },
  { id: 'vz_mail', label: 'VZ Mail' },
  { id: 'vz_links_shortlink', label: 'Shortlink imy.li' },
  { id: 'vz_links_bio', label: 'Halaman Bio' },
];

function getStatusTextColor(status: AbuseReportStatus): string {
  switch (status) {
    case 'open':
      return 'text-rose-600 dark:text-rose-400';
    case 'reviewing':
      return 'text-amber-600 dark:text-amber-400';
    case 'resolved':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'dismissed':
      return 'text-slate-500 dark:text-slate-400';
  }
}

export const AdminModerationPanel: React.FC<AdminModerationPanelProps> = ({ lang }) => {
  const [items, setItems] = useState<AbuseReportRecord[]>([]);
  const [counts, setCounts] = useState<AbuseReportCounts>({
    total: 0,
    open: 0,
    reviewing: 0,
    resolved: 0,
    dismissed: 0,
  });
  const [statusFilter, setStatusFilter] = useState<AbuseReportStatus | 'all'>('all');
  const [serviceFilter, setServiceFilter] = useState<AbuseReportService | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (serviceFilter !== 'all') params.set('service', serviceFilter);
      const res = await apiFetch(`/api/admin/reports?${params.toString()}`);
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        items?: AbuseReportRecord[];
        counts?: AbuseReportCounts;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Gagal memuat daftar laporan penyalahgunaan.');
        return;
      }

      setItems(Array.isArray(data.items) ? data.items : []);
      if (data.counts) {
        setCounts(data.counts);
      }
    } catch {
      setErrorMsg('Koneksi ke server gagal saat mengambil laporan moderasi.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, serviceFilter]);

  useEffect(() => {
    void fetchReports();
  }, [fetchReports]);

  const handleModerate = async (
    report: AbuseReportRecord,
    payload: { status?: AbuseReportStatus; action?: 'disable_shortlink' }
  ) => {
    setBusyReportId(report.id);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const noteValue =
        noteDrafts[report.id] !== undefined ? noteDrafts[report.id] : report.adminNote;
      const res = await apiFetch(`/api/admin/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: payload.status,
          action: payload.action,
          adminNote: noteValue,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        report?: AbuseReportRecord;
        shortlinkDisabled?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Gagal memperbarui status laporan.');
        return;
      }

      if (payload.action === 'disable_shortlink') {
        setActionMsg(
          data.shortlinkDisabled
            ? `Shortlink imy.li/s/${report.targetValue} dinonaktifkan & laporan ditandai selesai.`
            : `Shortlink imy.li/s/${report.targetValue} sudah tidak aktif; laporan ditandai selesai.`
        );
      } else if (payload.status) {
        setActionMsg(
          `Laporan ${report.id} diperbarui menjadi ${REPORT_STATUS_LABELS[payload.status].id}.`
        );
      }

      await fetchReports();
    } catch {
      setErrorMsg('Gagal menghubungi server saat menyimpan tindakan moderasi.');
    } finally {
      setBusyReportId(null);
    }
  };

  return (
    <section className="bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-[#232732] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white font-display">
              {lang === 'id'
                ? 'Moderasi Laporan Penyalahgunaan (Block & Report)'
                : 'Abuse Report Moderation (Block & Report)'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="text-rose-600 dark:text-rose-400 font-medium">
              Terbuka: {counts.open}
            </span>
            <span aria-hidden="true"> · </span>
            <span className="text-amber-600 dark:text-amber-400 font-medium">
              Ditinjau: {counts.reviewing}
            </span>
            <span aria-hidden="true"> · </span>
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
              Selesai: {counts.resolved}
            </span>
            <span aria-hidden="true"> · </span>
            <span>Ditolak: {counts.dismissed}</span>
            <span aria-hidden="true"> · </span>
            <span>Total: {counts.total}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchReports()}
          disabled={loading}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-[#1B202B] dark:hover:bg-[#242B3A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{lang === 'id' ? 'Muat Ulang' : 'Refresh'}</span>
        </button>
      </div>

      {/* Filters */}
      <div className="px-6 py-3 border-b border-slate-200 dark:border-[#232732] bg-slate-50/60 dark:bg-[#0D1016] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
                }`}
              >
                {lang === 'id' ? tab.labelId : tab.labelEn}
              </button>
            );
          })}
        </div>

        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value as AbuseReportService | 'all')}
          aria-label="Filter layanan laporan"
          className="min-h-[34px] px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
        >
          {SERVICE_FILTERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div className="mx-6 mt-4 flex items-start gap-2 px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {actionMsg && (
        <div className="mx-6 mt-4 flex items-start gap-2 px-3.5 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* List */}
      {loading && items.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Memuat antrean laporan...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="py-10 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {lang === 'id'
            ? 'Tidak ada laporan penyalahgunaan untuk filter ini.'
            : 'No abuse reports match the current filter.'}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-[#232732]">
          {items.map((item) => {
            const busy = busyReportId === item.id;
            const formattedDate = new Date(item.createdAt).toLocaleString('id-ID', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            });
            const currentNote =
              noteDrafts[item.id] !== undefined ? noteDrafts[item.id] : item.adminNote;

            return (
              <div key={item.id} className="px-6 py-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white break-all">
                        {item.service === 'vz_links_shortlink'
                          ? `imy.li/s/${item.targetValue}`
                          : item.targetValue}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 font-medium">
                        {lang === 'id'
                          ? REPORT_SERVICE_LABELS[item.service].id
                          : REPORT_SERVICE_LABELS[item.service].en}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {REPORT_CATEGORY_LABELS[item.category]?.id || item.category}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className={`font-semibold ${getStatusTextColor(item.status)}`}>
                        {REPORT_STATUS_LABELS[item.status].id}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>Pelapor: {item.reporterUser}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{formattedDate}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{item.id}</span>
                    </p>

                    {item.details && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-[#0B0D11] border border-slate-200 dark:border-[#232732] rounded-md px-3 py-2">
                        {item.details}
                      </p>
                    )}
                  </div>
                </div>

                {/* Admin Note + Moderation Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={currentNote}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    maxLength={400}
                    placeholder="Catatan moderasi admin (opsional)..."
                    disabled={busy}
                    className="flex-1 min-h-[36px] px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#0B0D11] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {item.service === 'vz_links_shortlink' && item.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleModerate(item, {
                            action: 'disable_shortlink',
                            status: 'resolved',
                          })
                        }
                        className="min-h-[36px] px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldBan className="w-3.5 h-3.5" />
                        )}
                        <span>Nonaktifkan Shortlink</span>
                      </button>
                    )}
                    {item.status !== 'reviewing' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleModerate(item, { status: 'reviewing' })}
                        className="min-h-[36px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#232732] text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        Tinjau
                      </button>
                    )}
                    {item.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleModerate(item, { status: 'resolved' })}
                        className="min-h-[36px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#232732] text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        Selesai
                      </button>
                    )}
                    {item.status !== 'dismissed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleModerate(item, { status: 'dismissed' })}
                        className="min-h-[36px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#232732] text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        Tolak
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
