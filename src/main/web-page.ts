// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page on GitHub shown inside the app: in a panel over the
// Pull Requests view, or in a window of its own (src/renderer/views/web,
// src/renderer/web-window.html), through a <webview>. This is what main allows such
// a page: https only, its own persistent session (so GitHub's sign-in stays
// from one start to the next, apart from the app's own pages), no preload and
// no Node, a sandbox, and no permissions but the clipboard and full screen.
// A link that asks for a new window goes to the system browser.
//
// The Node Knowledge tab's Lens (codebase-memory-mcp's own web UI, which a
// frame cannot show: it sends frame-ancestors 'none') is the other page a
// <webview> may hold: http on 127.0.0.1 only, in a session of its own.

export const WEB_PARTITION = 'persist:github-web';
export const LENS_PARTITION = 'persist:cbm-lens';
/** The pages that the sessions' programs serve on this computer: what they keep goes when the app quits. */
export const LOCAL_PARTITION = 'local-pages';
const LENS_HOSTS = new Set(['127.0.0.1', 'localhost']);
export const WEB_URL_MAX = 2048;
// GitHub's "Copy" buttons write the clipboard; a video may go full screen.
const WEB_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

/** A web address such a page may load: a valid https one, not too long. */
export function isWebPageUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url || url.length > WEB_URL_MAX) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

const isOwnPort = (port: number): boolean => Number.isInteger(port) && port >= 1024 && port <= 65535;

/** The Lens on this computer: http to 127.0.0.1 or localhost, on a port of its own. */
export function isLensUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url || url.length > WEB_URL_MAX) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && LENS_HOSTS.has(u.hostname) && isOwnPort(Number(u.port)) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** A page served on this computer: http or https to localhost or 127.0.0.1, with no name and password in it. */
export function isLocalPageUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url || url.length > WEB_URL_MAX) return false;
  try {
    const { protocol, hostname, username, password } = new URL(url);
    return ['http:', 'https:'].includes(protocol) && LENS_HOSTS.has(hostname) && !username && !password;
  } catch {
    return false;
  }
}

/** Whether a page of this partition may load `url`. */
function allowedIn(partition: unknown, url: unknown): boolean {
  if (partition === WEB_PARTITION) return isWebPageUrl(url);
  if (partition === LENS_PARTITION) return isLensUrl(url);
  if (partition === LOCAL_PARTITION) return isLocalPageUrl(url);
  return false;
}

/** The parts of will-attach-webview's params this module reads. */
interface WebviewAttachParams {
  partition?: string;
  src?: string;
}

/**
 * Set the preferences a <webview> attaches with (will-attach-webview), whatever
 * the page that made it asked for; false when it must not attach at all:
 * another session than the web pages' own, or a source that is not https.
 */
export function guardWebviewAttach(webPreferences: Record<string, unknown> | null | undefined, params: WebviewAttachParams | null | undefined): boolean {
  if (webPreferences && typeof webPreferences === 'object') {
    delete webPreferences.preload;
    delete webPreferences.preloadURL;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
  }
  return !!params && allowedIn(params.partition, params.src);
}

export function webPagePermission(permission: string): boolean {
  return WEB_PERMISSIONS.has(permission);
}

/** The parts of a webview's context-menu params this module reads. */
interface WebPageMenuParams {
  linkURL?: unknown;
  pageURL?: unknown;
  isEditable?: boolean;
  selectionText?: string;
}

interface WebPageMenuActions {
  openExternal: (url: string) => void;
  copy: (text: string) => void;
}

/** One entry of the menu: a labelled action, a separator or a role. */
export type WebPageMenuItem = { label: string; click: () => void } | { type: 'separator' } | { role: 'cut' | 'copy' | 'paste' | 'selectAll' };

/** The items for the link that was clicked; none for no link. */
function linkItems(linkURL: unknown, { openExternal, copy }: WebPageMenuActions): WebPageMenuItem[] {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored prefix, with nothing repeated
  const link = typeof linkURL === 'string' && /^https?:\/\//i.test(linkURL) ? linkURL : '';
  if (!link) return [];
  return [
    { label: 'Open Link in the Browser', click: () => openExternal(link) },
    { label: 'Copy Link Address', click: () => copy(link) },
  ];
}

/** The editing items: all of them in a field, Copy for a selection outside one. */
function editItems({ isEditable, selectionText }: WebPageMenuParams): WebPageMenuItem[] {
  if (isEditable) return [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }];
  return selectionText ? [{ role: 'copy' }] : [];
}

