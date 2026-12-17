/**
 * Pure, zero-DOM-dependency email HTML sanitizer, Markdown <-> HTML <-> Plain-Text
 * converter, and isolated preview document builder.
 *
 * Runs identically across Browser SPA, Cloudflare Workers, and Node/Express.
 */

import { escapeHtml, sanitizeExternalUrl } from './mailSecurity.ts';

export type EmailEditorMode = 'richtext' | 'markdown' | 'html' | 'preview';

export interface SanitizeEmailHtmlResult {
  html: string;
  strippedDangerous: boolean;
}

const MAX_CUSTOM_HTML_CHARS = 300_000;

const ALLOWED_TAGS = new Set<string>([
  'p',
  'br',
  'div',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'hr',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'figure',
  'figcaption',
]);

const VOID_TAGS = new Set<string>(['br', 'hr', 'img']);

const DROP_WITH_CONTENT_TAGS = new Set<string>([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'form',
  'template',
  'noscript',
  'head',
  'title',
  'textarea',
  'select',
  'button',
]);

const DANGEROUS_TAG_NAMES = new Set<string>([
  ...DROP_WITH_CONTENT_TAGS,
  'input',
  'meta',
  'link',
  'base',
  'frame',
  'frameset',
]);

const ALLOWED_CSS_PROPERTIES = new Set<string>([
  'color',
  'background-color',
  'background',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-align',
  'line-height',
  'letter-spacing',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'padding',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'border',
  'border-top',
  'border-bottom',
  'border-left',
  'border-right',
  'border-color',
  'border-radius',
  'border-collapse',
  'width',
  'max-width',
  'height',
  'max-height',
  'display',
  'vertical-align',
  'white-space',
  'word-break',
  'overflow-wrap',
  'list-style-type',
  'overflow',
]);

const SAFE_DISPLAY_VALUES = new Set<string>([
  'block',
  'inline',
  'inline-block',
  'table',
  'table-cell',
  'table-row',
  'list-item',
]);

const SAFE_ALIGN_VALUES = new Set<string>(['left', 'center', 'right', 'justify']);
const SAFE_VALIGN_VALUES = new Set<string>(['top', 'middle', 'bottom', 'baseline']);
const SAFE_DIR_VALUES = new Set<string>(['ltr', 'rtl', 'auto']);

const CSS_DANGEROUS_RE =
  /(?:url\s*\(|expression\s*\(|javascript:|vbscript:|data:|@import|behavior\s*:|-moz-binding|\\[0-9a-f]{1,6})/i;

const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"')]+/gi;

export function decodeBasicHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&middot;/gi, '·')
    .replace(/&rarr;/gi, '→')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code < 9 || code > 0x10ffff) return '';
      return String.fromCodePoint(code);
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 9 || code > 0x10ffff) return '';
      return String.fromCodePoint(code);
    });
}

function sanitizeColorToken(raw: string): string | null {
  const clean = raw.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(clean)) return clean;
  if (/^[a-z]{3,20}$/i.test(clean)) return clean.toLowerCase();
  if (
    /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(
      clean
    )
  ) {
    return clean;
  }
  return null;
}

function sanitizeInlineStyle(rawStyle: string): {
  style: string;
  strippedDangerous: boolean;
} {
  let strippedDangerous = false;
  const decoded = decodeBasicHtmlEntities(rawStyle)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (!decoded) return { style: '', strippedDangerous: false };

  const safeDecls: string[] = [];
  for (const part of decoded.split(';')) {
    const colonIdx = part.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;

    if (CSS_DANGEROUS_RE.test(val) || CSS_DANGEROUS_RE.test(prop)) {
      strippedDangerous = true;
      continue;
    }
    if (!ALLOWED_CSS_PROPERTIES.has(prop)) {
      continue;
    }

    // Disallow quotes/control chars or excessive length
    const cleanVal = val.replace(/[\u0000-\u001F\u007F<>]/g, '').slice(0, 140);
    if (!cleanVal) continue;

    if (prop === 'display') {
      if (!SAFE_DISPLAY_VALUES.has(cleanVal.toLowerCase())) continue;
    }
    if (prop === 'overflow' && cleanVal.toLowerCase() !== 'hidden' && cleanVal.toLowerCase() !== 'auto') {
      continue;
    }
    if (prop === 'background') {
      // Only allow plain color shorthand on background, never url(...)
      const colorOnly = sanitizeColorToken(cleanVal);
      if (!colorOnly) continue;
      safeDecls.push(`background-color:${colorOnly}`);
      continue;
    }

    safeDecls.push(`${prop}:${cleanVal}`);
  }

  return { style: safeDecls.join(';'), strippedDangerous };
}

