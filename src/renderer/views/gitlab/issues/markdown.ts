// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Markdown of an issue, drawn with the page's own parser (GitHub's view asks GitHub for its HTML; GitLab's REST
// answers carry the text only). What it makes goes through DOMPurify before it reaches the page (SafeHtml, the
// editor's Preview): mentions and #references are not linked, and a picture uploaded to the project is shown from
// the host its address is on.
import { pageMarked } from '../../../app/page-vendors';

/** The project's host and path, which an upload's address hangs from. */
export interface MarkdownBase {
  host: string;
  path: string;
}

/** `](/uploads/…)` made whole: the files of a project's issues are at `https://host/group/project/uploads/…`. */
export function wholeUploads(text: string, base: MarkdownBase): string {
  return text.replace(/]\(\/uploads\//g, `](https://${base.host}/${base.path}/uploads/`);
}

/** The HTML of a text, or '' when the page has no parser (the view then shows the text as it is). */
export function renderMarkdown(text: string, base: MarkdownBase): string {
  const parsed = pageMarked()?.parse(wholeUploads(text, base));
  return typeof parsed === 'string' ? parsed : '';
}

/** The editors' Preview: the same drawing, as an answer the editor takes. */
export const previewer =
  (base: MarkdownBase) =>
  (text: string): Promise<{ ok: boolean; html: string }> =>
    Promise.resolve({ ok: true, html: renderMarkdown(text, base) });
