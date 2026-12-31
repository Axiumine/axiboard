// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The images and videos of a Markdown file's preview. `![logo](img/logo.png)` and
// the `<img>`, `<video>` and `<source>` of raw HTML are the file's folder's, as on
// GitHub. The pages are file:// ones, so they are read straight from disk. Web,
// data, absolute and anchored sources stay as written. A GitHub upload alone in
// its paragraph is a video player, as on GitHub. No DOM, so node --test loads it
// as well.

import { tagEnd } from '../../../common/tag-end';

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** The folder of `filePath` as a file URL ending in a slash (C:\docs → file:///C:/docs/). */
function folderUrl(filePath: string): string {
  const slashed = filePath.replace(/\\/g, '/');
  const folder = slashed.slice(0, slashed.lastIndexOf('/') + 1);
  const rooted = folder.startsWith('/') ? folder : `/${folder}`;
  return `file://${encodeURI(rooted).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
}

/** Where the preview reads the image `href` of the Markdown file `filePath` from. */
export function resolveImageHref(href: string, filePath: string): string {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, and its repetition cannot match the colon after it
  if (!filePath || !href || HAS_SCHEME.test(href) || href.startsWith('/') || href.startsWith('#')) return href;
  try {
    return new URL(href, folderUrl(filePath)).href;
  } catch {
    return href;
  }
}

const SRC_ATTR = /(\s)(src|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

function resolveSrcOfTag(tag: string, filePath: string): string {
  return tag.replace(SRC_ATTR, (whole, space: string, name: string, ...values: (string | undefined)[]) => {
    const [double, single, bare] = values;
    // One of the three alternatives of SRC_ATTR matched, so one of them is a string.
    const written = String(double ?? single ?? bare).replace(/&amp;/g, '&');
    const resolved = resolveImageHref(written, filePath);
    if (resolved === written) return whole;
    return `${space}${name.toLowerCase()}="${resolved.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  });
}

/** `html` (raw HTML inside Markdown) with the relative `src` and `poster` of its media read from the folder of `filePath`. */
export function resolveHtmlMedia(html: string, filePath: string): string {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed alternation with no repetition: it cannot backtrack
  if (!filePath || !/<(?:img|video|source)\b/i.test(html)) return html;
  // Each tag from its name to its ">" (tag-end.ts): a tag that never ends is left as it is.
  const start = /<(?:img|video|source)\b/gi;
  const dead = new Set<number>();
  let out = '';
  let copied = 0;
  for (let open = start.exec(html); open; open = start.exec(html)) {
    const close = tagEnd(html, start.lastIndex, dead);
    if (close < 0) continue;
    start.lastIndex = close + 1;
    out += html.slice(copied, open.index) + resolveSrcOfTag(html.slice(open.index, close + 1), filePath);
    copied = close + 1;
  }
  return out + html.slice(copied);
}

/** A file uploaded to GitHub: a video is written in a README as this address on a line of its own. */
const UPLOAD = /^https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+$/i;

interface PreviewToken {
  type: string;
  raw?: string;
  href?: string;
  text?: string;
  tokens?: PreviewToken[];
}

/**
 * A paragraph that is only an upload's bare address becomes a player. The link
 * stays under it: the address does not say what the file is, and one of a
 * private repository does not load without GitHub's login.
 */
function playUpload(token: PreviewToken): void {
  const [link, ...rest] = token.tokens ?? [];
  if (rest.length || link?.type !== 'link' || link.raw !== link.href || !UPLOAD.test(link.href ?? '')) return;
  token.type = 'html';
  token.text = `<p><video controls preload="metadata" src="${link.href}"></video><br><a href="${link.href}">${link.href}</a></p>\n`;
}

/** marked's `walkTokens` for the preview of the Markdown file `filePath`. */
export function previewMedia(filePath: string): (token: PreviewToken) => void {
  return (token) => {
    if (token.type === 'image' && token.href) token.href = resolveImageHref(token.href, filePath);
    else if (token.type === 'html' && token.text) token.text = resolveHtmlMedia(token.text, filePath);
    else if (token.type === 'paragraph') playUpload(token);
  };
}