interface ParsedAttr {
  name: string;
  value: string;
}

function parseHtmlAttributes(rawAttrStr: string): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  const attrRe =
    /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(rawAttrStr)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.push({ name, value });
  }
  return attrs;
}

function sanitizeTagAttributes(
  tag: string,
  rawAttrStr: string
): { attrsHtml: string; strippedDangerous: boolean } {
  let strippedDangerous = false;
  const attrs = parseHtmlAttributes(rawAttrStr);
  const out: string[] = [];
  let hasHref = false;
  let hasTarget = false;
  let hasRel = false;

  for (const attr of attrs) {
    const { name, value } = attr;
    if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
      strippedDangerous = true;
      continue;
    }
    if (name === 'style') {
      const res = sanitizeInlineStyle(value);
      if (res.strippedDangerous) strippedDangerous = true;
      if (res.style) {
        out.push(`style="${escapeHtml(res.style)}"`);
      }
      continue;
    }
    if (name === 'align') {
      const lower = value.trim().toLowerCase();
      if (SAFE_ALIGN_VALUES.has(lower)) {
        out.push(`align="${lower}"`);
      }
      continue;
    }
    if (name === 'dir') {
      const lower = value.trim().toLowerCase();
      if (SAFE_DIR_VALUES.has(lower)) {
        out.push(`dir="${lower}"`);
      }
      continue;
    }
    if (name === 'title') {
      const clean = decodeBasicHtmlEntities(value)
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 160);
      if (clean) out.push(`title="${escapeHtml(clean)}"`);
      continue;
    }

    if (tag === 'a') {
      if (name === 'href') {
        const decodedHref = decodeBasicHtmlEntities(value).trim();
        if (/^(?:javascript|vbscript|data):/i.test(decodedHref)) {
          strippedDangerous = true;
          continue;
        }
        const safeHref = sanitizeExternalUrl(decodedHref, {
          allowMailto: true,
          blockPrivateHosts: true,
        });
        if (safeHref) {
          out.push(`href="${escapeHtml(safeHref)}"`);
          hasHref = true;
        } else if (decodedHref) {
          strippedDangerous = true;
        }
      } else if (name === 'target') {
        hasTarget = true;
      } else if (name === 'rel') {
        hasRel = true;
      }
      continue;
    }

    if (tag === 'img') {
      if (name === 'src') {
        const decodedSrc = decodeBasicHtmlEntities(value).trim();
        if (/^(?:javascript|vbscript|data):/i.test(decodedSrc)) {
          strippedDangerous = true;
          continue;
        }
        const safeSrc = sanitizeExternalUrl(decodedSrc, {
          allowMailto: false,
          blockPrivateHosts: true,
        });
        if (safeSrc) {
          out.push(`src="${escapeHtml(safeSrc)}"`);
        } else if (decodedSrc) {
          strippedDangerous = true;
        }
      } else if (name === 'alt') {
        const cleanAlt = decodeBasicHtmlEntities(value)
          .replace(/[\u0000-\u001F\u007F]/g, '')
          .trim()
          .slice(0, 200);
        out.push(`alt="${escapeHtml(cleanAlt)}"`);
      } else if (name === 'width' || name === 'height') {
        const dim = value.trim();
        if (/^\d{1,4}(?:px|%)?$/.test(dim)) {
          out.push(`${name}="${dim}"`);
        }
      }
      continue;
    }

    if (tag === 'td' || tag === 'th' || tag === 'table') {
      if ((name === 'colspan' || name === 'rowspan') && (tag === 'td' || tag === 'th')) {
        const num = Number.parseInt(value, 10);
        if (Number.isFinite(num) && num >= 1 && num <= 20) {
          out.push(`${name}="${num}"`);
        }
      } else if (name === 'valign' && (tag === 'td' || tag === 'th')) {
        const lower = value.trim().toLowerCase();
        if (SAFE_VALIGN_VALUES.has(lower)) {
          out.push(`valign="${lower}"`);
        }
      } else if (name === 'width' && /^\d{1,4}(?:px|%)?$/.test(value.trim())) {
        out.push(`width="${value.trim()}"`);
      } else if (
        (name === 'cellpadding' || name === 'cellspacing' || name === 'border') &&
        tag === 'table' &&
        /^\d{1,2}$/.test(value.trim())
      ) {
        out.push(`${name}="${value.trim()}"`);
      } else if (name === 'bgcolor') {
        const safeColor = sanitizeColorToken(value);
        if (safeColor) out.push(`bgcolor="${escapeHtml(safeColor)}"`);
      }
      continue;
    }

    if (tag === 'ol') {
      if (name === 'start' && /^\d{1,4}$/.test(value.trim())) {
        out.push(`start="${value.trim()}"`);
      } else if (name === 'type' && /^[1aAiI]$/.test(value.trim())) {
        out.push(`type="${value.trim()}"`);
      }
      continue;
    }
  }

  if (tag === 'a' && hasHref) {
    if (!hasTarget) out.push('target="_blank"');
    else out.push('target="_blank"');
    if (!hasRel) out.push('rel="noopener noreferrer"');
    else out.push('rel="noopener noreferrer"');
  }

  return {
    attrsHtml: out.length > 0 ? ' ' + out.join(' ') : '',
    strippedDangerous,
  };
}

