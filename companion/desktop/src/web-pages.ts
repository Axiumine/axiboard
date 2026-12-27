// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A page of GitHub in the app (a pull request's), in a <webview>: https only,
// in a session of its own that keeps GitHub's sign-in, sandboxed, with no Node
// and no preload, whatever the page that made it asked for. As the desktop app
// does (src/main/web-page.ts there).

export const WEB_PARTITION = 'persist:github-web';
const WEB_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

export function isWebPageUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url || url.length > 2048) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Sets the preferences a <webview> attaches with; false when it must not attach. */
export function guardWebview(webPreferences: Record<string, unknown>, params: { partition?: string; src?: string }): boolean {
  delete webPreferences.preload;
  delete webPreferences.preloadURL;
  Object.assign(webPreferences, {
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
  });
  return params.partition === WEB_PARTITION && isWebPageUrl(params.src);
}

/** What a page of GitHub may load: nothing of this computer, whoever asks (the page that made the <webview> can send it anywhere). */
export function webPageMayLoad(url: string): boolean {
  try {
    return ['https:', 'wss:', 'data:', 'blob:', 'about:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

export const webPagePermission = (permission: string): boolean => WEB_PERMISSIONS.has(permission);

/** An address the system's browser may open. */
export function isBrowserUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 8192) return false;
  try {
    return ['https:', 'http:', 'mailto:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
