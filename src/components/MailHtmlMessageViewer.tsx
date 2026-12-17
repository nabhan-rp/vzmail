import { Check, Code2, Copy, Eye, FileText, Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Language } from '../data/i18n';
import {
  buildSandboxedEmailPreviewDocument,
  estimateEmailPreviewHeightPx,
  sanitizeEmailHtml,
} from '../utils/emailHtmlEngine';

type MessageRenderTab = 'html' | 'plain' | 'code';

interface MailHtmlMessageViewerProps {
  messageId: string;
  bodyText: string;
  bodyHtml?: string;
  lang: Language;
  /** True when rendered inside a blue outbound chat bubble */
  invertedBubble?: boolean;
  /** Compact sizing for chat bubble vs full reading pane */
  compact?: boolean;
}

export function MailHtmlMessageViewer({
  messageId,
  bodyText,
  bodyHtml,
  lang,
  invertedBubble = false,
  compact = false,
}: MailHtmlMessageViewerProps) {
  const sanitizedHtml = useMemo(
    () => (bodyHtml ? sanitizeEmailHtml(bodyHtml).html : ''),
    [bodyHtml]
  );
  const hasHtml = Boolean(sanitizedHtml);

  const [activeTab, setActiveTab] = useState<MessageRenderTab>(hasHtml ? 'html' : 'plain');
  const [expanded, setExpanded] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Reset tab & expansion cleanly whenever switching to another message
  useEffect(() => {
    setActiveTab(hasHtml ? 'html' : 'plain');
    setExpanded(false);
    setCopiedCode(false);
  }, [messageId, hasHtml]);

  const srcDoc = useMemo(
    () => (hasHtml ? buildSandboxedEmailPreviewDocument(sanitizedHtml) : ''),
    [hasHtml, sanitizedHtml]
  );

  const estimatedHeightPx = useMemo(() => {
    if (!hasHtml) return 180;
    return estimateEmailPreviewHeightPx(sanitizedHtml, {
      min: compact ? 150 : 200,
      max: expanded ? 920 : compact ? 360 : 540,
    });
  }, [hasHtml, sanitizedHtml, compact, expanded]);

  // Pure plain-text email: render directly without extra tab chrome
  if (!hasHtml) {
    return (
      <div
        className={
          compact
            ? 'text-xs sm:text-sm whitespace-pre-line leading-relaxed'
            : 'text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed max-w-[70ch]'
        }
      >
        {bodyText}
      </div>
    );
  }

  const handleCopyHtmlCode = async () => {
    try {
      await navigator.clipboard.writeText(bodyHtml || sanitizedHtml);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5 max-w-3xl'}>
      {/* Compact View Mode Toggle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label={lang === 'id' ? 'Mode Tampilan Pesan' : 'Message Display Mode'}
          className={`inline-flex items-center gap-0.5 p-0.5 rounded-lg border ${
            invertedBubble
              ? 'bg-blue-700/70 border-blue-400/35'
              : 'bg-slate-100 dark:bg-[#0D1017] border-slate-200 dark:border-[#252C3B]'
          }`}
        >
          {(
            [
              {
                id: 'html',
                labelId: 'Tampilan HTML',
                labelEn: 'HTML View',
                icon: Eye,
              },
              {
                id: 'plain',
                labelId: 'Teks Polos',
                labelEn: 'Plain Text',
                icon: FileText,
              },
              {
                id: 'code',
                labelId: 'Kode HTML',
                labelEn: 'HTML Code',
                icon: Code2,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[28px] inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? invertedBubble
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'bg-white dark:bg-[#191E28] text-blue-600 dark:text-blue-400 shadow-xs'
                    : invertedBubble
                      ? 'text-blue-100 hover:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{lang === 'id' ? tab.labelId : tab.labelEn}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {activeTab === 'html' && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                invertedBubble
                  ? 'bg-blue-700/70 border-blue-400/35 text-blue-50 hover:bg-blue-700'
                  : 'bg-white dark:bg-[#161B25] border-slate-200 dark:border-[#283042] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {expanded ? (
                <>
                  <Minimize2 className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Ringkas' : 'Compact'}</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Perluas' : 'Expand'}</span>
                </>
              )}
            </button>
          )}

          {activeTab === 'code' && (
            <button
              type="button"
              onClick={() => void handleCopyHtmlCode()}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                invertedBubble
                  ? 'bg-blue-700/70 border-blue-400/35 text-blue-50 hover:bg-blue-700'
                  : 'bg-white dark:bg-[#161B25] border-slate-200 dark:border-[#283042] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {copiedCode ? (
                <>
                  <Check className="w-3 h-3 text-emerald-500" />
                  <span>{lang === 'id' ? 'Disalin' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Salin Kode' : 'Copy Code'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: ISOLATED SANDBOXED HTML PREVIEW */}
      {activeTab === 'html' && (
        <div
          className={`rounded-lg overflow-hidden border ${
            invertedBubble
              ? 'border-blue-400/40 bg-white'
              : 'border-slate-200 dark:border-[#262D3D] bg-white'
          }`}
        >
          <iframe
            title={lang === 'id' ? 'Pratinjau Email HTML' : 'HTML Email Preview'}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
            style={{ height: `${estimatedHeightPx}px` }}
            className="w-full block bg-white transition-[height] duration-200"
          />
        </div>
      )}

      {/* TAB 2: PLAIN TEXT FALLBACK */}
      {activeTab === 'plain' && (
        <div
          className={
            compact
              ? 'text-xs sm:text-sm whitespace-pre-line leading-relaxed'
              : 'p-3.5 rounded-lg bg-white dark:bg-[#121620] border border-slate-200 dark:border-[#252C3B] text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed max-w-[70ch]'
          }
        >
          {bodyText}
        </div>
      )}

      {/* TAB 3: HTML SOURCE CODE VIEWER */}
      {activeTab === 'code' && (
        <div
          className={`rounded-lg border overflow-hidden ${
            invertedBubble
              ? 'border-blue-400/40 bg-slate-950/90 text-slate-100'
              : 'border-slate-200 dark:border-[#252C3B] bg-[#FAFAFA] dark:bg-[#0B0D11] text-slate-800 dark:text-slate-200'
          }`}
        >
          <pre className="p-3 text-[11px] font-mono overflow-auto max-h-[380px] whitespace-pre-wrap break-all leading-relaxed">
            {bodyHtml || sanitizedHtml}
          </pre>
        </div>
      )}
    </div>
  );
}