/**
 * Strictly sanitizes untrusted or user-authored HTML into email-safe HTML.
 * Removes all scripts, iframes, forms, event handlers, dangerous CSS, and unsafe URLs.
 */
export function sanitizeEmailHtml(rawInput: string): SanitizeEmailHtmlResult {
  const source = String(rawInput || '').slice(0, MAX_CUSTOM_HTML_CHARS);
  if (!source.trim()) {
    return { html: '', strippedDangerous: false };
  }

  let strippedDangerous = false;

  // Strip doctype & HTML comments first
  let working = source.replace(/<!DOCTYPE[^>]*>/gi, '');
  if (/<!--[\s\S]*?-->/.test(working)) {
    working = working.replace(/<!--[\s\S]*?-->/g, '');
  }

  // Strip dangerous container tags with all their inner content
  for (const dangerousTag of DROP_WITH_CONTENT_TAGS) {
    const pairRe = new RegExp(
      `<${dangerousTag}\\b[^>]*>[\\s\\S]*?<\\/${dangerousTag}\\s*>`,
      'gi'
    );
    if (pairRe.test(working)) {
      strippedDangerous = true;
      working = working.replace(pairRe, '');
    }
    const openOrCloseRe = new RegExp(`<\\/?${dangerousTag}\\b[^>]*>`, 'gi');
    if (openOrCloseRe.test(working)) {
      strippedDangerous = true;
      working = working.replace(openOrCloseRe, '');
    }
  }

  // Unwrap <html> / <body> wrappers if the user pasted a full HTML document
  working = working.replace(/<\/?(?:html|body)\b[^>]*>/gi, '');

  const out: string[] = [];
  const openStack: string[] = [];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(working)) !== null) {
    if (match.index > lastIdx) {
      const textChunk = working.slice(lastIdx, match.index);
      out.push(escapeHtml(decodeBasicHtmlEntities(textChunk)));
    }
    lastIdx = match.index + match[0].length;

    const isClosing = match[1] === '/';
    const tagName = match[2].toLowerCase();
    const rawAttrs = match[3] || '';

    if (DANGEROUS_TAG_NAMES.has(tagName)) {
      strippedDangerous = true;
      continue;
    }

    if (!ALLOWED_TAGS.has(tagName)) {
      // Unwrap unknown non-dangerous tags (keep their text content)
      continue;
    }

    if (isClosing) {
      if (VOID_TAGS.has(tagName)) continue;
      const idx = openStack.lastIndexOf(tagName);
      if (idx !== -1) {
        for (let i = openStack.length - 1; i >= idx; i--) {
          out.push(`</${openStack[i]}>`);
        }
        openStack.length = idx;
      }
      continue;
    }

    const attrResult = sanitizeTagAttributes(tagName, rawAttrs);
    if (attrResult.strippedDangerous) {
      strippedDangerous = true;
    }

    // Drop <img> tags that ended up with no valid safe src
    if (tagName === 'img' && !/\bsrc="/.test(attrResult.attrsHtml)) {
      continue;
    }

    if (VOID_TAGS.has(tagName)) {
      out.push(`<${tagName}${attrResult.attrsHtml} />`);
    } else {
      out.push(`<${tagName}${attrResult.attrsHtml}>`);
      openStack.push(tagName);
    }
  }

  if (lastIdx < working.length) {
    const trailing = working.slice(lastIdx);
    out.push(escapeHtml(decodeBasicHtmlEntities(trailing)));
  }

  // Close any unclosed open tags gracefully
  for (let i = openStack.length - 1; i >= 0; i--) {
    out.push(`</${openStack[i]}>`);
  }

  return {
    html: out.join('').trim(),
    strippedDangerous,
  };
}

