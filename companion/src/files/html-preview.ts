// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An HTML file as a page to look at. It is a stranger's page: its scripts run with no origin and no way to the app or to the
// computer, it asks nothing of any server by itself, and what it takes from the network comes over https alone. The pictures
// and styles of its own folder are not here, and do not show.

const POLICY = ["default-src 'none'", "script-src 'unsafe-inline' https:", 'img-src data: blob: https:', "style-src 'unsafe-inline' https:", 'font-src data: https:', 'media-src data: https:', "connect-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');

/** The page with its limits before anything else in it: a policy holds from where it is read on. */
export function isolatedPage(html: string): string {
  const body = html.replace(/^\uFEFF?\s*<!doctype[^>]*>/i, '');
  return `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1">${body}`;
}
