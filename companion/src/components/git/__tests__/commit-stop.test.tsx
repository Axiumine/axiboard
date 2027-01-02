// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit whose hooks run is stopped from the phone, as Cancel does on the computer.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap, type } from '@/agents/testing/knowledge-actions';
import { CommitSheet } from '../CommitSheet';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ModalKeyboard', () => ({ ModalKeyboard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/layout/useModalKeyboard', () => ({ useDialogRoom: () => ({ tight: false }) }));

let end: (answer: object) => void;
const close = jest.fn();
const committed = jest.fn();

beforeEach(() => {
  newDesktop();
  close.mockClear();
  committed.mockClear();
  desktop.methods.add('cancel-git-graph-action');
  desktop.answers['commit-project-git-staged'] = () => new Promise((resolve) => (end = resolve));
  desktop.answers['cancel-git-graph-action'] = () => ({ ok: true });
});
afterEach(unmountAll);

/** The button: the dialog's title says the same. */
async function commit(screen: Awaited<ReturnType<typeof show>>) {
  type Fiber = { memoizedProps?: { onPress?: () => void; disabled?: boolean }; return: Fiber | null };
  const texts = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'Commit');
  let at = texts.at(-1)!.unstable_fiber as unknown as Fiber | null;
  while (at && !at.memoizedProps?.onPress) at = at.return;
  await act(async () => {
    at!.memoizedProps!.onPress!();
  });
  await settle();
}

async function committing() {
  const screen = await show(<CommitSheet visible projectId="p" folder="/work/shop" branch="main" onClose={close} onCommitted={committed} />);
  await type(screen, 'Commit message', 'One');
  await commit(screen);
  if (!shows(screen, 'Committing…')) throw new Error(textsOf(screen).join(' | '));
  return screen;
}
const answer = async (value: object) => {
  await act(async () => {
    end(value);
  });
  await settle();
};

it('stops, says so, and is tried again', async () => {
  const screen = await committing();
  await tap(screen, 'Stop');
  expect(asked('cancel-git-graph-action')).toEqual([['p', '/work/shop', 'commitStaged']]);
  expect(await press(screen, 'Stopping…')).toBe(false);
  await answer({ error: 'git-graph: "commitStaged" was cancelled' });
  expect(shows(screen, 'git-graph: "commitStaged" was cancelled')).toBe(true);
  expect(close).not.toHaveBeenCalled();
  await commit(screen);
  await answer({ ok: true });
  expect([close, committed].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
});

it('can be stopped again when the computer did not hear it', async () => {
  desktop.answers['cancel-git-graph-action'] = () => {
    throw new Error('lost');
  };
  const screen = await committing();
  await tap(screen, 'Stop');
  await tap(screen, 'Stop');
  expect(asked('cancel-git-graph-action')).toHaveLength(2);
  await answer({ ok: true });
});

it('waits for its end on a computer that cannot stop it', async () => {
  desktop.methods.delete('cancel-git-graph-action');
  const screen = await committing();
  expect(shows(screen, 'Stop')).toBe(false);
  expect(await press(screen, 'Cancel')).toBe(false);
  await answer({ ok: true });
});