/**
 * Extracts clean, readable plain text from HTML (for multipart text/plain and search).
 */
export function htmlToPlainText(rawHtml: string): string {
  const { html } = sanitizeEmailHtml(rawHtml);
  if (!html) return '';

  let text = html;

  // Convert anchors to "label (url)" when label differs from URL
  text = text.replace(
    /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, inner: string) => {
      const cleanInner = decodeBasicHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
      const cleanHref = decodeBasicHtmlEntities(href).trim();
      if (!cleanInner) return cleanHref;
      if (cleanInner === cleanHref || `mailto:${cleanInner}` === cleanHref) {
        return cleanInner;
      }
      return `${cleanInner} (${cleanHref})`;
    }
  );

  // Convert images to [alt] or URL
  text = text.replace(
    /<img\b[^>]*>/gi,
    (tag) => {
      const altMatch = tag.match(/\balt="([^"]*)"/i);
      const srcMatch = tag.match(/\bsrc="([^"]*)"/i);
      const alt = altMatch ? decodeBasicHtmlEntities(altMatch[1]).trim() : '';
      const src = srcMatch ? decodeBasicHtmlEntities(srcMatch[1]).trim() : '';
      if (alt && src) return `[Gambar: ${alt}] (${src})`;
      if (src) return `[Gambar] (${src})`;
      return '';
    }
  );

  text = text
    .replace(/<hr\b[^>]*>/gi, '\n---\n')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<\/(?:p|div|h[1-6]|blockquote|pre|tr|table|ul|ol)>/gi, '\n\n')
    .replace(/<t[dh]\b[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '');

  text = decodeBasicHtmlEntities(text)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

function renderMarkdownInline(line: string): string {
  // Protect inline code spans first
  const codePlaceholders: string[] = [];
  let working = line.replace(/`([^`]+)`/g, (_m, codeText: string) => {
    const token = `__VZ_CODE_${codePlaceholders.length}__`;
    codePlaceholders.push(
      `<code style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:13px;background-color:#f1f5f9;color:#0f172a;padding:1px 5px;border-radius:4px;">${escapeHtml(codeText)}</code>`
    );
    return token;
  });

  // Images: ![alt](url)
  const mediaPlaceholders: string[] = [];
  working = working.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, url: string) => {
    const safeUrl = sanitizeExternalUrl(url, { allowMailto: false, blockPrivateHosts: true });
    if (!safeUrl) return escapeHtml(alt);
    const token = `__VZ_MEDIA_${mediaPlaceholders.length}__`;
    mediaPlaceholders.push(
      `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(alt)}" style="max-width:100%;height:auto;border-radius:8px;display:block;margin:8px 0;" />`
    );
    return token;
  });

  // Links: [label](url)
  working = working.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const safeUrl = sanitizeExternalUrl(url, { allowMailto: true, blockPrivateHosts: true });
    if (!safeUrl) return escapeHtml(label);
    const token = `__VZ_MEDIA_${mediaPlaceholders.length}__`;
    mediaPlaceholders.push(
      `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;">${escapeHtml(label)}</a>`
    );
    return token;
  });

  // Escape remaining raw HTML characters in markdown text
  working = escapeHtml(working);

  // Auto-link bare https:// URLs
  working = working.replace(URL_IN_TEXT_RE, (rawUrl) => {
    const trimmed = rawUrl.replace(/[.,;:!?)\]]+$/, '');
    const trailing = rawUrl.slice(trimmed.length);
    const safeUrl = sanitizeExternalUrl(trimmed, {
      allowMailto: false,
      blockPrivateHosts: true,
    });
    if (!safeUrl) return rawUrl;
    return `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;word-break:break-all;">${escapeHtml(trimmed)}</a>${trailing}`;
  });

  // Bold, italic, strikethrough
  working = working
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(>])\*([^*\n]+)\*(?=[\s.,;:!?<)]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(>])_([^_\n]+)_(?=[\s.,;:!?<)]|$)/g, '$1<em>$2</em>');

  // Restore media & code placeholders
  working = working.replace(/__VZ_MEDIA_(\d+)__/g, (_m, i) => mediaPlaceholders[Number(i)] || '');
  working = working.replace(/__VZ_CODE_(\d+)__/g, (_m, i) => codePlaceholders[Number(i)] || '');

  return working;
}

