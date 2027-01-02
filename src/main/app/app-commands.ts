// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the app, run from the main process for the user, who did not
// press their keys: "Settings", "the next session", "go to that project". Only the
// harmless ones (src/common/shortcuts/app-commands.ts), whoever asks. The page
// does them, as it does for the keys and the palette
// (src/renderer/app/shortcuts/asked-commands.ts), and says whether it could.
import type { BrowserWindow, WebContents } from 'electron';
import { isOfMainWindow, whyRefused } from '../../common/shortcuts/app-commands';
import type { AppCommand, AppCommandDone, AskedAppCommand } from '../../common/shortcuts/app-commands';
import type { IpcMainLike } from '../ipc/handler-types';

/** 'no-place': nothing was done, and nothing will be. There is nothing to do it on where the user is, or a dialog is open, or it would ask something first, or no window answers. */
export type AppCommandAnswer = { outcome: 'done' | 'no-place' } | { outcome: 'refused'; why: string };

/** A window of the app, as far as this asks it. */
type AppWindow = Pick<BrowserWindow, 'isDestroyed' | 'webContents'>;

export interface AppCommandsDeps {
  ipcMain: Pick<IpcMainLike, 'on'>;
  mainWindow: () => AppWindow | null | undefined;
  /** The window of the app that has the keyboard, when one has it. */
  focusedWindow: () => AppWindow | null;
  /** Whether a page is a project's or a session's own window. */
  isPlace: (page: WebContents) => boolean;
  bringForward: { call(win: AppWindow): void }['call'];
}

interface Waiting {
  page: WebContents;
  answered: (isDone: AppCommandDone) => void;
}

const ANSWER_WITHIN_MS = 2000;

export class AppCommands {
  readonly #deps: AppCommandsDeps;
  readonly #answerMs: number;
  readonly #waiting = new Map<number, Waiting>();
  #asked = 0;

  constructor(deps: AppCommandsDeps, answerMs: number = ANSWER_WITHIN_MS) {
    this.#deps = deps;
    this.#answerMs = answerMs;
    deps.ipcMain.on('answer-app-command', ({ sender }: { sender: WebContents }, id: number, isDone: unknown) => {
      if (this.#waiting.get(id)?.page === sender) this.answer(id, isDone);
    });
  }

  /** Whether the command `id`, which was asked for, was done: from its page, or from the terminal of Axiboard Server, which is no page. */
  answer(id: number, isDone: unknown): void {
    this.#waiting.get(id)?.answered(isDone === true || isDone === 'in-sidebar' ? isDone : false);
  }

  async run(command: AppCommand): Promise<AppCommandAnswer> {
    const why = whyRefused(command);
    if (why !== null) return { outcome: 'refused', why };
    const win = this.#windowFor(command);
    if (!win || win.isDestroyed()) return { outcome: 'no-place' };
    const { bringForward, focusedWindow } = this.#deps;
    const before = focusedWindow();
    const isDone = await this.#ask(win.webContents, command);
    if (!isDone) return { outcome: 'no-place' };
    const now = focusedWindow();
    // A command that put a window of its own in front leaves it there, and so does one done in the detached sidebar, whose window the page brought forward.
    if (isDone !== 'in-sidebar' && now === before && now !== win && !win.isDestroyed()) bringForward(win);
    return { outcome: 'done' };
  }

  /** The window the user is in, or the main one: for what only that one has, and when the user is in none of the app's. */
  #windowFor(command: AppCommand): AppWindow | null | undefined {
    const { focusedWindow, isPlace, mainWindow } = this.#deps;
    const focused = isOfMainWindow(command) ? null : focusedWindow();
    return focused && isPlace(focused.webContents) ? focused : mainWindow();
  }

  #ask(page: WebContents, command: AppCommand): Promise<AppCommandDone> {
    this.#asked += 1;
    const id = this.#asked;
    return new Promise((resolve) => {
      const answered = (isDone: AppCommandDone): void => {
        clearTimeout(timer);
        this.#waiting.delete(id);
        resolve(isDone);
      };
      const timer = setTimeout(answered, this.#answerMs, false);
      this.#waiting.set(id, { page, answered });
      // The page begins it in the first half of the wait or not at all: what it began later it might not say in time.
      page.send('app-command-asked', id, { ...command, until: Date.now() + this.#answerMs / 2 } satisfies AskedAppCommand);
    });
  }
}
