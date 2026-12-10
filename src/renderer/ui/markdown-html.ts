// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Markdown rendered by marked, made safe to put in the page: the Markdown
// preview (views/viewer: viewer-panel.ts, viewer-toolbar.tsx) and a message's
// text in the transcript and the hover preview (views/transcript/text.ts).
// marked passes raw HTML and script URLs through, so a .md file or a
// transcript could run script in the app's window (<img onerror>, <script>,
// <a href="javascript:">). DOMPurify keeps what benign Markdown shows
// (headings, lists, tables, code, links, images, task boxes, details, inline
// HTML such as <kbd>) and drops scripts, event handlers, script URLs, frames,
// objects, <style> (it would restyle the whole app) and forms.
import DOMPurify from 'dompurify';
import type { Config } from 'dompurify';

const CONFIG: Config = {
  // Links and images keep every address they had (relative paths, file.md:12,
  // file:, mailto: ...): the preview's click handler decides what a link does.
  // Script URLs (javascript:, vbscript: ...) and data: are dropped, but for
  // images (DOMPurify's data URI tags).
  ALLOW_UNKNOWN_PROTOCOLS: true,
  FORBID_TAGS: ['style', 'form'],
};

/** One sanitizer per window, apart from the page's DOMPurify (whose hooks are the pull requests'). */
const purifiers = new WeakMap<Window, ReturnType<typeof DOMPurify>>();

function purifier(): ReturnType<typeof DOMPurify> {
  let purify = purifiers.get(window);
  if (!purify) {
    purify = DOMPurify(window);
    purifiers.set(window, purify);
  }
  return purify;
}

/** marked's `html`, without anything that could run or reach out of the preview. */
export function sanitizeMarkdownHtml(html: string): string {
  return purifier().sanitize(html, CONFIG);
}