/** The items for the page itself; none for one that is not on the web. */
function pageItems(pageURL: unknown, { openExternal, copy }: WebPageMenuActions): WebPageMenuItem[] {
  const page = typeof pageURL === 'string' && isWebPageUrl(pageURL) ? pageURL : '';
  if (!page) return [];
  return [
    { label: 'Open Page in the Browser', click: () => openExternal(page) },
    { label: 'Copy Page Address', click: () => copy(page) },
  ];
}

/** The items of the menu a right click opens on such a page. */
export function webPageMenuItems(params: WebPageMenuParams = {}, actions: WebPageMenuActions): WebPageMenuItem[] {
  const groups = [linkItems(params.linkURL, actions), editItems(params), pageItems(params.pageURL, actions)].filter((group) => group.length);
  // A separator between one group and the next.
  return groups.flatMap((group, at): WebPageMenuItem[] => (at ? [{ type: 'separator' }, ...group] : group));
}

/** A web contents of Electron, as far as this module drives it. */
interface WebPageContents {
  getType(): string;
  session: unknown;
  on(event: 'will-attach-webview', listener: (event: PreventableEvent, webPreferences: Record<string, unknown>, params: WebviewAttachParams | null | undefined) => void): void;
  on(event: 'will-navigate' | 'will-redirect', listener: (event: PreventableEvent, url: string) => void): void;
  on(event: 'context-menu', listener: (event: unknown, params: WebPageMenuParams) => void): void;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
}

interface PreventableEvent {
  preventDefault(): void;
}

/** An Electron session, as far as the web pages' permissions need it. */
interface WebPageSession {
  setPermissionRequestHandler(handler: (contents: unknown, permission: string, callback: (granted: boolean) => void) => void): void;
  setPermissionCheckHandler(handler: (contents: unknown, permission: string) => boolean): void;
}

interface WebPageSetup {
  app: { on(event: 'web-contents-created', listener: (event: unknown, contents: WebPageContents) => void): void };
  session: { fromPartition(partition: string): WebPageSession };
  shell: { openExternal(url: string): Promise<void> };
  clipboard: { writeText(text: string): void };
  Menu: { buildFromTemplate(items: WebPageMenuItem[]): { popup(): void } };
  log?: { warn?: (...args: unknown[]) => void };
}

/**
 * Watch every <webview> the app's pages make, and set up the web pages' session.
 * @public app/lifecycle-boot.ts calls it on the module object that main.ts hands it, which Knip does not follow.
 */
export function setupWebPages({ app, session, shell, clipboard, Menu, log }: WebPageSetup): void {
  const openExternal = (url: string) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
  };
  const own = new Map<unknown, (url: string) => boolean>([
    [session.fromPartition(LENS_PARTITION), isLensUrl],
    [session.fromPartition(LOCAL_PARTITION), isLocalPageUrl],
  ]);
  const mayLoad = (contents: WebPageContents, url: string): boolean => (own.get(contents.session) ?? isWebPageUrl)(url);
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, webPreferences, params) => {
      if (guardWebviewAttach(webPreferences, params)) return;
      event.preventDefault();
      log?.warn?.('[web-page] refused a webview', params && params.partition, params && String(params.src).slice(0, 200));
    });
    if (contents.getType() !== 'webview') return;
    contents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: 'deny' };
    });
    // A GitHub page stays on https, the Lens and a session's page on this computer;
    // any other address goes to the browser.
    contents.on('will-navigate', (event, url) => {
      if (mayLoad(contents, url)) return;
      event.preventDefault();
      openExternal(url);
    });
    // A server that redirects elsewhere is held to the same rule.
    contents.on('will-redirect', (event, url) => {
      if (mayLoad(contents, url)) return;
      event.preventDefault();
    });
    contents.on('context-menu', (_e, params) => {
      const items = webPageMenuItems(params, { openExternal, copy: (text) => clipboard.writeText(text) });
      if (items.length) Menu.buildFromTemplate(items).popup();
    });
  });
  const ses = session.fromPartition(WEB_PARTITION);
  ses.setPermissionRequestHandler((_contents, permission, callback) => callback(webPagePermission(permission)));
  ses.setPermissionCheckHandler((_contents, permission) => webPagePermission(permission));
  for (const ownSession of [LENS_PARTITION, LOCAL_PARTITION].map((partition) => session.fromPartition(partition))) {
    ownSession.setPermissionRequestHandler((_contents, permission, callback) => callback(lensPermission(permission)));
    ownSession.setPermissionCheckHandler((_contents, permission) => lensPermission(permission));
  }
}

/** The Lens, and a session's page, may copy to the clipboard; nothing else (no camera, location, notifications). */
export function lensPermission(permission: string): boolean {
  return permission === 'clipboard-sanitized-write';
}
