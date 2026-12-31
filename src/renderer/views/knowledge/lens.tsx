// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Lens view (legacy project-knowledge-lens.js): the Lens,
// codebase-memory-mcp's own web UI (the 3D graph, Galaxy, Architecture, ADR, Coverage,
// System), served by its daemon on 127.0.0.1 without a login.
//
// The Lens refuses to be framed (frame-ancestors 'none'), so it is a <webview> in a
// session of its own, which main lets load http on 127.0.0.1 only (web-page.js). The
// page is redrawn whole at every projects-changed, and a webview that is moved or made
// again reloads; so there is one webview, on document.body, laid over a slot the view
// draws, and hidden when the slot is gone (another tab, view or project). React never
// owns it: it is made here, imperatively, in a host that never moves.
//
// The Lens has its own green: it takes the app's accent colour instead (the script of
// lens-recolor.ts, run in its page), and its title reads LENS.
import { useLayoutEffect, useRef } from 'react';
import type { MouseEvent, RefObject } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { ThemeWindow } from '../../theme/types';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import { textOr } from '../../../common/unknown-values';
import type { KnLensInfo } from '../../../common/ipc/knowledge-api';
import { KnIcon, KnNotice } from './components';
import { pageDeps } from './page-deps';
import { KN_LENS_RECOLOR_SOURCE } from './lens-recolor';
import type { KnowledgeViewProps } from './registry';
import { knCall, knLensState, knRedraw, knState, knToastError } from './state';
import type { KnLensData, KnProject } from './state';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { appendToPageBody } from '../../ui/overlay-target';

export const KN_LENS_PARTITION = 'persist:cbm-lens';

// The Lens's header says "CBM Lens": text alone, so the brand's own text is
// hidden and LENS drawn in its place, with nothing in its page changed.
export const KN_LENS_CSS = `
.atlas-brand { font-size: 0 !important; gap: 0 !important; }
.atlas-brand::before { content: 'LENS'; font-size: 15px; }
.atlas-brand-beta { font-size: 10px !important; margin-left: 8px; }
`;

/** What the tab calls on Electron's <webview>: its methods are there once Electron made it one. */
interface KnWebview extends HTMLElement {
  insertCSS?(css: string): Promise<unknown>;
  executeJavaScript?(code: string): Promise<unknown>;
  reload?(): void;
}

interface KnLensHost {
  host: HTMLDivElement | null;
  webview: KnWebview | null;
  url: string | null;
  slot: HTMLElement | null;
  timer: ReturnType<typeof setInterval> | null;
  ready: boolean;
}

/** The one Lens of the page (legacy knLens). */
export const knLens: KnLensHost = { host: null, webview: null, url: null, slot: null, timer: null, ready: false };

/** The listener that keeps the Lens over its slot when a window is resized (heard in both windows). */
let stopLensResize: (() => void) | null = null;

/** Forget the Lens of the page (tests that load a page again): its host, webview, timer and listeners. */
export function knLensReset(): void {
  if (knLens.timer) clearInterval(knLens.timer);
  window.removeEventListener('accent-color-changed', knLensTheme);
  window.removeEventListener('app-theme-changed', knLensTheme);
  stopLensResize?.();
  stopLensResize = null;
  knLens.host?.remove();
  Object.assign(knLens, { host: null, webview: null, url: null, slot: null, timer: null, ready: false });
}

/** The script that gives the Lens the app's accent and, for a dark theme, its greys. */
export function knLensCode(accent: string, shades: { background: string; foreground: string } | null): string {
  return `window.__axLensRecolor = ${KN_LENS_RECOLOR_SOURCE}; window.__axLensRecolor(${JSON.stringify(accent)}, ${JSON.stringify(shades)});`;
}

/** A dark app theme's greys for the Lens: its graph is drawn for a dark page, so with a light theme the Lens stays dark. */
function knLensShades(page: ThemeWindow): { background: string; foreground: string } | null {
  const appTheme = page.AppTheme;
  const theme = appTheme ? appTheme.current() : null;
  const themes = page.AppThemes;
  const regions = theme && themes && !themes.isLight(theme) ? themes.regionColors(theme) : null;
  return regions ? { background: regions.background, foreground: regions.foreground } : null;
}

/** Give the Lens the app's accent, a dark app theme's greys and its own title: at each load, and when either changes. */
export function knLensTheme(): void {
  const webview = knLens.webview;
  if (!webview || !knLens.ready) return;
  const page: ThemeWindow = window;
  const accentColor = page.AccentColor;
  const accent = accentColor ? accentColor.current() : '#8088ff';
  const code = knLensCode(accent, knLensShades(page));
  try {
    webview.executeJavaScript?.(code).catch(() => {});
  } catch {
    /* the page is not there */
  }
}

