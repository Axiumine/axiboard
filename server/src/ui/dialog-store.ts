// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Dialogs of the contract: what was asked waits its turn, one dialog on screen at a time; notices go by themselves.
import type { Choice, Dialogs, OtherYes, PromptVerb } from './contract';
import { createStore, type Store } from './store';

export type Asked =
  | { readonly id: number; readonly kind: 'confirm'; readonly title: string; readonly text: string; readonly yes: string; readonly no: string; readonly other: OtherYes | undefined; readonly danger: boolean; readonly allows: boolean; readonly answer: (yes: boolean) => void }
  | { readonly id: number; readonly kind: 'prompt'; readonly title: string; readonly label: string; readonly initial: string; readonly multiline: boolean; readonly secret: boolean; readonly verb: PromptVerb; readonly answer: (text: string | null) => void }
  | {
      readonly id: number;
      readonly kind: 'pick';
      readonly title: string;
      readonly choices: readonly Choice[];
      readonly initial: string | undefined;
      readonly typed: ((text: string) => Choice | null) | undefined;
      readonly answer: (id: string | null) => void;
    }
  /** An error too long for a line: it is read in a box of its own, which takes the keys until it is closed. */
  | { readonly id: number; readonly kind: 'report'; readonly title: string; readonly text: string; readonly answer: () => void };

export interface Notice {
  readonly text: string;
  readonly kind: 'info' | 'hint' | 'error';
}

/** How long a notice that is no error stays. */
export const NOTICE_MS = 4000;

/** An error over either is not a line: over what is on screen it would hide its own first words, and what is behind it. */
const MOST_CHARS = 300;
const MOST_LINES = 5;

const isLong = (text: string): boolean => text.length > MOST_CHARS || text.split('\n').length > MOST_LINES;

export interface DialogHost {
  readonly dialogs: Dialogs;
  /** What waits to be answered, the one on screen first. */
  readonly asked: Store<readonly Asked[]>;
  readonly notice: Store<Notice | null>;
  /** Takes an error or a hint away: the next key does. */
  readonly dismiss: () => void;
  /** Answers no to everything, as when the interface closes. */
  readonly close: () => void;
}

type Make<T> = (id: number, answer: (value: T) => void) => Asked;

/** Puts a question in the queue; its answer takes it out again. */
function queue(asked: Store<readonly Asked[]>) {
  let ids = 0;
  const leave = (id: number): void => asked.set((was) => was.filter((one) => one.id !== id));
  const enter = <T>(make: Make<T>, resolve: (value: T) => void): void => {
    const id = ++ids;
    const question = make(id, (value) => {
      leave(id);
      resolve(value);
    });
    asked.set((was) => [...was, question]);
  };
  return <T>(make: Make<T>): Promise<T> => new Promise<T>((resolve) => enter(make, resolve));
}

type Ask = ReturnType<typeof queue>;

/** Shows a long error in its box; one that is open already takes the new words, so that boxes do not pile up. */
function reports(asked: Store<readonly Asked[]>, ask: Ask): (text: string) => void {
  return (text) => {
    const open = asked.get().find((one) => one.kind === 'report');
    if (open) asked.set((was) => was.map((one) => (one === open ? { ...open, text } : one)));
    else void ask<null>((id, answer) => ({ id, answer: () => answer(null), kind: 'report', title: 'Error', text }));
  };
}

function notices(notice: Store<Notice | null>, report: (text: string) => void): Dialogs['notice'] {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (text, kind = 'info') => {
    clearTimeout(timer);
    if (kind === 'error' && isLong(text)) {
      notice.set(() => null);
      report(text);
      return;
    }
    const mine: Notice = { text, kind };
    notice.set(() => mine);
    if (kind !== 'error') {
      timer = setTimeout(() => notice.set((was) => (was === mine ? null : was)), NOTICE_MS);
      timer.unref();
    }
  };
}

export function createDialogHost(): DialogHost {
  const asked = createStore<readonly Asked[]>([]);
  const notice = createStore<Notice | null>(null);
  const ask = queue(asked);
  const dialogs: Dialogs = {
    confirm: ({ title, text, yes = 'Yes', no = 'No', other, danger = false, allows = false }) => ask<boolean>((id, answer) => ({ id, answer, kind: 'confirm', title, text, yes, no, other, danger, allows })),
    prompt: ({ title, verb, label = '', initial = '', multiline = false, secret = false }) => ask<string | null>((id, answer) => ({ id, answer, kind: 'prompt', title, label, initial, multiline, secret, verb })),
    pick: ({ title, choices, initial, typed }) => ask<string | null>((id, answer) => ({ id, answer, kind: 'pick', title, choices, initial, typed })),
    notice: notices(notice, reports(asked, ask)),
  };
  return {
    dialogs,
    asked,
    notice,
    dismiss: () => notice.set((was) => (was && was.kind !== 'info' ? null : was)),
    close: () => {
      for (const one of asked.get()) {
        if (one.kind === 'confirm') one.answer(false);
        else if (one.kind === 'report') one.answer();
        else one.answer(null);
      }
    },
  };
}
