// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A shell that only keeps what it was asked to do, for what runs outside a view.
import type { Choice, Dialogs, ViewTarget } from '../../src/ui/contract';
import type { Shell } from '../../src/ui/hooks';
import type { Answers, FakeLink } from './fake-link';
import { createFakeLink } from './fake-link';

export interface FakeShell extends Shell {
  readonly link: FakeLink;
  readonly opened: { viewId: string; target: ViewTarget }[];
  readonly noticed: string[];
  readonly asked: { title: string; text?: string; choices?: readonly Choice[] }[];
}

/** The dialogs answer with what is next in `replies`; with nothing left, as when the user leaves them. */
export function fakeShell(answers: Answers = {}, replies: unknown[] = []): FakeShell {
  const opened: FakeShell['opened'] = [];
  const noticed: string[] = [];
  const asked: FakeShell['asked'] = [];
  const text = (): string | null => {
    const next = replies.shift();
    return typeof next === 'string' ? next : null;
  };
  const dialogs: Dialogs = {
    confirm: ({ title, text: words }) => {
      asked.push({ title, text: words });
      return Promise.resolve(replies.shift() === true);
    },
    prompt: ({ title }) => {
      asked.push({ title });
      return Promise.resolve(text());
    },
    pick: ({ title, choices }) => {
      asked.push({ title, choices });
      return Promise.resolve(text());
    },
    notice: (message) => {
      noticed.push(message);
    },
  };
  return {
    link: createFakeLink(answers),
    dialogs,
    navigation: {
      open: (viewId, target) => {
        opened.push({ viewId, target });
      },
      close: () => undefined,
      follow: () => undefined,
    },
    keysFree: true,
    showKeys: () => () => undefined,
    opened,
    noticed,
    asked,
  };
}
