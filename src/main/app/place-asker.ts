// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the user is in a window, asked of its page, which alone knows
// (src/renderer/app/nav/current-place.ts): the folder, where the Save dialog of
// a new untitled file starts, and what is in front, for read_axiboard.
import type { BrowserWindow, WebContents } from 'electron';
import type { IpcMainLike } from '../ipc/handler-types';
import type { PlaceInFront } from '../manage/manage-types';
import { fieldsIn } from '../../common/unknown-values';

export interface WhereTheUserIs {
  folder: unknown;
  place: PlaceInFront | null;
}

const ASK_MS = 1000;
const MAX = 200;
const NOWHERE: WhereTheUserIs = { folder: null, place: null };

const isShort = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX;

/** A page's answer with only what it may say. */
function placeFrom(given: unknown): PlaceInFront | null {
  const { view, ...more } = fieldsIn(given);
  if (!isShort(view)) return null;
  return { view, ...Object.fromEntries(['sessionId', 'projectId', 'tab'].filter((key) => isShort(more[key])).map((key) => [key, more[key]])) };
}

export class PlaceAsker {
  private readonly waiting = new Map<number, (answer: WhereTheUserIs) => void>();
  private readonly askMs: number;
  private asked = 0;

  constructor(ipcMain: Pick<IpcMainLike, 'on'>, askMs: number = ASK_MS) {
    this.askMs = askMs;
    ipcMain.on('answer-place-folder', (_event: unknown, id: number, folder: unknown, place: unknown) => {
      this.answer(id, { folder, place: placeFrom(place) });
    });
  }

  private answer(id: number, answer: WhereTheUserIs): void {
    this.waiting.get(id)?.(answer);
    this.waiting.delete(id);
  }

  ask(page: Pick<WebContents, 'send'>): Promise<WhereTheUserIs> {
    this.asked += 1;
    const id = this.asked;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.answer(id, NOWHERE);
      }, this.askMs);
      this.waiting.set(id, (answer) => {
        clearTimeout(timer);
        resolve(answer);
      });
      page.send('place-folder-asked', id);
    });
  }

  /** What `win` has in front, or null when it is closed or does not answer. */
  async inFront(win: BrowserWindow | null): Promise<PlaceInFront | null> {
    return win && !win.isDestroyed() ? (await this.ask(win.webContents)).place : null;
  }
}