/**
 * Converts Markdown (.md) text into clean, email-client-compatible sanitized HTML.
 */
export function markdownToEmailHtml(rawMarkdown: string): string {
  const source = String(rawMarkdown || '').replace(/\r\n/g, '\n');
  if (!source.trim()) return '';

  const lines = source.split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        `<pre style="margin:0 0 12px 0;padding:12px 14px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;line-height:1.55;color:#0f172a;"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`
      );
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push('<hr style="border:0;border-top:1px solid #e2e8f0;margin:16px 0;" />');
      i++;
      continue;
    }

    // Headings # .. ####
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const fontSize = level === 1 ? '20px' : level === 2 ? '17px' : level === 3 ? '15px' : '14px';
      blocks.push(
        `<h${level} style="margin:0 0 10px 0;font-size:${fontSize};font-weight:700;line-height:1.35;color:#0f172a;">${renderMarkdownInline(headingMatch[2].trim())}</h${level}>`
      );
      i++;
      continue;
    }

    // Blockquote >
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        `<blockquote style="margin:0 0 12px 0;padding:8px 14px;border-left:3px solid #2563eb;background-color:#f8fafc;color:#334155;">${quoteLines.map((ql) => renderMarkdownInline(ql)).join('<br />')}</blockquote>`
      );
      continue;
    }

    // Simple Markdown Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(lines[i]);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        bodyRows.push(splitRow(lines[i]));
        i++;
      }
      const theadHtml = `<thead><tr>${headers
        .map(
          (h) =>
            `<th style="text-align:left;padding:8px 10px;border:1px solid #cbd5e1;background-color:#f1f5f9;font-weight:600;">${renderMarkdownInline(h)}</th>`
        )
        .join('')}</tr></thead>`;
      const tbodyHtml =
        bodyRows.length > 0
          ? `<tbody>${bodyRows
              .map(
                (r) =>
                  `<tr>${headers
                    .map(
                      (_h, colIdx) =>
                        `<td style="padding:8px 10px;border:1px solid #e2e8f0;">${renderMarkdownInline(r[colIdx] || '')}</td>`
                    )
                    .join('')}</tr>`
              )
              .join('')}</tbody>`
          : '';
      blocks.push(
        `<table style="width:100%;border-collapse:collapse;margin:0 0 14px 0;font-size:13px;">${theadHtml}${tbodyHtml}</table>`
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, '').trim());
        i++;
      }
      blocks.push(
        `<ul style="margin:0 0 12px 0;padding-left:20px;">${items
          .map((item) => `<li style="margin:0 0 4px 0;">${renderMarkdownInline(item)}</li>`)
          .join('')}</ul>`
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, '').trim());
        i++;
      }
      blocks.push(
        `<ol style="margin:0 0 12px 0;padding-left:20px;">${items
          .map((item) => `<li style="margin:0 0 4px 0;">${renderMarkdownInline(item)}</li>`)
          .join('')}</ol>`
      );
      continue;
    }

    // Regular paragraph (consume consecutive text lines until blank or block start)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        /^(#{1,4})\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim)
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    blocks.push(
      `<p style="margin:0 0 12px 0;">${paraLines
        .map((pl) => renderMarkdownInline(pl))
        .join('<br />')}</p>`
    );
  }

  return sanitizeEmailHtml(blocks.join('\n')).html;
}

/**
 * Converts sanitized email HTML into readable Markdown (.md) when switching tabs.
 */
