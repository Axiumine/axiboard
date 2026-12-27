// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's text in the Merge Requests view. GitLab's REST API gives the Markdown of a description or a note, not its HTML,
// so the page renders it: the page's Markdown parser, then the sanitizer of the Pull Requests view (only http(s) and
// mailto links, no scripts, no frames, no forms; links open in the browser). What GitLab writes with an address of its own
// (`/uploads/…`) is made absolute. @mentions and #references are shown as text.
import { pageMarked } from '../../../app/page-vendors';
import { escapeHtml } from '../../pull-requests/commits-checks-helpers';
import type { PrEditorPreviewResult } from '../../pull-requests/pr-editor';

/** The text with the project's own uploads addressed in full, so a link or a picture finds its file. */
export const withUploads = (text: string, web: string): string => text.replaceAll('](/uploads/', `](${web}/uploads/`);

/** The HTML for a text (not yet sanitized: SafeHtml does that), or the text in a paragraph when the page has no parser. */
export function markdownHtml(text: string, web: string): string {
  const parsed = pageMarked()?.parse(withUploads(text, web));
  return typeof parsed === 'string' ? parsed : `<p class="pr-md-plain">${escapeHtml(text)}</p>`;
}

/** What the editors' Preview calls: the HTML of the text being written. */
export const previewer =
  (web: string) =>
  (text: string): PrEditorPreviewResult => ({ ok: true, html: markdownHtml(text, web) });

/** The address of the project on its host, for what GitLab writes relatively. */
export const webOf = (target: { host: string; path: string }): string => `https://${target.host}/${target.path}`;
