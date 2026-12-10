// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text helpers of the message viewer (jsonl-viewer.js): Markdown to HTML
// and the duration of a turn.
import { escapeHtml } from '../../ui/utils';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';
import { pageMarked } from '../../app/page-vendors';

interface MarkedGlobal { parse(text: string): string }

/** A message's text as HTML: marked when the page has it (XML-like tags shown as text, sanitized), a small fallback when not. */
export function renderJsonlText(text: string): string {
  const marked: MarkedGlobal | null = pageMarked() as MarkedGlobal | null;
  if (marked) {
    // Escape XML/HTML-like tags so they render as visible text,
    // but preserve markdown code blocks (which may contain HTML examples).
    const escaped = text.replace(/<(\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\s[^>]*)?\/?)>/g, '&lt;$1&gt;');
    // The escape misses some HTML (<img/src=…>, a line opening an HTML comment) and every
    // script URL ([x](javascript:…)): the result is sanitized as the Markdown preview is.
    return sanitizeMarkdownHtml(marked.parse(escaped));
  }
  // Fallback if marked isn't loaded
  let html = escapeHtml(text);
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre class="jsonl-code-block"><code>$2</code></pre>');
  html = html.replace(/`([^`]+)`/g, '<code class="jsonl-inline-code">$1</code>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  return html;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return ms + 'ms';
  const s = (ms / 1000).toFixed(1);
  return s + 's';
}
