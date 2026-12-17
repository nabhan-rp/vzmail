import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Code,
  Code2,
  Copy,
  Eraser,
  Eye,
  FileCode2,
  FileText,
  Heading1,
  Heading2,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Monitor,
  Palette,
  Quote,
  ShieldAlert,
  Smartphone,
  Strikethrough,
  Type,
  Underline,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Language } from '../data/i18n';
import {
  buildSandboxedEmailPreviewDocument,
  estimateEmailPreviewHeightPx,
  htmlToMarkdown,
  htmlToPlainText,
  markdownToEmailHtml,
  plainTextToEmailHtmlFragment,
  sanitizeEmailHtml,
  type EmailEditorMode,
} from '../utils/emailHtmlEngine';
import {
  buildOutboundEmailPayload,
  type MailExternalLink,
  type OutboundEmailFormat,
} from '../utils/mailExternalLinks';
import { sanitizeExternalUrl } from '../utils/mailSecurity';

interface MailRichEditorBodyProps {
  lang: Language;
  editorMode: EmailEditorMode;
  onChangeEditorMode: (mode: EmailEditorMode) => void;
  bodyText: string;
  bodyHtml: string;
  onChangeContent: (next: { bodyText: string; bodyHtml: string }) => void;
  /** Incremented whenever parent externally resets or loads a draft/reply */
  hydrateRevision: number;
  outboundFormat: OutboundEmailFormat;
  externalLinks: MailExternalLink[];
  subject: string;
  fromAddress: string;
  toAddress: string;
  isFullscreen: boolean;
  disabled?: boolean;
}

const TEXT_COLOR_SWATCHES = [
  { id: 'default', labelId: 'Hitam Standar', labelEn: 'Default', hex: '#0f172a' },
  { id: 'blue', labelId: 'Biru', labelEn: 'Blue', hex: '#2563eb' },
  { id: 'emerald', labelId: 'Hijau', labelEn: 'Green', hex: '#059669' },
  { id: 'amber', labelId: 'Kuning Tua', labelEn: 'Amber', hex: '#d97706' },
  { id: 'rose', labelId: 'Merah', labelEn: 'Red', hex: '#dc2626' },
  { id: 'slate', labelId: 'Abu-abu', labelEn: 'Slate', hex: '#64748b' },
] as const;

