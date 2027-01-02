// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages with changes nothing keeps a copy of: a project's Overview composed and not saved (src/renderer/views/overview/edit)
// and the documents edited and not saved (src/renderer/documents): so before their window closes or the app quits they ask the user whether to save it, and say if they may go.
import type { BrowserWindow, Event, WebContents } from 'electron';
import type { IpcMainLike } from '../ipc/handler-types';

/**
 * How long a page has to say that it got the question. One that does not is hung: there is nobody to ask, and nothing left to
 * save. A computer at work can stop a page that is well for some seconds.
 */
const ACK_MS = 10_000;

/** How a kind of page says it has changes, is asked, and answers. */
export interface UnsavedChannels {
  set: string;
  asked: string;
  answer: string;
}

const OVERVIEW: UnsavedChannels = { set: 'set-overview-unsaved', asked: 'overview-close-asked', answer: 'answer-overview-close' };
export const DOCUMENTS: UnsavedChannels = { set: 'set-documents-unsaved', asked: 'documents-close-asked', answer: 'answer-documents-close' };

interface Sent {
  sender: WebContents;
}

interface Question {
  answer: Promise<boolean>;
  settle: (goes: boolean) => void;
  /** It ends when the page did not answer at all. */
  timer: ReturnType<typeof setTimeout>;
}

export class UnsavedOverviews {
  readonly #windowOf: (page: WebContents) => BrowserWindow | null;
  readonly #ackMs: number;
  readonly #channels: UnsavedChannels;
  readonly #unsaved = new Set<WebContents>();
  /** The pages whose window is listened to. */
  readonly #followed = new WeakSet<WebContents>();
  readonly #questions = new Map<WebContents, Question>();

  constructor(ipcMain: Pick<IpcMainLike, 'on'>, windowOf: (page: WebContents) => BrowserWindow | null, ackMs = ACK_MS, channels = OVERVIEW) {
    this.#channels = channels;
    this.#windowOf = windowOf;
    this.#ackMs = ackMs;
    ipcMain.on(channels.set, ({ sender }: Sent, unsaved: unknown) => {
      if (unsaved === true) this.#follow(sender);
      else this.#unsaved.delete(sender);
    });
    // 'asking' says that the user is being asked, for as long as it takes; then whether the page may go.
    ipcMain.on(channels.answer, ({ sender }: Sent, answer: unknown) => {
      const question = this.#questions.get(sender);
      if (!question) return;
      clearTimeout(question.timer);
      if (answer !== 'asking') question.settle(answer === true);
    });
  }

  has(page: WebContents): boolean {
    return this.#unsaved.has(page);
  }

  anyUnsaved(): boolean {
    return this.#unsaved.size > 0;
  }

  /** Before the app goes: every page asks in turn. False when the user keeps one. */
  async settle(): Promise<boolean> {
    for (const page of [...this.#unsaved]) {
      this.#windowOf(page)?.show();
      if (!(await this.#ask(page))) return false;
    }
    return true;
  }

  #follow(page: WebContents): void {
    this.#unsaved.add(page);
    if (this.#followed.has(page)) return;
    this.#followed.add(page);
    const forget = (): void => {
      this.#unsaved.delete(page);
      this.#questions.get(page)?.settle(true);
    };
    page.on('destroyed', forget);
    page.on('render-process-gone', forget);
    page.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) forget();
    });
    const win = this.#windowOf(page);
    win?.on('close', (event) => {
      this.#hold(event, win, page);
    });
  }

  /** The window closes once its page has asked. */
  #hold(event: Pick<Event, 'defaultPrevented' | 'preventDefault'>, win: BrowserWindow, page: WebContents): void {
    if (event.defaultPrevented || !this.#unsaved.has(page)) return;
    event.preventDefault();
    void this.#ask(page).then((goes) => {
      if (goes && !win.isDestroyed()) win.close();
    });
  }

  /** Whether the page may go; from then on it has nothing unsaved. */
  #ask(page: WebContents): Promise<boolean> {
    const asked = this.#questions.get(page);
    if (asked) return asked.answer;
    let settle: (goes: boolean) => void = () => {};
    const answer = new Promise<boolean>((resolve) => {
      settle = resolve;
    }).then((goes) => {
      clearTimeout(question.timer);
      this.#questions.delete(page);
      if (goes) this.#unsaved.delete(page);
      return goes;
    });
    const question: Question = {
      answer,
      settle: (goes) => {
        settle(goes);
      },
      timer: setTimeout(() => {
        settle(true);
      }, this.#ackMs),
    };
    this.#questions.set(page, question);
    page.send(this.#channels.asked);
    return answer;
  }
}
