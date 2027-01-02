// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import path from 'node:path';

// The app's own pages, at axiboard-app://: the app itself on the host `app`,
// and the terminal's and the editor's pages on `page`, an origin apart that
// may run its scripts and reach nothing.

export const SCHEME = 'axiboard-app';
export const APP_URL = `${SCHEME}://app/`;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

export const typeOf = (file: string): string => TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** As scripts/file-page/files.ts. */
export const FILE_PAGE_ORIGIN = 'https://page.axiboard.invalid';

/** The app's page: its own scripts only, pictures from https too (avatars, Markdown), GitHub in a <webview>. */
export const APP_POLICY = [
  "default-src 'self'",
  // The QR reader is WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob: mediastream:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  // And the host a file's page believes it is on, which does not exist: a page that sends itself there is held (main.ts).
  `frame-src ${SCHEME}://page ${FILE_PAGE_ORIGIN}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** The terminal's and the editor's: everything is in the page, and nothing can leave it but through the app. */
export const PAGE_POLICY = ["default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval'", "style-src 'unsafe-inline'", 'img-src data: blob:', 'font-src data:', "base-uri 'none'", "form-action 'none'"].join('; ');

/** The Lens's: it makes its own parts (scripts and workers, as blobs) of what the app brings it, and reaches nothing either. */
export const PARTS_POLICY = PAGE_POLICY.replace("'unsafe-eval'", "'unsafe-eval' blob:").replace('font-src data:', 'font-src data: blob:; worker-src blob:');

/** An HTML file of a project (scripts/build-file-page.mjs): a page of the web, with what it takes from it over https, its own files as blobs, and no way out but that. */
export const FILE_POLICY =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: https:; worker-src blob:; style-src 'unsafe-inline' blob: https:; img-src data: blob: https:; font-src data: blob: https:; media-src data: blob: https:; connect-src blob:; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri " +
  FILE_PAGE_ORIGIN;

/**
 * The file of the app's bundle an address asks for, or null for one of the
 * app's own routes (/session/…), which the page itself resolves.
 */
export function bundleFile(root: string, url: URL): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0') || !path.posix.extname(pathname)) return null;
  const file = path.resolve(root, `.${path.posix.normalize(pathname)}`);
  return file.startsWith(root + path.sep) ? file : null;
}

/** Whether an address is in the bundle's own folders, where a file that is not there is an error and not a route. */
export const isBundled = (url: URL): boolean => /^\/(_expo|assets)\//.test(url.pathname);

/** What the page's bridge needs before the page's own scripts: what react-native-webview puts in on a phone. */
export const PAGE_BRIDGE = `<script>(function(){
window.axiboardComputer=true;
window.ReactNativeWebView={postMessage:function(m){parent.postMessage({axiboardPage:String(m)},'*');}};
window.addEventListener('message',function(e){if(e.source===parent&&e.data&&typeof e.data.axiboardRun==='string')(0,eval)(e.data.axiboardRun);});
})();</script>`;

/** `html` with the bridge before anything else in it. */
export function withBridge(html: string): string {
  const head = /<head[^>]*>/i.exec(html) ?? /<html[^>]*>/i.exec(html) ?? /<!doctype[^>]*>/i.exec(html);
  const at = head ? head.index + head[0].length : 0;
  return html.slice(0, at) + PAGE_BRIDGE + html.slice(at);
}

/** The app's path for a pairing link opened on this computer (axiboard://pair?d=…), or null for anything else. */
export function pathOfLink(link: unknown): string | null {
  if (typeof link !== 'string') return null;
  const match = /^axiboard:\/\/pair\/?\?(?:.*&)?d=([A-Za-z0-9_-]{1,8192})(?:&|$)/.exec(link.trim());
  return match ? `/pair?d=${match[1]}` : null;
}

/** The pairing link among a program's arguments (Windows and Linux start the app with it). */
export const linkAmong = (args: readonly string[]): string | null => args.map(pathOfLink).find((found) => found !== null) ?? null;
