// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page inside the app (web-page-view.js, web-window.js)
// against its React rewrite: the toolbar (Back, Forward, Reload/Stop, the
// address, Copy, Open in a window, Open in the browser, Close), the <webview>
// (made by the code, never by React: a recording stand-in here, its events
// sent by the test), the error with Try again, the panel over index.html and
// the window of its own. Goldens: testing/golden/r3/__goldens__/web-*.json,
// captured from the legacy view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/web/web.golden.test.tsx
/// <reference types="node" />
import { test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r3/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const PR = 'https://github.com/acme/demo-shop/pull/7';

export interface View {
  document: Document;
  window: Record<string, unknown> & { Event: typeof Event };
  fake: { take(): { method: string; args: unknown[] }[] };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  run(fn: (win: View['window']) => unknown): Promise<unknown>;
  tick(ms: number): Promise<void>;
}

/** Gives the page's <webview> the methods Electron's has, recording into `log`; history from `nav`. */
function arm(view: View, log: unknown[][], nav: { back: boolean; forward: boolean }) {
  const el = view.document.querySelector('webview') as (HTMLElement & Record<string, unknown>) | null;
  if (!el || el.__armed) return el;
  el.__armed = true;
  for (const name of ['goBack', 'goForward', 'reload', 'stop', 'focus']) el[name] = () => { log.push([name]); };
  el.canGoBack = () => nav.back;
  el.canGoForward = () => nav.forward;
  return el;
}

async function fire(view: View, type: string, props: Record<string, unknown> = {}) {
  await view.run(win => {
    const el = (win.document as unknown as Document).querySelector('webview')!;
    const event = new win.Event(type);
    Object.assign(event, props);
    el.dispatchEvent(event);
  });
}

function shot(view: View, log: unknown[][], root: string) {
  const el = view.document.querySelector(root);
  const active = view.document.activeElement as HTMLElement | null;
  return {
    html: el ? golden.normalizeHtml(el) : '',
    title: view.document.title,
    focus: active && active !== view.document.body ? `${active.tagName.toLowerCase()}.${active.className}` : null,
    webview: log.splice(0),
    calls: view.fake.take(),
  };
}

export async function windowScenario(view: View, log: unknown[][]) {
  const nav = { back: false, forward: false };
  arm(view, log, nav);
  const out: Record<string, unknown> = { loaded: shot(view, log, '#web-window') };
  if (!view.document.querySelector('webview')) return out;
  await fire(view, 'did-start-loading');
  out.loading = shot(view, log, '#web-window');
  await view.click('[data-act="reload"]');
  out.stopped = shot(view, log, '#web-window');
  await fire(view, 'dom-ready');
  nav.back = true;
  await fire(view, 'did-navigate', { url: `${PR}/files` });
  await fire(view, 'did-stop-loading');
  out.navigated = shot(view, log, '#web-window');
  await fire(view, 'did-navigate-in-page', { isMainFrame: true, url: `${PR}/files#diff-1` });
  await fire(view, 'did-navigate-in-page', { isMainFrame: false, url: 'https://example.com/frame' });
  await fire(view, 'page-title-updated', { title: 'Fix the <cart> · Pull Request #7' });
  out.inPage = shot(view, log, '#web-window');
  await view.click('[data-act="back"]');
  await view.click('[data-act="forward"]');
  out.backForward = shot(view, log, '#web-window');
  await fire(view, 'did-fail-load', { isMainFrame: true, errorCode: -3 });
  await fire(view, 'did-fail-load', { isMainFrame: true, errorCode: -105, errorDescription: 'ERR_NAME_NOT_RESOLVED', validatedURL: `${PR}/checks` });
  out.failed = shot(view, log, '#web-window');
  await view.click('[data-act="error-browser"]');
  await view.click('[data-act="retry"]');
  out.retried = shot(view, log, '#web-window');
  await view.click('[data-act="copy"]');
  out.copied = shot(view, log, '#web-window');
  await view.tick(1200);
  await view.click('[data-act="browser"]');
  out.copyDone = shot(view, log, '#web-window');
  return out;
}

export async function panelScenario(view: View, log: unknown[][]) {
  const out: Record<string, unknown> = {};
  await view.run(win => (win.openWebPagePanel as (o: object) => unknown)({ url: 'http://example.com/plain', title: 'x' }));
  await view.run(win => (win.openWebPagePanel as (o: object) => unknown)({ url: 'mailto:a@example.com' }));
  out.notShown = { overlays: view.document.querySelectorAll('.web-page-overlay').length, calls: view.fake.take() };
  await view.run(win => (win.openWebPagePanel as (o: object) => unknown)({ url: PR, title: 'Fix the cart' }));
  arm(view, log, { back: false, forward: false });
  out.opened = shot(view, log, 'body > .web-page-overlay');
  await view.keydown('[data-act="reload"]', 'Escape');
  out.escaped = { overlays: view.document.querySelectorAll('.web-page-overlay').length, ...shot(view, log, 'body > .web-page-overlay') };
  await view.run(win => (win.openWebPagePanel as (o: object) => unknown)({ url: PR }));
  await view.run(win => (win.openWebPagePanel as (o: object) => unknown)({ url: `${PR}/files`, title: 'Files' }));
  arm(view, log, { back: false, forward: false });
  out.replaced = { overlays: view.document.querySelectorAll('.web-page-overlay').length, ...shot(view, log, 'body > .web-page-overlay') };
  await view.click('[data-act="window"]');
  out.poppedOut = { overlays: view.document.querySelectorAll('.web-page-overlay').length, ...shot(view, log, 'body > .web-page-overlay') };
  await view.run(win => (win.openWebPagePanel as (o: object) => unknown)({ url: PR, title: 'Again' }));
  await view.click('[data-act="close"]');
  out.closed = { overlays: view.document.querySelectorAll('.web-page-overlay').length, calls: view.fake.take() };
  return out;
}

const WINDOWS: Record<string, string> = {
  window: `http://localhost/web-window.html?url=${encodeURIComponent(PR)}&title=${encodeURIComponent('Fix the cart')}`,
  refused: `http://localhost/web-window.html?url=${encodeURIComponent('http://example.com/x')}`,
};

const reactEntry = path.join(import.meta.dirname, 'WebPage.tsx');
for (const [name, url] of Object.entries(WINDOWS)) {
  test(`web React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const log: unknown[][] = [];
    const { renderWebWindow } = await import('../../../../testing/page-names/views/web/WebPage');
    const react: View & { unmount(): Promise<void> } = await renderWebWindow(golden, { page: 'web-window', url, time: NOW, results: { writeClipboard: () => undefined, openExternal: () => undefined } });
    const out = await windowScenario(react, log);
    await react.unmount();
    golden.matchGolden(`web-${name}`, out, { dir: GOLDENS });
  });
}
test('web React equals legacy: panel', { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
  const log: unknown[][] = [];
  const { renderWebPanel } = await import('../../../../testing/page-names/views/web/WebPage');
  const react: View & { unmount(): Promise<void> } = await renderWebPanel(golden, { page: 'index', scripts: [], time: NOW });
  const out = await panelScenario(react, log);
  await react.unmount();
  golden.matchGolden('web-panel', out, { dir: GOLDENS });
});
