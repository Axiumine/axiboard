// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new untitled file, in a window of its own: an empty editor
// (src/renderer/views/viewer/untitled-window.tsx) whose text is in no file
// until the user saves it where the system's Save dialog says; from then on
// the window is that file's (file-window.ts). The shortcut is heard here, in
// every page of the app, before the page: a terminal, an editor in Vim mode
// and a web page have it too. The dialog starts in the folder the user is in as
// they save: asked of the window the shortcut came from, then of the main one
// (src/renderer/app/nav/current-place.ts), else the projects' folder.
// Closing one with text in it asks its page first, and so does quitting.
import type { BrowserWindow, Input, WebContents } from 'electron';
import { statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import type { Press } from '../../common/shortcuts/keys';
import type { UntitledSaved } from '../../common/ipc/untitled-api';
import type { IpcMainLike } from '../ipc/handler-types';
import type { UntitledDeps, UntitledWindowsLike } from './untitled-types';

const ASK_MS = 1000;
/** How long a page has to say it got the question about its text, before the user is asked in its place. */
const ACK_MS = 3000;
/** After the user chose to wait, how many times as long until the question comes again. */
const WAIT_AGAIN = 10;

interface Untitled {
  win: BrowserWindow;
  number: number;
  from: WebContents;
  dirty: boolean;
  /** The question its page is asking before it closes, and how its answer comes. */
  asked: Promise<boolean> | null;
  answer?: (goes: boolean) => void;
  /** The page's word that it got the question. */
  acknowledge?: () => void;
}

interface Asked { sender: WebContents }

const pressOf = ({ key, code, meta, control, alt, shift }: Input): Press => ({ key, code, metaKey: meta, ctrlKey: control, altKey: alt, shiftKey: shift });

/** Whether `event` settles within `ms`. */
function settlesWithin(ms: number, event: Promise<unknown>): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { resolve(false); }, ms);
    void event.then(() => { clearTimeout(timer); resolve(true); });
  });
}

function isFolder(folder: unknown): folder is string {
  try { return typeof folder === 'string' && isAbsolute(folder) && statSync(folder).isDirectory(); } catch { return false; }
}

/** Where the user is, asked of the pages that know. */
class FolderAsker {
  private readonly waiting = new Map<number, (folder: unknown) => void>();
  private asked = 0;
  private readonly deps: UntitledDeps;

  constructor(deps: UntitledDeps) {
    this.deps = deps;
  }

  answer(id: number, folder: unknown): void {
    this.waiting.get(id)?.(folder);
    this.waiting.delete(id);
  }

  private ask(page: WebContents): Promise<unknown> {
    this.asked += 1;
    const id = this.asked;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.answer(id, null); }, this.deps.askMs ?? ASK_MS);
      this.waiting.set(id, (folder) => { clearTimeout(timer); resolve(folder); });
      page.send('place-folder-asked', id);
    });
  }

  async startFolder(from: WebContents): Promise<string> {
    const { isPlace, projectsRoot } = this.deps;
    const main = this.deps.mainWindow();
    const pages = new Set<WebContents>();
    if (!from.isDestroyed() && isPlace(from)) pages.add(from);
    if (main && !main.isDestroyed()) pages.add(main.webContents);
    for (const page of pages) {
      const folder = await this.ask(page);
      if (isFolder(folder)) return folder;
    }
    const root = projectsRoot();
    return isFolder(root) ? root : homedir();
  }
}

class UntitledWindows implements UntitledWindowsLike {
  private readonly open = new Map<WebContents, Untitled>();
  private readonly folders: FolderAsker;
  private readonly deps: UntitledDeps;

  constructor(ipcMain: IpcMainLike, deps: UntitledDeps) {
    this.deps = deps;
    this.folders = new FolderAsker(deps);
    ipcMain.on('set-untitled-dirty', ({ sender }: Asked, dirty: unknown) => {
      const file = this.open.get(sender);
      if (file) file.dirty = dirty === true;
    });
    ipcMain.handle('save-untitled-file', ({ sender }: Asked, text: unknown) => this.save(sender, text));
    ipcMain.on('ack-untitled-close', ({ sender }: Asked) => { this.open.get(sender)?.acknowledge?.(); });
    ipcMain.on('answer-untitled-close', ({ sender }: Asked, goes: unknown) => { this.open.get(sender)?.answer?.(goes === true); });
    ipcMain.on('answer-place-folder', (_event: Asked, id: number, folder: unknown) => { this.folders.answer(id, folder); });
  }