export function MailRichEditorBody({
  lang,
  editorMode,
  onChangeEditorMode,
  bodyText,
  bodyHtml,
  onChangeContent,
  hydrateRevision,
  outboundFormat,
  externalLinks,
  subject,
  fromAddress,
  toAddress,
  isFullscreen,
  disabled = false,
}: MailRichEditorBodyProps) {
  const editableRef = useRef<HTMLDivElement | null>(null);
  const markdownRef = useRef<HTMLTextAreaElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [markdownDraft, setMarkdownDraft] = useState<string>('');
  const [rawHtmlDraft, setRawHtmlDraft] = useState<string>(bodyHtml);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [showFinalCodeInPreview, setShowFinalCodeInPreview] = useState(false);
  const [copiedFinalHtml, setCopiedFinalHtml] = useState(false);

  // Inline popovers inside Rich Text toolbar (zero window.prompt!)
  const [activeToolDialog, setActiveToolDialog] = useState<'none' | 'link' | 'image' | 'color'>('none');
  const [toolUrl, setToolUrl] = useState('');
  const [toolLabel, setToolLabel] = useState('');
  const [toolError, setToolError] = useState<string | null>(null);

  const lastHydratedKeyRef = useRef<string>('');

  // Hydrate contentEditable / drafts when switching tabs or loading a draft/prefill
  useEffect(() => {
    const key = `${hydrateRevision}:${editorMode}`;
    if (lastHydratedKeyRef.current === key) return;
    lastHydratedKeyRef.current = key;

    const initialHtml =
      bodyHtml.trim() || (bodyText.trim() ? plainTextToEmailHtmlFragment(bodyText) : '');

    if (editorMode === 'richtext') {
      if (editableRef.current) {
        editableRef.current.innerHTML = sanitizeEmailHtml(initialHtml).html;
      }
    } else if (editorMode === 'markdown') {
      setMarkdownDraft(initialHtml ? htmlToMarkdown(initialHtml) : bodyText);
    } else if (editorMode === 'html') {
      setRawHtmlDraft(initialHtml);
    }
  }, [editorMode, hydrateRevision, bodyHtml, bodyText]);

  const sanitizationAudit = useMemo(() => {
    if (editorMode === 'html') {
      return sanitizeEmailHtml(rawHtmlDraft);
    }
    return sanitizeEmailHtml(bodyHtml);
  }, [editorMode, rawHtmlDraft, bodyHtml]);

  const finalOutboundPreview = useMemo(() => {
    const activeHtml =
      editorMode === 'html'
        ? sanitizationAudit.html
        : editorMode === 'markdown'
          ? markdownToEmailHtml(markdownDraft)
          : bodyHtml;
    const activeText =
      bodyText.trim() || (activeHtml ? htmlToPlainText(activeHtml) : '');
    return buildOutboundEmailPayload(
      activeText,
      externalLinks,
      outboundFormat,
      activeHtml || undefined
    );
  }, [
    editorMode,
    sanitizationAudit.html,
    markdownDraft,
    bodyHtml,
    bodyText,
    externalLinks,
    outboundFormat,
  ]);

  const previewSrcDoc = useMemo(() => {
    if (finalOutboundPreview.format === 'plain_text') {
      return buildSandboxedEmailPreviewDocument('', {
        isPlainTextOnly: true,
        plainTextFallback:
          finalOutboundPreview.textContent ||
          (lang === 'id' ? '(Pesan masih kosong)' : '(Message is empty)'),
      });
    }
    return buildSandboxedEmailPreviewDocument(
      finalOutboundPreview.htmlContent ||
        `<p style="color:#64748b;">${lang === 'id' ? '(Pesan masih kosong)' : '(Message is empty)'}</p>`
    );
  }, [finalOutboundPreview, lang]);

  const previewHeightPx = useMemo(() => {
    const raw =
      finalOutboundPreview.format === 'plain_text'
        ? finalOutboundPreview.textContent
        : finalOutboundPreview.htmlContent || '';
    return estimateEmailPreviewHeightPx(raw, {
      min: isFullscreen ? 320 : 210,
      max: isFullscreen ? 520 : 360,
      isPlainText: finalOutboundPreview.format === 'plain_text',
    });
  }, [finalOutboundPreview, isFullscreen]);

  const saveSelectionRange = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editableRef.current) return;
    const range = sel.getRangeAt(0);
    if (editableRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelectionRange = () => {
    if (!editableRef.current) return;
    editableRef.current.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const syncFromEditableDom = () => {
    if (!editableRef.current) return;
    const raw = editableRef.current.innerHTML;
    const { html } = sanitizeEmailHtml(raw);
    const plain = htmlToPlainText(html);
    setRawHtmlDraft(html);
    onChangeContent({
      bodyText: plain,
      bodyHtml: html,
    });
  };

  const execRichCommand = (command: string, value?: string) => {
    if (disabled || !editableRef.current) return;
    restoreSelectionRange();
    try {
      document.execCommand(command, false, value);
    } catch {
      // ignore unsupported command in restricted environments
    }
    syncFromEditableDom();
  };

  const handleEditablePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const pastedHtml = e.clipboardData.getData('text/html');
    const pastedText = e.clipboardData.getData('text/plain');
    const safeInsert = pastedHtml
      ? sanitizeEmailHtml(pastedHtml).html
      : plainTextToEmailHtmlFragment(pastedText);
    try {
      document.execCommand('insertHTML', false, safeInsert);
    } catch {
      if (editableRef.current) {
        editableRef.current.innerHTML = sanitizeEmailHtml(
          `${editableRef.current.innerHTML}${safeInsert}`
        ).html;
      }
    }
    syncFromEditableDom();
  };

  const handleInsertInlineTool = () => {
    setToolError(null);
    const trimmedUrl = toolUrl.trim();
    if (!trimmedUrl) {
      setToolError(
        lang === 'id' ? 'Masukkan URL https:// yang valid.' : 'Enter a valid https:// URL.'
      );
      return;
    }
    const safeUrl = sanitizeExternalUrl(trimmedUrl, {
      allowMailto: activeToolDialog === 'link',
      blockPrivateHosts: true,
    });
    if (!safeUrl) {
      setToolError(
        lang === 'id'
          ? 'URL tidak diizinkan. Gunakan alamat https:// publik.'
          : 'URL not allowed. Use a public https:// address.'
      );
      return;
    }

    restoreSelectionRange();
    if (activeToolDialog === 'link') {
      const label = (toolLabel.trim() || safeUrl)
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const linkHtml = `<a href="${safeUrl.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;">${label}</a>&nbsp;`;
      document.execCommand('insertHTML', false, linkHtml);
    } else if (activeToolDialog === 'image') {
      const alt = (toolLabel.trim() || 'Gambar').replace(/"/g, '&quot;');
      const imgHtml = `<p style="margin:8px 0;"><img src="${safeUrl.replace(/"/g, '&quot;')}" alt="${alt}" style="max-width:100%;height:auto;border-radius:6px;display:block;" /></p>`;
      document.execCommand('insertHTML', false, imgHtml);
    }
    syncFromEditableDom();
    setToolUrl('');
    setToolLabel('');
    setActiveToolDialog('none');
  };

  const insertMarkdownSnippet = (before: string, after = '', placeholder = '') => {
    if (disabled || !markdownRef.current) return;
    const el = markdownRef.current;
    const start = el.selectionStart ?? markdownDraft.length;
    const end = el.selectionEnd ?? markdownDraft.length;
    const selected = markdownDraft.slice(start, end) || placeholder;
    const nextMd =
      markdownDraft.slice(0, start) + before + selected + after + markdownDraft.slice(end);
    setMarkdownDraft(nextMd);
    const convertedHtml = markdownToEmailHtml(nextMd);
    setRawHtmlDraft(convertedHtml);
    onChangeContent({
      bodyText: htmlToPlainText(convertedHtml) || nextMd,
      bodyHtml: convertedHtml,
    });
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + before.length + selected.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const handleModeSwitch = (targetMode: EmailEditorMode) => {
    if (targetMode === editorMode) return;
    setActiveToolDialog('none');

    // Flush current mode cleanly before switching
    let currentHtml = bodyHtml;
    let currentPlain = bodyText;

    if (editorMode === 'richtext' && editableRef.current) {
      currentHtml = sanitizeEmailHtml(editableRef.current.innerHTML).html;
      currentPlain = htmlToPlainText(currentHtml);
    } else if (editorMode === 'markdown') {
      currentHtml = markdownToEmailHtml(markdownDraft);
      currentPlain = htmlToPlainText(currentHtml) || markdownDraft.trim();
    } else if (editorMode === 'html') {
      currentHtml = sanitizeEmailHtml(rawHtmlDraft).html;
      currentPlain = htmlToPlainText(currentHtml);
    }

    onChangeContent({ bodyText: currentPlain, bodyHtml: currentHtml });
    setRawHtmlDraft(currentHtml);
    if (targetMode === 'markdown') {
      setMarkdownDraft(currentHtml ? htmlToMarkdown(currentHtml) : currentPlain);
    }
    onChangeEditorMode(targetMode);
  };

  const handleCopyFinalHtml = async () => {
    const code =
      finalOutboundPreview.format === 'plain_text'
        ? finalOutboundPreview.textContent
        : finalOutboundPreview.htmlContent || '';
    try {
      await navigator.clipboard.writeText(code);
      setCopiedFinalHtml(true);
      setTimeout(() => setCopiedFinalHtml(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const htmlLineCount = rawHtmlDraft ? rawHtmlDraft.split('\n').length : 1;

  return (
    <div className="space-y-2">
      {/* Editor Mode Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label={lang === 'id' ? 'Mode Penulisan Email' : 'Email Authoring Mode'}
          className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0D11] border border-slate-200 dark:border-[#232732]"
        >
          {(
            [
              {
                id: 'richtext',
                labelId: 'Rich Text',
                labelEn: 'Rich Text',
                icon: Type,
              },
              {
                id: 'markdown',
                labelId: 'Markdown',
                labelEn: 'Markdown',
                icon: FileText,
              },
              {
                id: 'html',
                labelId: 'Kode HTML',
                labelEn: 'HTML Code',
                icon: FileCode2,
              },
              {
                id: 'preview',
                labelId: 'Pratinjau',
                labelEn: 'Preview',
                icon: Eye,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = editorMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={disabled}
                onClick={() => handleModeSwitch(tab.id)}
                className={`min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#191E28] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'id' ? tab.labelId : tab.labelEn}</span>
              </button>
            );
          })}
        </div>

        {editorMode === 'html' && (
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {htmlLineCount} {lang === 'id' ? 'baris' : 'lines'} · {rawHtmlDraft.length}{' '}
            {lang === 'id' ? 'kar' : 'chars'}
          </span>
        )}
      </div>

      {/* Gentle reminder when Plain-Text delivery is active while authoring Rich Text / HTML */}
      {outboundFormat === 'plain_text' &&
        (editorMode === 'richtext' || editorMode === 'html') && (
          <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {lang === 'id'
                ? 'Format pengiriman saat ini Plain-Text: gaya visual akan dikirim sebagai teks polos. Pilih HTML Minimalis atau HTML Kartu di bawah untuk mempertahankan format.'
                : 'Current delivery format is Plain-Text: visual styling will be sent as plain text. Select Minimal HTML or Card HTML below to preserve formatting.'}
            </span>
          </div>
        )}

      {/* MODE 1: RICH TEXT (WYSIWYG) */}
      {editorMode === 'richtext' && (
        <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#0B0D11] overflow-hidden focus-within:border-blue-600 transition-colors">
          {/* Compact Rich Text Toolbar */}
          <div
            role="toolbar"
            aria-label={lang === 'id' ? 'Bilah Alat Format Rich Text' : 'Rich Text Formatting Toolbar'}
            className="px-2 py-1.5 bg-[#FAFAFA] dark:bg-[#11151E] border-b border-slate-200 dark:border-[#232732] flex flex-wrap items-center gap-0.5"
          >
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('bold')}
              title={lang === 'id' ? 'Tebal (Ctrl+B)' : 'Bold (Ctrl+B)'}
              aria-label="Bold"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('italic')}
              title={lang === 'id' ? 'Miring (Ctrl+I)' : 'Italic (Ctrl+I)'}
              aria-label="Italic"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('underline')}
              title={lang === 'id' ? 'Garis Bawah (Ctrl+U)' : 'Underline (Ctrl+U)'}
              aria-label="Underline"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('strikeThrough')}
              title={lang === 'id' ? 'Coret' : 'Strikethrough'}
              aria-label="Strikethrough"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-[#262E3F] mx-1" aria-hidden="true" />

            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('formatBlock', 'H2')}
              title={lang === 'id' ? 'Judul Utama' : 'Heading 1'}
              aria-label="Heading 1"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Heading1 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('formatBlock', 'H3')}
              title={lang === 'id' ? 'Subjudul' : 'Heading 2'}
              aria-label="Heading 2"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Heading2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('insertUnorderedList')}
              title={lang === 'id' ? 'Daftar Poin' : 'Bullet List'}
              aria-label="Bullet list"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('insertOrderedList')}
              title={lang === 'id' ? 'Daftar Bernomor' : 'Numbered List'}
              aria-label="Numbered list"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('formatBlock', 'BLOCKQUOTE')}
              title={lang === 'id' ? 'Kutipan' : 'Blockquote'}
              aria-label="Blockquote"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('insertHorizontalRule')}
              title={lang === 'id' ? 'Garis Pemisah' : 'Horizontal Rule'}
              aria-label="Horizontal rule"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-[#262E3F] mx-1" aria-hidden="true" />

            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('justifyLeft')}
              title={lang === 'id' ? 'Rata Kiri' : 'Align Left'}
              aria-label="Align left"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('justifyCenter')}
              title={lang === 'id' ? 'Rata Tengah' : 'Align Center'}
              aria-label="Align center"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('justifyRight')}
              title={lang === 'id' ? 'Rata Kanan' : 'Align Right'}
              aria-label="Align right"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-[#262E3F] mx-1" aria-hidden="true" />

            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelectionRange();
              }}
              onClick={() => {
                setToolError(null);
                setActiveToolDialog(activeToolDialog === 'color' ? 'none' : 'color');
              }}
              title={lang === 'id' ? 'Warna Teks' : 'Text Color'}
              aria-label="Text color"
              className={`w-7 h-7 inline-flex items-center justify-center rounded cursor-pointer ${
                activeToolDialog === 'color'
                  ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534]'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelectionRange();
              }}
              onClick={() => {
                setToolError(null);
                setToolUrl('');
                setToolLabel(window.getSelection()?.toString() || '');
                setActiveToolDialog(activeToolDialog === 'link' ? 'none' : 'link');
              }}
              title={lang === 'id' ? 'Sisipkan Tautan' : 'Insert Link'}
              aria-label="Insert link"
              className={`w-7 h-7 inline-flex items-center justify-center rounded cursor-pointer ${
                activeToolDialog === 'link'
                  ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelectionRange();
              }}
              onClick={() => {
                setToolError(null);
                setToolUrl('');
                setToolLabel('');
                setActiveToolDialog(activeToolDialog === 'image' ? 'none' : 'image');
              }}
              title={lang === 'id' ? 'Sisipkan Gambar (URL)' : 'Insert Image (URL)'}
              aria-label="Insert image"
              className={`w-7 h-7 inline-flex items-center justify-center rounded cursor-pointer ${
                activeToolDialog === 'image'
                  ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534]'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execRichCommand('removeFormat')}
              title={lang === 'id' ? 'Hapus Format' : 'Clear Formatting'}
              aria-label="Clear formatting"
              className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Inline Color Swatch Bar */}
          {activeToolDialog === 'color' && (
            <div className="px-2.5 py-2 bg-slate-50 dark:bg-[#121722] border-b border-slate-200 dark:border-[#232732] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {lang === 'id' ? 'Pilih warna teks:' : 'Text color:'}
                </span>
                {TEXT_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      execRichCommand('foreColor', swatch.hex);
                      setActiveToolDialog('none');
                    }}
                    title={lang === 'id' ? swatch.labelId : swatch.labelEn}
                    className="w-5 h-5 rounded-full border border-slate-300 dark:border-slate-600 cursor-pointer transition-transform hover:scale-110"
                    style={{ backgroundColor: swatch.hex }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setActiveToolDialog('none')}
                className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close color picker"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Inline Insert Link / Image Bar */}
          {(activeToolDialog === 'link' || activeToolDialog === 'image') && (
            <div className="px-2.5 py-2 bg-slate-50 dark:bg-[#121722] border-b border-slate-200 dark:border-[#232732] space-y-1.5 text-xs">
              <div className="flex flex-col sm:flex-row gap-1.5">
                <input
                  type="url"
                  value={toolUrl}
                  onChange={(e) => {
                    setToolUrl(e.target.value);
                    setToolError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleInsertInlineTool();
                    }
                  }}
                  placeholder={
                    activeToolDialog === 'link'
                      ? 'https://contoh.com atau mailto:nama@imy.li'
                      : 'https://i.imgur.com/gambar.png'
                  }
                  className="flex-1 px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-[#282F3E] rounded-md text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
                <input
                  type="text"
                  value={toolLabel}
                  onChange={(e) => setToolLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleInsertInlineTool();
                    }
                  }}
                  placeholder={
                    activeToolDialog === 'link'
                      ? lang === 'id'
                        ? 'Teks tautan (opsional)'
                        : 'Link text (optional)'
                      : lang === 'id'
                        ? 'Keterangan gambar (opsional)'
                        : 'Image alt text (optional)'
                  }
                  className="sm:w-44 px-2 py-1.5 text-xs bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-[#282F3E] rounded-md text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleInsertInlineTool}
                    className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    {lang === 'id' ? 'Sisipkan' : 'Insert'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveToolDialog('none')}
                    className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
                    aria-label="Cancel insert"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {toolError && (
                <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  {toolError}
                </div>
              )}
            </div>
          )}

          {/* WYSIWYG Editable Canvas */}
          <div className="relative">
            {!bodyText.trim() && !bodyHtml.trim() && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-3 right-3 text-xs sm:text-sm text-slate-400 leading-relaxed"
              >
                {lang === 'id'
                  ? 'Tulis isi pesan Anda di sini dengan format Rich Text... Seret lampiran atau beralih ke Markdown / Kode HTML kapan saja.'
                  : 'Write your message here in Rich Text... Drag files or switch to Markdown / HTML Code anytime.'}
              </div>
            )}
            <div
              ref={editableRef}
              id="vz-compose-body"
              role="textbox"
              aria-multiline="true"
              aria-label={lang === 'id' ? 'Isi pesan email' : 'Email message body'}
              contentEditable={!disabled}
              suppressContentEditableWarning
              onInput={syncFromEditableDom}
              onBlur={saveSelectionRange}
              onKeyUp={saveSelectionRange}
              onMouseUp={saveSelectionRange}
              onPaste={handleEditablePaste}
              className={`w-full px-3 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none leading-relaxed overflow-y-auto [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mb-1.5 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:mb-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1.5 [&_blockquote]:border-l-2 [&_blockquote]:border-blue-500 [&_blockquote]:pl-3 [&_blockquote]:my-2 [&_blockquote]:text-slate-600 dark:[&_blockquote]:text-slate-300 [&_a]:text-blue-600 dark:[&_a]:text-blue-400 [&_a]:underline [&_img]:max-w-full [&_img]:rounded-md [&_hr]:my-3 [&_hr]:border-slate-200 dark:[&_hr]:border-slate-700 ${
                isFullscreen ? 'min-h-[300px] max-h-[460px]' : 'min-h-[160px] max-h-[280px]'
              }`}
            />
          </div>
        </div>
      )}

      {/* MODE 2: MARKDOWN (.md) */}
      {editorMode === 'markdown' && (
        <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-[#FAFAFA] dark:bg-[#0B0D11] overflow-hidden focus-within:border-blue-600 transition-colors">
          <div className="px-2 py-1.5 bg-white dark:bg-[#11151E] border-b border-slate-200 dark:border-[#232732] flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-0.5">
              {(
                [
                  { label: 'H2', before: '## ', after: '', ph: 'Judul' },
                  { label: 'B', before: '**', after: '**', ph: 'tebal' },
                  { label: 'I', before: '*', after: '*', ph: 'miring' },
                  { label: 'List', before: '- ', after: '', ph: 'Item daftar' },
                  { label: 'Quote', before: '> ', after: '', ph: 'Kutipan' },
                  { label: 'Code', before: '`', after: '`', ph: 'kode' },
                  { label: 'Link', before: '[', after: '](https://)', ph: 'Tautan' },
                ] as const
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={disabled}
                  onClick={() => insertMarkdownSnippet(item.before, item.after, item.ph)}
                  className="px-2 py-1 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#1E2534] rounded cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
              Markdown (.md)
            </span>
          </div>
          <textarea
            ref={markdownRef}
            id="vz-compose-body-md"
            rows={isFullscreen ? 13 : 8}
            disabled={disabled}
            value={markdownDraft}
            onChange={(e) => {
              const nextMd = e.target.value;
              setMarkdownDraft(nextMd);
              const converted = markdownToEmailHtml(nextMd);
              setRawHtmlDraft(converted);
              onChangeContent({
                bodyText: htmlToPlainText(converted) || nextMd,
                bodyHtml: converted,
              });
            }}
            placeholder={
              lang === 'id'
                ? '## Halo,\n\nTulis email dalam format **Markdown (.md)** seperti di VZ Desk:\n- Daftar poin otomatis rapi\n- [Tautan](https://vz.gay) & > kutipan'
                : '## Hello,\n\nWrite your email in **Markdown (.md)** like VZ Desk:\n- Clean bullet lists\n- [Links](https://vz.gay) & > blockquotes'
            }
            className="w-full min-h-[160px] px-3 py-2.5 text-xs font-mono bg-transparent text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none resize-y leading-relaxed"
          />
        </div>
      )}

      {/* MODE 3: HTML SOURCE CODE (WRITE AS CODE) */}
      {editorMode === 'html' && (
        <div className="space-y-1.5">
          <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-[#FAFAFA] dark:bg-[#0B0D11] overflow-hidden focus-within:border-blue-600 transition-colors">
            <div className="px-2.5 py-1.5 bg-white dark:bg-[#11151E] border-b border-slate-200 dark:border-[#232732] flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                <Code2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>
                  {lang === 'id' ? 'Editor Kode HTML Email' : 'Email HTML Source Editor'}
                </span>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleModeSwitch('preview')}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                <span>{lang === 'id' ? 'Lihat Pratinjau' : 'Live Preview'}</span>
              </button>
            </div>
            <textarea
              id="vz-compose-body-html"
              rows={isFullscreen ? 13 : 8}
              disabled={disabled}
              spellCheck={false}
              value={rawHtmlDraft}
              onChange={(e) => {
                const nextRaw = e.target.value;
                setRawHtmlDraft(nextRaw);
                const { html } = sanitizeEmailHtml(nextRaw);
                onChangeContent({
                  bodyText: htmlToPlainText(html),
                  bodyHtml: html,
                });
              }}
              placeholder={
                lang === 'id'
                  ? '<p>Halo <strong>Tim</strong>,</p>\n<p>Tulis kode HTML email Anda di sini...</p>'
                  : '<p>Hi <strong>Team</strong>,</p>\n<p>Write your email HTML markup here...</p>'
              }
              className="w-full min-h-[160px] px-3 py-2.5 text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none resize-y leading-relaxed"
            />
          </div>

          {sanitizationAudit.strippedDangerous && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                {lang === 'id'
                  ? 'Elemen atau atribut berisiko (skrip, iframe, atau tautan tidak aman) otomatis dibersihkan saat pratinjau dan pengiriman.'
                  : 'Unsafe elements or attributes (scripts, iframes, or unsafe URLs) are automatically cleaned during preview and delivery.'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* MODE 4: LIVE PREVIEW + FINAL CODE INSPECTOR */}
      {editorMode === 'preview' && (
        <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0D1017] overflow-hidden">
          {/* Preview Controls Header */}
          <div className="px-3 py-2 bg-white dark:bg-[#121620] border-b border-slate-200 dark:border-[#232732] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0D11] border border-slate-200 dark:border-[#232732]">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                    previewViewport === 'desktop'
                      ? 'bg-white dark:bg-[#191E28] text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                    previewViewport === 'mobile'
                      ? 'bg-white dark:bg-[#191E28] text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Ponsel' : 'Mobile'}</span>
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 hidden sm:inline">
                {outboundFormat === 'plain_text'
                  ? 'Plain-Text'
                  : outboundFormat === 'rich_card'
                    ? lang === 'id'
                      ? 'HTML Kartu'
                      : 'Card HTML'
                    : lang === 'id'
                      ? 'HTML Minimalis'
                      : 'Minimal HTML'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowFinalCodeInPreview((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                  showFinalCodeInPreview
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                    : 'bg-white dark:bg-[#171C26] border-slate-200 dark:border-[#2A3244] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Code className="w-3 h-3" />
                <span>
                  {showFinalCodeInPreview
                    ? lang === 'id'
                      ? 'Lihat Hasil Visual'
                      : 'Visual Preview'
                    : lang === 'id'
                      ? 'Kode Final'
                      : 'Final Code'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyFinalHtml()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-white dark:bg-[#171C26] border border-slate-200 dark:border-[#2A3244] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {copiedFinalHtml ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-500" />
                    <span>{lang === 'id' ? 'Disalin' : 'Copied'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>{lang === 'id' ? 'Salin' : 'Copy'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Mini Envelope Summary */}
          <div className="px-3 py-1.5 bg-slate-100/80 dark:bg-[#10141D] border-b border-slate-200 dark:border-[#232732] text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="truncate">
              <strong className="text-slate-800 dark:text-slate-100">
                {lang === 'id' ? 'Subjek:' : 'Subject:'}
              </strong>{' '}
              {subject.trim() || (lang === 'id' ? '(Tanpa Subjek)' : '(No Subject)')}
            </span>
            <span className="font-mono truncate text-slate-500 dark:text-slate-400">
              {fromAddress} → {toAddress.trim() || 'penerima@contoh.com'}
            </span>
          </div>

          {/* Isolated Sandboxed Iframe or Final Code Output */}
          {showFinalCodeInPreview ? (
            <pre className="p-3 text-[11px] font-mono text-slate-800 dark:text-slate-200 bg-white dark:bg-[#0B0D11] overflow-auto max-h-[340px] whitespace-pre-wrap break-all leading-relaxed">
              {finalOutboundPreview.format === 'plain_text'
                ? finalOutboundPreview.textContent ||
                  (lang === 'id' ? '(Kosong)' : '(Empty)')
                : finalOutboundPreview.htmlContent ||
                  (lang === 'id' ? '(Kosong)' : '(Empty)')}
            </pre>
          ) : (
            <div className="p-2.5 flex justify-center bg-slate-100/70 dark:bg-[#090B10]">
              <iframe
                title={lang === 'id' ? 'Pratinjau Email VZ Mail' : 'VZ Mail Email Preview'}
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                srcDoc={previewSrcDoc}
                style={{ height: `${previewHeightPx}px` }}
                className={`bg-white rounded-md border border-slate-200 dark:border-[#252C3B] transition-all duration-200 ${
                  previewViewport === 'mobile' ? 'w-[360px] max-w-full' : 'w-full'
                }`}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
