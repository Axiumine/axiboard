// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A page whose process crashed leaves a blank window, and one that hangs leaves
// a window that does not answer. Every web contents is watched here, through the
// events of the app: what happened is logged with its reason and exit code, a
// window whose page crashed loads it again (at most three times in five minutes,
// then the user decides), and a window that stops answering offers Wait or Reload
// until the page answers again, when the question goes by itself; so it does when
// the page dies instead, and the crash is then handled as any other.
//
// Sessions live in the main process, not in a page: reloading the main window
// stops nothing, and its renderer picks the running terminals up again (its
// first load restores the windows of their own once, 'did-finish-load' in
// main.ts). A <webview> guest is only logged here: its panel handles it.
import type { App, BrowserWindow, Dialog, RenderProcessGoneDetails, WebContents } from 'electron';
import { attempt } from './steps';

const MAX_RELOADS = 3;
const WITHIN_MS = 5 * 60 * 1000;

export interface PageCrashDeps {
  app: Pick<App, 'on' | 'quit'>;
  dialog: Pick<Dialog, 'showMessageBox'>;
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
  windowOf: (page: WebContents) => BrowserWindow | null;
  isQuitting: () => boolean;
  now?: () => number;
}

/** What a page is, for the log: its kind and the page file it shows, with no query (it may name a folder or carry a token). */
function describePage(page: WebContents): string {
  let file = '';
  try {
    const { pathname } = new URL(page.getURL());
    file = pathname.slice(pathname.lastIndexOf('/') + 1);
  } catch {
    /* no page yet */
  }
  const named = file ? ` (${file})` : '';
  return `${page.getType()} ${page.id}${named}`;
}

class PageWatch {
  private readonly deps: PageCrashDeps;
  private readonly reloads = new WeakMap<BrowserWindow, number[]>();
  /** The windows with a question open: there is only one at a time for each. */
  private readonly asking = new WeakSet<BrowserWindow>();
  /** The question about a page that does not answer, with the way to take it back when the page answers or dies. */
  private readonly askers = new WeakMap<WebContents, { abort: AbortController; win: BrowserWindow }>();

  constructor(deps: PageCrashDeps) {
    this.deps = deps;
  }

  private now(): number {
    return (this.deps.now ?? (() => Date.now()))();
  }

  /** The window of a page that is one of the app's own, when the app is not quitting and no question is open for it. */
  private windowToBringBack(page: WebContents): BrowserWindow | null {
    if (page.getType() !== 'window' || this.deps.isQuitting()) return null;
    const win = this.deps.windowOf(page);
    return win && !win.isDestroyed() && !this.asking.has(win) ? win : null;
  }

  private async giveUp(win: BrowserWindow, page: WebContents): Promise<void> {
    this.asking.add(win);
    try {
      const { response } = await this.deps.dialog.showMessageBox(win, {
        type: 'error',
        message: 'This window keeps crashing',
        detail: `Its page stopped ${MAX_RELOADS} times in the last 5 minutes. Reload it again, or quit Axiboard. Sessions that run inside Axiboard stop when it quits.`,
        buttons: ['Reload', 'Quit'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      this.reloads.set(win, []);
      if (response === 1) this.deps.app.quit();
      else if (!page.isDestroyed()) page.reload();
    } finally {
      this.asking.delete(win);
    }
  }

  /** Takes back the question about a page that did not answer, and frees its window for the next one. */
  private withdrawHangQuestion(page: WebContents): void {
    const asker = this.askers.get(page);
    if (!asker) return;
    this.askers.delete(page);
    this.asking.delete(asker.win);
    asker.abort.abort();
  }

  crashed(page: WebContents, details: RenderProcessGoneDetails): void {
    const { log } = this.deps;
    log.error(`[page] ${describePage(page)} is gone: ${details.reason}, exit code ${details.exitCode}`);
    // A box about a page that does not answer is moot now, and its window is not "busy": the crash is handled as any other.
    this.withdrawHangQuestion(page);
    const win = details.reason === 'clean-exit' ? null : this.windowToBringBack(page);
    if (!win) return;
    const at = this.now();
    const recent = (this.reloads.get(win) ?? []).filter((time) => at - time < WITHIN_MS);
    if (recent.length >= MAX_RELOADS) {
      attempt(log, 'page', 'the question about a window that keeps crashing', () => this.giveUp(win, page));
      return;
    }
    this.reloads.set(win, [...recent, at]);
    log.info(`[page] ${describePage(page)} loads again (${recent.length + 1} of ${MAX_RELOADS})`);
    attempt(log, 'page', 'the reload after a crash', () => {
      page.reload();
    });
  }

  private async askAboutHang(page: WebContents, win: BrowserWindow): Promise<void> {
    const asker = { abort: new AbortController(), win };
    this.askers.set(page, asker);
    this.asking.add(win);
    try {
      const { response } = await this.deps.dialog.showMessageBox(win, {
        type: 'warning',
        message: 'This window is not responding',
        detail: 'Wait for it, or reload its page: a reload stops what the page is doing, and text in it that is not saved may be lost.',
        buttons: ['Wait', 'Reload'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        signal: asker.abort.signal,
      });
      // A question taken back (the page answered or died) has no answer to act on: the crash path has the page.
      if (response === 1 && this.askers.get(page) === asker) this.reloadAfterHang(page);
    } finally {
      if (this.askers.get(page) === asker) {
        this.askers.delete(page);
        this.asking.delete(win);
      }
    }
  }

  /** Ends a page's process, which is a crash like any other: the page loads again in a new one (crashed, above). A dead page just loads. */
  private reloadAfterHang(page: WebContents): void {
    if (page.isDestroyed()) return;
    if (page.isCrashed()) page.reload();
    else page.forcefullyCrashRenderer();
  }

  hung(page: WebContents): void {
    const { log } = this.deps;
    log.warn(`[page] ${describePage(page)} does not respond`);
    const win = this.windowToBringBack(page);
    if (win) attempt(log, 'page', 'the question about a window that does not respond', () => this.askAboutHang(page, win));
  }

  answers(page: WebContents): void {
    this.deps.log.info(`[page] ${describePage(page)} responds again`);
    this.withdrawHangQuestion(page);
  }
}

export function watchPages(deps: PageCrashDeps): void {
  const { app, log } = deps;
  const watch = new PageWatch(deps);
  app.on('render-process-gone', (_event, page, details) => {
    watch.crashed(page, details);
  });
  app.on('child-process-gone', (_event, details) => {
    const name = details.name ? ` ${details.name}` : '';
    log.error(`[page] the ${details.type} process${name} is gone: ${details.reason}, exit code ${details.exitCode}`);
  });
  app.on('web-contents-created', (_event, page) => {
    page.on('unresponsive', () => {
      watch.hung(page);
    });
    page.on('responsive', () => {
      watch.answers(page);
    });
  });
}
