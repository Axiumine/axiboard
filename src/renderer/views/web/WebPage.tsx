// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page on GitHub inside the app (web-page-view.js and
// web-window.js) in React: in a panel over the Pull Requests view
// (openWebPagePanel) or in a window of its own (web-window.html). Both are one
// <webview> in a session of its own, made by the code in its slot, never by
// React, with a toolbar: Back, Forward, Reload, the address, Copy the address,
// Open in a window of its own (the panel), Open in the browser and Close (the
// panel); the window has its pin there too. Its goldens
// (testing/golden/r3/__goldens__/web-*.json) pin it.
import * as React from 'react';
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { OverlayPortal } from '../../ui/overlay-target';
import { setupWindowPin } from '../../ui/tool-window';
import { activeElementInPage, containsInPage, listenOnBothWindows } from '../sidebar/owner-document';

export const WEB_PAGE_PARTITION = 'persist:github-web';

const svg = (s: number, body: React.ReactNode, strokeWidth = '2', join = true) => (
  <svg width={String(s)} height={String(s)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" {...(join ? { strokeLinejoin: 'round' } : {})}>{body}</svg>
);
export const WEB_ICONS = {
  back: (s = 14) => svg(s, <path d="m15 18-6-6 6-6" />, '2.2'),
  forward: (s = 14) => svg(s, <path d="m9 6 6 6-6 6" />, '2.2'),
  reload: (s = 14) => svg(s, <><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></>),
  stop: (s = 14) => svg(s, <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>, '2.2', false),
  link: (s = 14) => svg(s, <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>),
  check: (s = 14) => svg(s, <path d="M20 6 9 17l-5-5" />, '2.4'),
  popOut: (s = 14) => svg(s, <><path d="M14 3h7v7" /><path d="M21 3l-9 9" /><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" /></>),
  globe: (s = 14) => svg(s, <><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>),
  close: (s = 14) => svg(s, <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>, '2.2', false),
};

/** An address the page can show inside the app: https, as main allows (web-page.js isWebPageUrl). */
export function webPageCanShow(url: unknown): url is string {
  if (typeof url !== 'string' || !url || url.length > 2048) return false;
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}

type WebApi = { openExternal?: (url: string) => void; writeClipboard?: (text: string) => void; openWebWindow?: (url: string, title: string) => void };
const api = (): WebApi | undefined => window.api;

/** Electron's <webview>, as far as the page drives it. */
type WebView = HTMLElement & { canGoBack(): boolean; canGoForward(): boolean; goBack(): void; goForward(): void; reload(): void; stop(): void };
/** A <webview>'s methods are Electron's, there once it is on the page: its tag is what can be checked. */
const isWebView = (el: HTMLElement): el is WebView => el.localName === 'webview';
/** As utils do for blur: an element that can take the focus. */
const canFocus = (el: Element): el is Element & { focus(): void } => 'focus' in el && typeof el.focus === 'function';
type WebEvent = Event & { url?: string; isMainFrame?: boolean; title?: string; errorCode?: number; errorDescription?: string; validatedURL?: string; details?: { reason?: string } };

/** What a page that did not open says. */
export function webPageErrorText(description?: string): string {
  return description ? `The page did not open: ${description}.` : 'The page did not open.';
}

/** The error's content: why, Try again and Open in the browser. */
export function WebPageError({ text, onRetry, onBrowser }: { text: string; onRetry?: () => void; onBrowser?: () => void }): React.ReactElement {
  return (
    <>
      <p>{text}</p>
      <span className="web-page-error-actions">
        <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={onRetry}>Try again</button>
        <button type="button" className="ws-btn ws-btn--sm" data-act="error-browser" onClick={onBrowser}>Open in the browser</button>
      </span>
    </>
  );
}

const PAGE_GONE_TEXT = 'The page stopped working.';

/**
 * What goes wrong in a page that was shown: its load fails or its process dies. Each leaves the page blank, so each
 * shows the error, whose Try again loads it once more.
 */
function watchPageFailures(
  on: (type: string, fn: (e: WebEvent) => void) => void,
  setAddress: (url: string | undefined) => void,
  setError: React.Dispatch<React.SetStateAction<string | null>>,
): void {
  on('did-fail-load', (e) => {
    // -3 is a load given up for another (a click while loading): not an error.
    if (!e.isMainFrame || e.errorCode === -3) return;
    if (e.validatedURL) setAddress(e.validatedURL);
    setError(webPageErrorText(e.errorDescription));
  });
  // A process that ended on its own (clean-exit) leaves nothing wrong. The reason is in the event's details.
  on('render-process-gone', (e) => { if (e.details?.reason !== 'clean-exit') setError(PAGE_GONE_TEXT); });
}

export type WebPageHandle = { view: HTMLElement | null; readonly url: string; focus(): void };

/** The toolbar and the page, drawn in `container` (which carries the class web-page). */
export function WebPage({ container, url, title = '', inWindow = false, onClose = null, handle }: {
  container: HTMLElement; url: string; title?: string; inWindow?: boolean; onClose?: (() => void) | null; handle?: (h: WebPageHandle) => void;
}): React.ReactElement {
  const body = React.useRef<HTMLDivElement>(null);
  const address = React.useRef<HTMLInputElement>(null);
  const pin = React.useRef<HTMLButtonElement>(null);
  const viewRef = React.useRef<WebView | null>(null);
  const current = React.useRef(url);
  const loadingRef = React.useRef(false);
  const [nav, setNav] = React.useState({ back: false, forward: false });
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useLayoutEffect(() => {
    // One webview for the page's life (StrictMode runs this twice in development).
    if (viewRef.current) return;
    container.classList.add('web-page');
    // The session first, before the source: a webview takes them as it attaches.
    const view = present([document.createElement('webview')].find(isWebView), 'webview');
    view.className = 'web-page-view';
    view.setAttribute('partition', WEB_PAGE_PARTITION);
    // window.open and target=_blank reach main, which sends them to the browser.
    view.setAttribute('allowpopups', '');
    view.setAttribute('src', url);
    present(body.current, 'page body').prepend(view);
    viewRef.current = view;
    let ready = false;
    const setAddress = (next: string | undefined) => {
      if (!next) return;
      current.current = next;
      if (address.current) address.current.value = next;
    };
    const showNav = () => {
      if (!ready) return;
      try { setNav({ back: !!view.canGoBack(), forward: !!view.canGoForward() }); } catch { /* as the legacy view */ }
    };
    const loadingTo = (on: boolean) => {
      loadingRef.current = on;
      container.classList.toggle('is-loading', on);
      setLoading(on);
    };
    const on = (type: string, fn: (e: WebEvent) => void) => view.addEventListener(type, fn as EventListener);
    on('dom-ready', () => { ready = true; showNav(); });
    on('did-navigate', (e) => { setAddress(e.url); setError(null); showNav(); });
    on('did-navigate-in-page', (e) => { if (e.isMainFrame) { setAddress(e.url); showNav(); } });
    on('page-title-updated', (e) => { if (inWindow && e.title) document.title = e.title; });
    on('did-start-loading', () => loadingTo(true));
    on('did-stop-loading', () => { loadingTo(false); showNav(); });
    watchPageFailures(on, setAddress, setError);
    address.current?.addEventListener('focus', () => address.current?.select());
    if (inWindow) setupWindowPin(pin.current);
    handle?.({ view, get url() { return current.current; }, focus: () => view.focus() });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const view = () => present(viewRef.current, 'webview');
  const hideError = () => setError(null);
  const btn = (act: string, label: string, icon: React.ReactNode, onClick: () => void, disabled = false) => (
    <button type="button" className={`web-page-btn${act === 'copy' && copied ? ' is-done' : ''}`} data-act={act} title={label} aria-label={label} disabled={disabled} onClick={onClick}>{icon}</button>
  );
  const reloadLabel = loading ? 'Stop' : 'Reload';
  return (
    <>
      <div className="web-page-bar">
        {inWindow
          ? <button id="tool-window-pin" className="tool-window-btn web-page-pin" type="button" aria-pressed="false" ref={pin}></button>
          : <span className="web-page-title" title={title}>{title}</span>}
        <span className="web-page-group" role="group" aria-label="Navigation">
          {btn('back', 'Back', WEB_ICONS.back(), () => { try { if (view().canGoBack()) view().goBack(); } catch { /* as the legacy view */ } }, !nav.back)}
          {btn('forward', 'Forward', WEB_ICONS.forward(), () => { try { if (view().canGoForward()) view().goForward(); } catch { /* as the legacy view */ } }, !nav.forward)}
          {btn('reload', reloadLabel, loading ? WEB_ICONS.stop() : WEB_ICONS.reload(), () => {
            try {
              if (loadingRef.current) view().stop();
              else { hideError(); view().reload(); }
            } catch { /* as the legacy view */ }
          })}
        </span>
        <input className="web-page-address" data-role="address" type="text" readOnly spellCheck={false} aria-label="Address" defaultValue={url} ref={address} />
        <span className="web-page-group" role="group" aria-label="Page">
          {btn('copy', 'Copy the address', copied ? WEB_ICONS.check() : WEB_ICONS.link(), () => {
            api()?.writeClipboard?.(current.current);
            if (copyTimer.current) clearTimeout(copyTimer.current);
            setCopied(true);
            copyTimer.current = setTimeout(() => setCopied(false), 1200);
          })}
          {inWindow ? null : btn('window', 'Open in a window of its own', WEB_ICONS.popOut(), () => { api()?.openWebWindow?.(current.current, title); if (onClose) onClose(); })}
          {btn('browser', 'Open in the browser', WEB_ICONS.globe(), () => api()?.openExternal?.(current.current))}
          {inWindow ? null : btn('close', 'Close (Esc)', WEB_ICONS.close(), () => { if (onClose) onClose(); })}
        </span>
        <span className="web-page-progress" aria-hidden="true"></span>
      </div>
      <div className="web-page-body" ref={body}>
        <div className="web-page-error" role="alert" hidden={!error}>
          {error ? (
            <WebPageError text={error} onRetry={() => { hideError(); view().reload(); }} onBrowser={() => api()?.openExternal?.(current.current)} />
          ) : null}
        </div>
      </div>
    </>
  );
}

/**
 * The page in a panel over the window, nearly as large as it. A click outside
 * does nothing; Close and Escape close it. One at a time.
 */
export function openWebPagePanel({ url, title = '' }: { url?: string; title?: string } = {}): { close(): void; page: WebPageHandle | null } | null {
  if (!webPageCanShow(url)) {
    if (/^https?:\/\//i.test(String(url || ''))) api()?.openExternal?.(String(url));
    return null;
  }
  for (const open of [...openPanels]) open();
  const opener = activeElementInPage();
  // The panel's React root is an element of its own, never in the page: the overlay is portalled to the end of the body.
  const root = document.createElement('div');
  let panel: HTMLDivElement | null = null;

  let closed = false;
  let stopKeys: (() => void) | null = null;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  function close() {
    if (closed) return;
    closed = true;
    openPanels.delete(close);
    stopKeys?.();
    unmountIsland(root, { sync: true });
    if (opener && canFocus(opener) && containsInPage(opener)) opener.focus();
  }
  openPanels.add(close);
  stopKeys = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
  let page: WebPageHandle | null = null;
  mountIsland(root, (
    <OverlayPortal kind="dialog">
      <WebPagePanel url={url} title={title} onClose={close} handle={(h) => { page = h; }} panelRef={(el) => { panel = el; }} />
    </OverlayPortal>
  ), { sync: true });
  (panel as HTMLDivElement | null)?.focus();
  return { close, page };
}

/** The panels open now, by their close (a new one closes them). */
const openPanels = new Set<() => void>();

/** The overlay and its dialog; the page is drawn once the dialog is there (WebPage takes it as its container). */
function WebPagePanel({ url, title, onClose, handle, panelRef }: {
  url: string; title: string; onClose(): void; handle(h: WebPageHandle): void; panelRef(el: HTMLDivElement | null): void;
}) {
  const [panel, setPanel] = React.useState<HTMLDivElement | null>(null);
  const ref = React.useCallback((el: HTMLDivElement | null) => { panelRef(el); setPanel(el); }, [panelRef]);
  return (
    <div className="web-page-overlay" data-react-owned="">
      <div ref={ref} className="web-page-panel" role="dialog" aria-modal="true" aria-label={title || 'Pull request'} tabIndex={-1}>
        {panel ? <WebPage container={panel} url={url} title={title} onClose={onClose} handle={handle} /> : null}
      </div>
    </div>
  );
}

/** web-window.html: the address and the title come in the query. */
export function mountWebWindow(root: HTMLElement, mount: (el: HTMLElement, element: React.ReactElement) => void = (el, element) => mountIsland(el, element, { sync: true })): void {
  const params = new URLSearchParams(location.search);
  const url = params.get('url') || '';
  const title = params.get('title') || '';
  if (title) document.title = title;
  if (!webPageCanShow(url)) {
    mount(root, <p className="web-window-empty">This address cannot be shown here.</p>);
    return;
  }
  let page: WebPageHandle | null = null;
  mount(root, <WebPage container={root} url={url} title={title} inWindow handle={(h) => { page = h; }} />);
  (page as WebPageHandle | null)?.focus();
}
