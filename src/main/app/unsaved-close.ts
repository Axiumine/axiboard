// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked before text would be lost, as a window closes, the app quits or
// an update is installed. An editor keeps a copy of its unsaved text
// (file-drafts.ts): only one that could not be written is asked about
// (viewer-panel.ts stops its window's unload). An untitled file has no copy:
// each one with text asks (untitled-window.ts), and Cancel keeps the app open.
import type { BrowserWindow } from 'electron';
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

class UnsavedClose implements UnsavedCloseLike {
  /** The user agreed to lose the drafts that could not be written. */
  private discard = false;
  private readonly deps: UnsavedCloseDeps;

  constructor(deps: UnsavedCloseDeps) {
    this.deps = deps;
    deps.app.on('web-contents-created', (_event, contents) => {
      deps.untitled.hear(contents);
      contents.on('will-prevent-unload', (event) => {
        // A web page shown inside the app keeps its own question.
        if (contents.getType() !== 'window') return;
        // preventDefault here lets the window go, against the page's wish to stay.
        if (this.discard || this.confirmLosingDrafts(deps.windowOf(contents))) event.preventDefault();
        else deps.stay();
      });
    });
  }

  private confirmLosingDrafts(win: BrowserWindow | null): boolean {
    const { dialog } = this.deps;
    return (win && !win.isDestroyed() ? dialog.showMessageBoxSync(win, LOSING) : dialog.showMessageBoxSync(LOSING)) === 1;
  }

  /** Before the app quits: false when it stays, for good or until the untitled files are settled. */
  mayQuit(event: Stoppable): boolean {
    const { app, drafts, untitled, mainWindow, stay } = this.deps;
    if (untitled.anyUnsaved()) void untitled.settle().then((settled) => { if (settled) app.quit(); });
    else {
      this.discard ||= drafts.failed().length === 0 ? false : this.confirmLosingDrafts(mainWindow());
      if (this.discard || drafts.failed().length === 0) return true;
    }
    event.preventDefault();
    stay();
    return false;
  }

  /** The main window takes the others with it: it closes once the untitled files are settled. */
  hold(win: BrowserWindow): void {
    const { untitled } = this.deps;
    win.on('close', (event) => {
      if (event.defaultPrevented || !untitled.anyUnsaved()) return;
      event.preventDefault();
      void untitled.settle().then((settled) => { if (settled && !win.isDestroyed()) win.close(); });
    });
  }

  /** An update closes every window to install itself. */
  async thenInstall(install: () => void): Promise<void> {
    if (await this.deps.untitled.settle()) install();
  }
}

Object.assign(module, { exports: { UnsavedClose } }); // module.exports itself would be untyped (`any`)
