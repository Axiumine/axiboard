// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dialogs that answer from a script and a navigation that only remembers, for what a view does once a key was pressed.
import { fieldsOf, isList } from '../../../../src/common/unknown-values';
import type { Dialogs, Navigation, ViewTarget } from '../../../src/ui/contract';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import type { Deps } from '../../../src/views/sessions/session-actions';

export interface Asked {
  readonly kind: 'confirm' | 'prompt' | 'pick';
  readonly title: string;
  readonly asked: Record<string, unknown>;
}

export interface FakeDialogs extends Dialogs {
  readonly asked: Asked[];
  readonly notices: string[];
  /** The ids offered by the last pick. */
  readonly offered: () => string[];
}

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Each question takes the next answer of the script; without one it is left (null, or no). */
export function fakeDialogs(...script: unknown[]): FakeDialogs {
  const asked: Asked[] = [];
  const notices: string[] = [];
  const next = (kind: Asked['kind'], given: { title: string }): unknown => {
    asked.push({ kind, title: given.title, asked: { ...given } });
    if (script.length) return script.shift();
    return kind === 'confirm' ? false : null;
  };
  return {
    asked,
    notices,
    offered: () => {
      const last = asked.filter((one) => one.kind === 'pick').at(-1);
      const choices = last?.asked['choices'];
      return (isList(choices) ? choices : []).map((choice) => String(fieldsOf(choice)['id']));
    },
    confirm: (given) => Promise.resolve(next('confirm', given) === true),
    prompt: (given) => Promise.resolve(textOf(next('prompt', given))),
    pick: (given) => Promise.resolve(textOf(next('pick', given))),
    notice: (text) => {
      notices.push(text);
    },
  };
}

export interface Opened {
  readonly viewId: string;
  readonly target: ViewTarget;
}

export function fakeNavigation(): Navigation & { readonly opened: Opened[]; readonly closed: () => number } {
  const opened: Opened[] = [];
  let closed = 0;
  return {
    opened,
    closed: () => closed,
    open: (viewId, target) => {
      opened.push({ viewId, target });
    },
    close: () => {
      closed += 1;
    },
    follow: () => undefined,
  };
}

export interface FakeDeps extends Deps {
  readonly link: FakeLink;
  readonly dialogs: FakeDialogs;
  readonly navigation: ReturnType<typeof fakeNavigation>;
  readonly reloads: () => number;
}

export function fakeDeps(answers: Answers = {}, script: unknown[] = [], options: FakeLinkOptions = {}): FakeDeps {
  let reloads = 0;
  return {
    link: createFakeLink(answers, options),
    dialogs: fakeDialogs(...script),
    navigation: fakeNavigation(),
    reload: () => {
      reloads += 1;
    },
    reloads: () => reloads,
  };
}