/** Over the Lens: what is wrong with its page, and a button that loads it again (made when needed; a webview that is gone stays blank). */
function knLensSay(host: HTMLElement, webview: KnWebview, text: string): void {
  let box = host.querySelector<HTMLElement>('.kn-lens-error');
  if (!box) {
    const own = host.ownerDocument;
    const made = own.createElement('div');
    made.className = 'web-page-error kn-lens-error';
    made.setAttribute('role', 'alert');
    const actions = own.createElement('span');
    actions.className = 'web-page-error-actions';
    const reload = own.createElement('button');
    reload.type = 'button';
    reload.className = 'ws-btn ws-btn--sm';
    reload.dataset.knAct = 'lens-reload';
    reload.textContent = 'Reload';
    reload.addEventListener('click', () => {
      made.remove();
      try {
        webview.reload?.();
      } catch {
        /* not attached yet */
      }
    });
    actions.append(reload);
    made.append(own.createElement('p'), actions);
    host.append(made);
    box = made;
  }
  present(box.querySelector('p'), 'message of the Lens').textContent = text;
}

/** A Lens page whose process died says so, and the message goes when it loads again. */
function knLensWatch(host: HTMLElement, webview: KnWebview): void {
  const clear = () => host.querySelector('.kn-lens-error')?.remove();
  // A process that ended on its own (clean-exit) leaves nothing wrong. The reason is in the event's details.
  webview.addEventListener('render-process-gone', (e) => {
    if ((e as Event & { details?: { reason?: string } }).details?.reason !== 'clean-exit') knLensSay(host, webview, 'The Lens stopped working.');
  });
  webview.addEventListener('dom-ready', clear);
}

export function knLensHost(): HTMLDivElement {
  if (knLens.host) return knLens.host;
  const host = document.createElement('div');
  host.className = 'kn-lens-host';
  host.hidden = true;
  const webview: KnWebview = document.createElement('webview');
  webview.setAttribute('partition', KN_LENS_PARTITION);
  webview.className = 'kn-lens-webview';
  host.appendChild(webview);
  // Not an overlay: it stays in this page's body.
  appendToPageBody(host);
  knLens.host = host;
  knLens.webview = webview;
  knLensWatch(host, webview);
  webview.addEventListener('dom-ready', () => {
    knLens.ready = true;
    try {
      webview.insertCSS?.(KN_LENS_CSS).catch(() => {});
    } catch {
      /* the page is not there */
    }
    knLensTheme();
    // The Lens draws its workspaces after its scripts run.
    setTimeout(knLensTheme, 1500);
  });
  window.addEventListener('accent-color-changed', knLensTheme);
  window.addEventListener('app-theme-changed', knLensTheme);
  stopLensResize?.();
  stopLensResize = listenOnBothWindows('window', 'resize', knLensPlace);
  return host;
}

