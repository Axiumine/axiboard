// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked before text would be lost, as a window closes, the app quits or
// an update is installed. An editor keeps a copy of its unsaved text
// (file-drafts.ts): only one that could not be written is asked about
// (viewer-panel.ts stops its window's unload). An untitled file has no copy:
// each one with text asks (untitled-window.ts), and Cancel keeps the app open.
// So do an Overview composed and not saved and a document edited and not saved
// (unsaved-overviews.ts); a page loaded again cannot wait for that, and is asked
// about here.
import type { BrowserWindow, WebContents } from 'electron';
import { DOCUMENTS, UnsavedOverviews } from './unsaved-overviews';
import type { Stoppable, UnsavedCloseDeps, UnsavedCloseLike } from './untitled-types';

const LOSING = {
  type: 'warning' as const,
  message: 'Your unsaved changes could not be kept',
  detail: 'Axiboard could not write a copy of them. Keep it open and save the files, or they are lost.',
  buttons: ['Keep Open', 'Close Anyway'],
  defaultId: 0,
  cancelId: 0,
  noLink: true,
};

const LOSING_OVERVIEW = {
  ...LOSING,
  message: 'The Overview has changes that are not saved',
  detail: 'Done saves them. Without it, they are lost when the page is loaded again.',
  buttons: ['Keep Editing', 'Lose Them'],
};

const LOSING_DOCUMENTS = {
  ...LOSING,
  message: 'Some documents have changes that are not saved',
  detail: 'Loading the page again loses them.',
  buttons: ['Keep Editing', 'Lose Them'],
};

class UnsavedClose implements UnsavedCloseLike {
  /** The user agreed to lose the drafts that could not be written. */
  private discard = false;
  private readonly deps: UnsavedCloseDeps;
  private readonly overviews: UnsavedOverviews;
  private readonly documents: UnsavedOverviews;

  constructor(deps: UnsavedCloseDeps) {
    this.deps = deps;
    this.overviews = new UnsavedOverviews(deps.ipcMain, deps.windowOf);
    this.documents = new UnsavedOverviews(deps.ipcMain, deps.windowOf, undefined, DOCUMENTS);
    deps.app.on('web-contents-created', (_event, contents) => {
      deps.untitled.hear(contents);
      contents.on('will-prevent-unload', (event) => {
        // A web page shown inside the app keeps its own question.
        if (contents.getType() !== 'window') return;
        // preventDefault here lets the window go, against the page's wish to stay.
        if (this.discard || this.mayUnload(contents)) event.preventDefault();
        else deps.stay();
      });
    });
  }

  private mayUnload(page: WebContents): boolean {
    const { windowOf, drafts } = this.deps;
    const win = windowOf(page);
    const held = [...(this.overviews.has(page) ? [LOSING_OVERVIEW] : []), ...(this.documents.has(page) ? [LOSING_DOCUMENTS] : [])];
    if (!held.length) return this.confirmLosing(win);
    return held.every((box) => this.confirmLosing(win, box)) && (drafts.failed().length === 0 || this.confirmLosing(win));
  }

  private confirmLosing(win: BrowserWindow | null, box = LOSING): boolean {
    const { dialog } = this.deps;
    return (win && !win.isDestroyed() ? dialog.showMessageBoxSync(win, box) : dialog.showMessageBoxSync(box)) === 1;
  }

  private anyUnsaved(): boolean {
    return this.deps.untitled.anyUnsaved() || this.overviews.anyUnsaved() || this.documents.anyUnsaved();
  }

  /** Every untitled file and every Overview is asked about in turn. False when the user keeps one. */
  private async settle(): Promise<boolean> {
    return (await this.deps.untitled.settle()) && (await this.overviews.settle()) && this.documents.settle();
  }

  /** Before the app quits: false when it stays, for good or until the untitled files and the Overviews are settled. */
  mayQuit(event: Stoppable): boolean {
    const { app, drafts, mainWindow, stay } = this.deps;
    if (this.anyUnsaved())
      void this.settle().then((settled) => {
        if (settled) app.quit();
      });
    else {
      this.discard ||= drafts.failed().length === 0 ? false : this.confirmLosing(mainWindow());
      if (this.discard || drafts.failed().length === 0) return true;
    }
    event.preventDefault();
    stay();
    return false;
  }

  /** The main window takes the others with it: it closes once the untitled files and the Overviews are settled. */
  hold(win: BrowserWindow): void {
    win.on('close', (event) => {
      if (event.defaultPrevented || !this.anyUnsaved()) return;
      event.preventDefault();
      void this.settle().then((settled) => {
        if (settled && !win.isDestroyed()) win.close();
      });
    });
  }

  /** An update closes every window to install itself. */
  async thenInstall(install: () => void): Promise<void> {
    if (await this.settle()) install();
  }
}

Object.assign(module, { exports: { UnsavedClose } }); // module.exports itself would be untyped (`any`)
