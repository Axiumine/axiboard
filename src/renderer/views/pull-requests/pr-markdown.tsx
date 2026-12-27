// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's text in the Pull Requests view (pull-request-markdown.js): the HTML
// GitHub renders for a message made safe with DOMPurify, the editor every
// message is written in, and the text of a quote reply. markdown.ts reads the
// page's DOMPurify for them; the components set the safe HTML through one
// dangerouslySetInnerHTML each (a message's body, the editor's preview).
import type { ReactElement } from 'react';
import { escapeHtml } from './commits-checks-helpers';
import { pageDomPurify } from '../../app/page-vendors';

/**
 * DOMPurify checks every attribute that is not known to be safe against this,
 * not links only (an input's type="checkbox" too): DOMPurify's own pattern,
 * with http(s) and mailto as the only schemes. A value with no scheme passes;
 * javascript:, data:, file: and every other scheme do not.
 */
export const PR_SAFE_URI = /^(?:(?:https?|mailto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

/** The options DOMPurify gets: exported so the tests can see what is let through. */
export const PR_PURIFY_OPTIONS = {
  ALLOWED_URI_REGEXP: PR_SAFE_URI,
  FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'option', 'iframe', 'frame', 'object', 'embed', 'link', 'meta', 'base'],
  FORBID_ATTR: ['style', 'srcdoc', 'formaction'],
};

/** What is used of DOMPurify (the page's: app/page-vendors.ts). */
export type PurifyLike = {
  sanitize(html: string, options: typeof PR_PURIFY_OPTIONS): string;
  addHook?(name: 'afterSanitizeAttributes', fn: (node: Element) => void): void;
};

// The instances that have the hook, so it is added once to each.
const hooked = new WeakSet<object>();

function afterSanitizeAttributes(node: Element): void {
  const tag = node.tagName;
  if (tag === 'A') {
    node.removeAttribute('target');
    node.setAttribute('rel', 'noopener noreferrer');
  } else if (tag === 'INPUT') {
    // A task list's boxes: shown, not ticked from here.
    node.setAttribute('disabled', '');
  } else if (tag === 'IMG') {
    node.setAttribute('loading', 'lazy');
    node.setAttribute('referrerpolicy', 'no-referrer');
  }
}

/** The page's DOMPurify, or null when it is not there. */
export function pagePurify(): PurifyLike | null {
  return pageDomPurify() as PurifyLike | null;
}

function preparedPurify(purify: PurifyLike | null): PurifyLike | null {
  if (!purify || typeof purify.sanitize !== 'function') return null;
  if (!hooked.has(purify) && typeof purify.addHook === 'function') {
    hooked.add(purify);
    purify.addHook('afterSanitizeAttributes', afterSanitizeAttributes);
  }
  return purify;
}

/**
 * GitHub's HTML for a message, safe to put in the page. Without DOMPurify
 * nothing of the HTML is used: the Markdown shows as plain text.
 */
export function safeHtml(html: unknown, fallbackText: unknown = '', purify: PurifyLike | null = pagePurify()): string {
  const ready = preparedPurify(purify);
  if (!ready) return `<p class="pr-md-plain">${escapeHtml(String(fallbackText || ''))}</p>`;
  return ready.sanitize(String(html || ''), PR_PURIFY_OPTIONS);
}

/** The text of a quote reply: every line of the message behind "> ", then an empty line. */
export function quoteText(body: unknown): string {
  const lines = String(body || '')
    .replace(/\r\n/g, '\n')
    .trimEnd()
    .split('\n');
  return `${lines.map((line) => (line ? `> ${line}` : '>')).join('\n')}\n\n`;
}

/** A message's text made safe, in the element GitHub's HTML goes in. */
export function SafeHtml({ html, fallbackText, purify, className }: { html: unknown; fallbackText?: unknown; purify?: PurifyLike | null; className?: string }): ReactElement {
  return <div className={className} dangerouslySetInnerHTML={{ __html: safeHtml(html, fallbackText, purify) }} />;
}

// --- The editor ---
// One stateful component, in pr-editor.tsx; re-exported so the phase A imports keep working.
export { PrEditor } from './pr-editor';
export type { EditorButton, PrEditorProps, PrEditorUi, PrEditorDrafts, PrEditorPreviewResult } from './pr-editor';