  /** The shortcut, in a page that was just made. */
  hear(page: WebContents): void {
    page.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !this.deps.isFor('new-untitled-file', pressOf(input), page)) return;
      event.preventDefault();
      if (!input.isAutoRepeat) this.openOne(page);
    });
  }

  private unsaved(): Untitled[] {
    return [...this.open.values()].filter(({ dirty }) => dirty);
  }

  anyUnsaved(): boolean {
    return this.unsaved().length > 0;
  }

  /** Before the app goes: every window with unsaved text asks in turn. False when the user keeps one. */
  async settle(): Promise<boolean> {
    for (const file of this.unsaved()) {
      file.win.show();
      if (!await this.leave(file)) return false;
    }
    return true;
  }

  private openOne(from: WebContents): void {
    const used = new Set([...this.open.values()].map(({ number }) => number));
    let number = 1;
    while (used.has(number)) number += 1;
    const name = `Untitled-${number}`;
    const win = this.deps.files.openWindow(name, { untitled: name });
    const page = win.webContents;
    const file: Untitled = { win, number, from, dirty: false, asked: null };
    this.open.set(page, file);
    win.on('close', (event) => {
      if (!this.open.get(page)?.dirty) return;
      event.preventDefault();
      void this.leave(file);
    });
    win.on('closed', () => {
      this.open.delete(page);
      file.answer?.(true);
    });
  }

  /**
   * The window goes, once its page has asked about its text; false when the user keeps it. The page may be asking
   * the user, and that wait has no end: but it says at once that it got the question (a hung page does not), and
   * without that word the user is asked here, with a native box, whether to wait or to close it.
   */
  private async leave(file: Untitled): Promise<boolean> {
    const page = file.win.webContents;
    if (!file.asked && !page.isCrashed()) {
      file.asked = new Promise<boolean>((resolve) => { file.answer = resolve; });
      page.send('untitled-close-asked');
      void this.insistOnAnAcknowledgement(file, file.asked);
    }
    const goes = file.asked ? await file.asked : true;
    file.asked = null;
    if (goes && !file.win.isDestroyed()) file.win.destroy();
    return goes;
  }

  private async insistOnAnAcknowledgement(file: Untitled, asked: Promise<boolean>): Promise<void> {
    const heard = Promise.race([new Promise<void>((resolve) => { file.acknowledge = resolve; }), asked]);
    const ms = this.deps.ackMs ?? ACK_MS;
    let within = ms;
    while (!await settlesWithin(within, heard)) {
      if (await this.closeAnyway(file, heard)) {
        file.answer?.(true);
        return;
      }
      within = ms * WAIT_AGAIN;
    }
  }

  /** Whether the user wants the window closed though its page does not answer; the box goes by itself when the page does. */
  private async closeAnyway(file: Untitled, until: Promise<unknown>): Promise<boolean> {
    if (file.win.isDestroyed()) return false;
    const stop = new AbortController();
    void until.then(() => { stop.abort(); });
    const { response } = await this.deps.dialog.showMessageBox(file.win, {
      type: 'warning',
      message: `Untitled-${file.number} is not answering`,
      detail: 'Its page has not answered the question about its text, and nothing keeps a copy of text that is in no file: close it anyway, and the text is lost.',
      buttons: ['Wait', 'Close Anyway'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      signal: stop.signal,
    });
    return response === 1;
  }

  private async save(page: WebContents, text: unknown): Promise<UntitledSaved> {
    const file = this.open.get(page);
    if (!file) return { ok: false, error: 'This window has no untitled file.' };
    const defaultPath = join(await this.folders.startFolder(file.from), `Untitled-${file.number}.md`);
    const { canceled, filePath } = await this.deps.dialog.showSaveDialog(file.win, { title: 'Save As', defaultPath, properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (canceled || !filePath) return { canceled: true };
    try { writeFileSync(filePath, String(text), 'utf8'); } catch (err) { return { ok: false, error: (err as Error).message }; }
    this.open.delete(page);
    this.deps.files.shows(file.win, filePath);
    file.answer?.(true);
    return { ok: true, filePath };
  }
}

module.exports = { UntitledWindows };
