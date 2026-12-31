// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text helpers of the message viewer (jsonl-viewer.js): Markdown to HTML
// and the duration of a turn.
import { escapeHtml } from '../../ui/utils';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';
import { pageMarked } from '../../app/page-vendors';

// What stands for the angle brackets of a tag while marked reads the text (noncharacters: no message has them).
const OPEN = '\uFDD0';
const CLOSE = '\uFDD1';
const marks = (text: string, open: string, close: string) => text.replaceAll(OPEN, open).replaceAll(CLOSE, close);
/** The page's HTML with the marks as entities, those marked put in a link's address as the brackets' own codes. */
const marksOut = (html: string) => marks(html.replaceAll(encodeURI(OPEN), '%3C').replaceAll(encodeURI(CLOSE), '%3E'), '&lt;', '&gt;');

// An XML or HTML tag, its brackets apart from what is between them.
const TAG = /<(\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\/?|\s[^>]*))>/g;

/** `text` with each tag's brackets replaced as `as` says ($1 is what is between them). */
function escapeTags(text: string, as: string): string {
  // A tag ends with `>`: nothing is looked for after the last one, where each `<a ` would be read to the very end.
  const end = text.lastIndexOf('>') + 1;
  return text.slice(0, end).replace(TAG, as) + text.slice(end);
}

/** A code token keeps its tags as written: marked escapes code by itself. */
function tagsBackInCode(token: { type: string; text?: string }): void {
  if ((token.type === 'code' || token.type === 'codespan') && token.text) token.text = marks(token.text, '<', '>');
}

/**
 * A message's text as HTML: marked when the page has it (XML-like tags shown as text, sanitized), a small fallback when not.
 * `codeAsWritten`: tags inside code stay the characters they are (the Chat, whose Copy takes the code's text).
 */
export function renderJsonlText(text: string, codeAsWritten = false): string {
  const marked = pageMarked();
  if (marked) {
    // Escape XML/HTML-like tags so they render as visible text.
    const escaped = escapeTags(text, codeAsWritten ? `${OPEN}$1${CLOSE}` : '&lt;$1&gt;');
    // The escape misses some HTML (<img/src=…>, a line opening an HTML comment) and every
    // script URL ([x](javascript:…)): the result is sanitized as the Markdown preview is.
    const html: unknown = marked.parse(escaped, codeAsWritten ? { walkTokens: tagsBackInCode } : undefined);
    return sanitizeMarkdownHtml(marksOut(String(html)));
  }
  // Fallback if marked isn't loaded
  let html = escapeHtml(text);
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre class="jsonl-code-block"><code>$2</code></pre>');
  html = html.replace(/`([^`]+)`/g, '<code class="jsonl-inline-code">$1</code>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  return html;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = (ms / 1000).toFixed(1);
  return `${s}s`;
}
