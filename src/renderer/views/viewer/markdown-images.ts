// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The images of a Markdown file's preview: `![logo](img/logo.png)` and the
// `<img src="img/logo.png">` of raw HTML are the file's folder's, as on GitHub. The pages are file:// ones, so the image is
// read straight from disk. Web, data, absolute and anchored sources stay as
// written. No DOM, so node --test loads it as well.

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
  if (!filePath || !href || HAS_SCHEME.test(href) || href.startsWith('/') || href.startsWith('#')) return href;
  try {
    return new URL(href, folderUrl(filePath)).href;
  } catch {
    return href;
  }
}

const IMG_TAG = /<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const SRC_ATTR = /(\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

function resolveSrcOfTag(tag: string, filePath: string): string {
  return tag.replace(SRC_ATTR, (whole, space: string, double?: string, single?: string, bare?: string) => {
    const written = (double ?? single ?? bare ?? '').replace(/&amp;/g, '&');
    const resolved = resolveImageHref(written, filePath);
    if (resolved === written) return whole;
    return `${space}src="${resolved.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  });
}

/** `html` (raw HTML inside Markdown) with the relative `src` of each `<img>` read from the folder of `filePath`. */
export function resolveHtmlImages(html: string, filePath: string): string {
  if (!filePath || !/<img\b/i.test(html)) return html;
  return html.replace(IMG_TAG, (tag) => resolveSrcOfTag(tag, filePath));
}