/** Lay the webview over the slot, or hide it when the slot is gone. */
export function knLensPlace(): void {
  const host = knLens.host;
  if (!host) return;
  const slot = knLens.slot;
  const rect = slot && slot.isConnected ? slot.getBoundingClientRect() : null;
  if (!rect || rect.width < 2 || rect.height < 2) {
    host.hidden = true;
    if (knLens.timer) clearInterval(knLens.timer);
    knLens.timer = null;
    return;
  }
  host.hidden = false;
  Object.assign(host.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  // A slot can go without an event this file hears (the page redrawn, a tab
  // switched): look again while the Lens shows.
  if (!knLens.timer) knLens.timer = setInterval(knLensPlace, 300);
}

export function knLensShow(slot: HTMLElement, url: string): void {
  knLensHost();
  knLens.slot = slot;
  if (knLens.url !== url) {
    knLens.url = url;
    knLens.ready = false;
    knLens.webview?.setAttribute('src', url);
  }
  knLensPlace();
}

async function knLoadLens(project: KnProject, folder: string, d: KnLensData): Promise<void> {
  d.loading = true;
  const r = await knCall('knowledgeLens', project.id, folder, d.workspace);
  d.loading = false;
  const failed = maybe(r)?.error;
  d.error = failed || null;
  d.info = failed ? null : r;
}

const LENS_WARNING = 'The Lens has no login: any program on this computer can open it, and through it read every indexed project and start or delete indexes. It listens on 127.0.0.1 only; never publish its port through a tunnel.';

function LensRetry({ onRetry }: Readonly<{ onRetry: () => void }>) {
  return (
    <button type="button" className="ws-btn" data-kn-act="retry" onClick={onRetry}>
      <KnIcon name="refresh" size={12} />
      <span>Try again</span>
    </button>
  );
}

interface LensMissingProps {
  d: KnLensData;
  onRetry: () => void;
  onEnable: (e: MouseEvent<HTMLButtonElement>) => void;
}

/** What stands instead of the Lens: it is being looked for, was not reached, is off, or does not answer. */
function LensMissing({ d, onRetry, onEnable }: Readonly<LensMissingProps>) {
  const info = d.info;
  if (!d.info && !d.loading && !d.error)
    return (
      <div className="kn-page">
        <div className="kn-loading">Looking for the Lens…</div>
      </div>
    );
  if (d.error || !info) {
    return (
      <div className="kn-page">
        <KnNotice title="The Lens could not be reached" text={textOr(d.error)} actions={<LensRetry onRetry={onRetry} />} />
      </div>
    );
  }
  if (!info.enabled) {
    return (
      <div className="kn-page">
        <KnNotice
          title="The Lens is off"
          text={`The Lens is codebase-memory-mcp's own view of the graph: a 3D map of the whole codebase (Galaxy), the architecture, the decision record, coverage and the daemon. ${LENS_WARNING}`}
          actions={
            <button type="button" className="ws-btn ws-btn--primary" data-kn-act="enable" onClick={onEnable}>
              Turn the Lens on
            </button>
          }
        />
      </div>
    );
  }
  return (
    <div className="kn-page">
      <KnNotice
        title={`The Lens is not answering on port ${info.port}`}
        text={"codebase-memory-mcp's daemon serves it, and reads this setting when it starts. The daemon is shared with your agents' sessions: it starts again, with the Lens, once they have all ended. Another program may also hold the port; change it in Settings › Node Knowledge."}
        actions={<LensRetry onRetry={onRetry} />}
      />
    </div>
  );
}

/** The bar over the Lens and the slot it is laid on. The Lens has its own bar of workspaces (Explore, Galaxy, Architecture…). */
function LensFrame({ info, slot }: Readonly<{ info: KnLensInfo; slot: RefObject<HTMLDivElement | null> }>) {
  return (
    <div className="kn-lens">
      <div className="kn-lens-bar">
        <span className="ws-help">
          {info.project ? (
            <>
              Lens on <span className="kn-mono">{info.project}</span>
              {`, served by codebase-memory-mcp on port ${info.port}`}
            </>
          ) : (
            'This folder is not indexed yet: the Lens opens on its own project list.'
          )}
        </span>
        <span className="kn-spacer" />
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-kn-act="reload"
          title="Reload the Lens"
          onClick={() => {
            try {
              knLens.webview?.reload?.();
            } catch {
              /* not attached yet */
            }
          }}
        >
          <KnIcon name="refresh" size={11} />
        </button>
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-kn-act="browser"
          title={LENS_WARNING}
          onClick={() => {
            void window.api.openExternal(info.url);
          }}
        >
          <KnIcon name="globe" size={11} />
          <span>Open in the browser</span>
        </button>
      </div>
      <div className="kn-lens-slot" data-kn-lens-slot="" ref={slot} />
    </div>
  );
}

/** The Lens to lay on the page: what is known of it, when it is on and answers. */
function liveLens(d: KnLensData) {
  const info = d.info;
  return !d.error && info && info.enabled && info.reachable ? info : null;
}

/** The Lens view: the registered component of 'lens' (legacy renderKnowledgeLens). */
export function KnowledgeLens({ project, folder, state, hostRef, redraw }: Readonly<KnowledgeViewProps>) {
  const d = knLensState(state, folder);
  const slot = useRef<HTMLDivElement | null>(null);
  const live = liveLens(d);

  // The first look: ask for the Lens, then draw again (legacy: only if the view is still there).
  useLayoutEffect(() => {
    if (!(!d.info && !d.loading && !d.error)) return;
    void knLoadLens(project, folder, d).then(() => {
      if (hostRef.current?.isConnected) redraw();
    });
  });
  // The webview goes over the slot the view drew.
  useLayoutEffect(() => {
    if (live && slot.current) knLensShow(slot.current, live.url);
  });

  const retry = () => {
    d.info = null;
    d.error = null;
    redraw();
  };
  const enable = async (e: MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget;
    button.disabled = true;
    const r = await knCall('setKnowledgeConfig', 'ui_enabled', 'true');
    // Legacy: `e.currentTarget.disabled = false` here threw (currentTarget is gone after the await), so the
    // button stayed disabled after the alert. The golden keeps it so; no exception now.
    if (knToastError(r)) return;
    d.info = null;
    redraw();
  };

  if (live) return <LensFrame info={live} slot={slot} />;
  return (
    <LensMissing
      d={d}
      onRetry={retry}
      onEnable={(e) => {
        void enable(e);
      }}
    />
  );
}

/** Open the Lens view on a folder, at one of its workspaces (from elsewhere in the tab). */
export function knOpenLens(project: KnProject, folder: string, workspace?: string): void {
  const s = knState(project);
  const d = knLensState(s, folder);
  d.workspace = KnowledgeModel.LENS_WORKSPACES.find((w) => w.id === workspace)?.id ?? 'galaxy';
  d.info = null;
  s.folder = folder;
  s.view = 'lens';
  if (pageDeps.projectTab(project) !== 'knowledge') pageDeps.showProjectTab(project, 'knowledge');
  else knRedraw(project);
}