export function htmlToMarkdown(rawHtml: string): string {
  const { html } = sanitizeEmailHtml(rawHtml);
  if (!html) return '';

  let md = html;

  // Fenced code blocks
  md = md.replace(
    /<pre\b[^>]*>\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_m, inner: string) => `\n\`\`\`\n${decodeBasicHtmlEntities(inner).trim()}\n\`\`\`\n\n`
  );
  md = md.replace(
    /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi,
    (_m, inner: string) => `\n\`\`\`\n${decodeBasicHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim()}\n\`\`\`\n\n`
  );

  // Headings
  md = md.replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n\n');
  md = md.replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n\n');
  md = md.replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n\n');
  md = md.replace(/<h4\b[^>]*>([\s\S]*?)<\/h4>/gi, '\n#### $1\n\n');

  // Blockquotes
  md = md.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const clean = inner
      .replace(/<br\b[^>]*>/gi, '\n')
      .replace(/<\/p>\s*<p\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    const lines = decodeBasicHtmlEntities(clean)
      .split('\n')
      .map((l) => `> ${l.trim()}`);
    return `\n${lines.join('\n')}\n\n`;
  });

  // Ordered lists
  md = md.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner: string) => {
    let idx = 1;
    const replaced = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li: string) => {
      return `${idx++}. ${li.trim()}\n`;
    });
    return `\n${replaced}\n`;
  });

  // Unordered lists
  md = md.replace(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner: string) => {
    const replaced = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li: string) => {
      return `- ${li.trim()}\n`;
    });
    return `\n${replaced}\n`;
  });

  // Images
  md = md.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = tag.match(/\bsrc="([^"]*)"/i);
    const altMatch = tag.match(/\balt="([^"]*)"/i);
    const src = srcMatch ? decodeBasicHtmlEntities(srcMatch[1]) : '';
    const alt = altMatch ? decodeBasicHtmlEntities(altMatch[1]) : 'gambar';
    return src ? `![${alt}](${src})` : '';
  });

  // Links
  md = md.replace(
    /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, inner: string) => {
      const label = inner.replace(/<[^>]+>/g, '').trim() || href;
      return `[${label}](${decodeBasicHtmlEntities(href)})`;
    }
  );

  // Inline formatting
  md = md
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<(?:del|s)\b[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, '~~$1~~')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<hr\b[^>]*>/gi, '\n---\n\n')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|div)>/gi, '\n\n')
    .replace(/<(?:p|div)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');

  return decodeBasicHtmlEntities(md)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Converts plain text into a clean email HTML fragment (used for Rich Text initialization).
 */
export function plainTextToEmailHtmlFragment(text: string): string {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  return normalized
    .split(/\n{2,}/)
    .map((para) => {
      const lines = para
        .split('\n')
        .map((line) => escapeHtml(line))
        .join('<br />');
      return `<p style="margin:0 0 12px 0;">${lines}</p>`;
    })
    .join('');
}

/**
 * Wraps sanitized email HTML into a self-contained HTML5 preview document for
 * isolated <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={...}>.
 */
export function buildSandboxedEmailPreviewDocument(
  rawHtml: string,
  options: {
    plainTextFallback?: string;
    isPlainTextOnly?: boolean;
  } = {}
): string {
  if (options.isPlainTextOnly) {
    const safeText = escapeHtml(options.plainTextFallback || htmlToPlainText(rawHtml));
    return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="referrer" content="no-referrer" />
<style>
  html,body{margin:0;padding:0;background:#ffffff;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:13px;line-height:1.65;}
  pre{margin:0;padding:16px 18px;white-space:pre-wrap;word-break:break-word;}
</style>
</head>
<body><pre>${safeText}</pre></body>
</html>`;
  }

  const { html } = sanitizeEmailHtml(rawHtml);
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="referrer" content="no-referrer" />
<style>
  *,*::before,*::after{box-sizing:border-box;}
  html,body{margin:0;padding:0;background:#ffffff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;word-break:break-word;}
  .vz-preview-root{padding:16px 18px;max-width:100%;overflow-x:auto;}
  img{max-width:100%;height:auto;}
  a{color:#2563eb;}
  blockquote{margin:0 0 12px 0;padding:8px 14px;border-left:3px solid #2563eb;background:#f8fafc;color:#334155;}
  pre{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;}
  code{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12.5px;}
  table{border-collapse:collapse;max-width:100%;}
</style>
</head>
<body><div class="vz-preview-root">${html}</div></body>
</html>`;
}

/**
 * Estimates a comfortable iframe height in px based on sanitized HTML structure
 * (without needing allow-same-origin or scripts inside the preview iframe).
 */
export function estimateEmailPreviewHeightPx(
  rawHtml: string,
  options: { min?: number; max?: number; isPlainText?: boolean } = {}
): number {
  const min = options.min ?? 170;
  const max = options.max ?? 620;
  const text = options.isPlainText ? rawHtml : htmlToPlainText(rawHtml);
  const lines = text.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / 72)), 0);
  const imgCount = (rawHtml.match(/<img\b/gi) || []).length;
  const headingCount = (rawHtml.match(/<h[1-4]\b/gi) || []).length;
  const tableRowCount = (rawHtml.match(/<tr\b/gi) || []).length;
  const cardBonus = rawHtml.includes('Tautan File &amp; Cloud') ? 110 : 0;

  const estimated =
    56 + lines * 23 + imgCount * 220 + headingCount * 16 + tableRowCount * 26 + cardBonus;
  return Math.max(min, Math.min(max, estimated));
}
