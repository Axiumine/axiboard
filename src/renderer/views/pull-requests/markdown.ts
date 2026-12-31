// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's text in the Pull Requests view.
//
// A message is shown as the HTML GitHub itself renders for it (bodyHTML), so
// mentions, #references, emoji and task lists look as they do on GitHub. That
// HTML passes through DOMPurify (node_modules/dompurify, loaded by index.html)
// before it reaches the page: only http(s) and mailto links, no scripts, no
// frames, no forms, no inline styles. Links open in the browser.
//
// Every message is written in the same editor: Write and Preview (GitHub's own
// rendering of the text, through gh), the text kept as a draft in the view's
// state so a repaint puts it back, Cmd/Ctrl+Enter for the main button and
// Escape for Cancel. That editor is the React component of pr-editor.tsx;
// what is left here is the strings of GitHub's text (made safe, escaped,
// quoted), which the components set through dangerouslySetInnerHTML.
import { maybe } from '../../../common/maybe';
import { textIfAny, textOr } from '../../../common/unknown-values';
import { elementOf } from '../../ui/event-target';
import { escapeHtml } from '../../ui/utils';
import { pagePurify, quoteText, safeHtml } from './pr-markdown';
import type { PurifyLike } from './pr-markdown';

/** The app's escapeHtml (ui/utils). */
export function prEscape(value: unknown): string {
  return escapeHtml(textIfAny(value));
}

/** The page's DOMPurify, with the hook added once to it (links, task boxes, images); null without it. */
export function prPurify(): PurifyLike | null {
  const purify = pagePurify();
  if (!purify || typeof purify.sanitize !== 'function') return null;
  // safeHtml adds the hook the first time it meets this DOMPurify.
  safeHtml('', '', purify);
  return purify;
}

/**
 * GitHub's HTML for a message, safe to put in the page. Without DOMPurify
 * nothing of the HTML is used: the Markdown shows as plain text.
 */
export function prSafeHtml(html: unknown, fallbackText: unknown = ''): string {
  const purify = pagePurify();
  if (!purify || typeof purify.sanitize !== 'function') return `<p class="pr-md-plain">${prEscape(textOr(fallbackText))}</p>`;
  return safeHtml(html, fallbackText, purify);
}

/**
 * A click inside GitHub's text: a link in it opens in the browser, never in the
 * app's window. The handler of the element that holds the text (React's
 * onClick, or addEventListener's).
 */
export function prLinkClick(e: { target: EventTarget | null; currentTarget: Element; preventDefault(): void }): void {
  const link = elementOf(e.target)?.closest<HTMLAnchorElement>('a[href]');
  if (!link || !e.currentTarget.contains(link)) return;
  e.preventDefault();
  const href = link.href || link.getAttribute('href') || '';
  // A test's page may lack the preload's calls.
  if (/^https?:\/\//i.test(href)) void maybe<Partial<Window['api']>>(window.api)?.openExternal?.(href);
}

/** The text of a quote reply: every line of the message behind "> ", then an empty line. */
export function prQuoteText(body: unknown): string {
  return quoteText(body);
}
