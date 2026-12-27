// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useLayoutEffect } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { computer } from '@/overview/testing/fake-connection';
import { hearAlerts } from '@/overview/testing/page';
import { useProjectUiStore } from '@/projects/ui-store';
import { queryClient } from '@/remote/query';
import { firstAge, useChosenRemotes } from '../chosen-remotes';

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));

const SHOP = '/work/shop';
let alerts: ReturnType<typeof hearAlerts>;
let root: ReturnType<typeof createRoot>;
let github: ReturnType<typeof useChosenRemotes>;
let gitlab: ReturnType<typeof useChosenRemotes>;

function Lists() {
  const both = [useChosenRemotes('p', 'github'), useChosenRemotes('p', 'gitlab')] as const;
  useLayoutEffect(() => {
    [github, gitlab] = both;
  });
  return null;
}
const does = (what: () => unknown) =>
  act(async () => {
    await what();
  });

beforeEach(async () => {
  computer.reset();
  computer.offers('set-chosen-remote');
  computer.answers({ 'set-chosen-remote': () => ({ ok: true }) });
  computer.asked = [];
  useProjectUiStore.setState({ byProject: {} });
  alerts = hearAlerts();
  root = createRoot();
  await act(async () => {
    root.render(<Lists />);
  });
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  queryClient.clear();
  jest.restoreAllMocks();
});

it('shows the choice at once and has the computer keep it, each service its own', async () => {
  await does(() => github[1](SHOP, 'fork'));
  await does(() => gitlab[1](SHOP, 'lab'));
  expect([github[0], gitlab[0]]).toEqual([{ [SHOP]: 'fork' }, { [SHOP]: 'lab' }]);
  expect(computer.callsOf('set-chosen-remote')).toEqual([[{ projectId: 'p', service: 'github', path: SHOP, remote: 'fork' }], [{ projectId: 'p', service: 'gitlab', path: SHOP, remote: 'lab' }]]);
  expect(alerts.told).toEqual([]);
});

it('takes back a choice that was refused or got no answer, with a word', async () => {
  useProjectUiStore.getState().patch('p', { pullRemotes: { '/work/api': 'origin' } });
  computer.answers({ 'set-chosen-remote': () => ({ error: 'This folder has no such remote.' }) });
  await does(() => github[1](SHOP, 'fork'));
  expect(github[0]).toEqual({ '/work/api': 'origin' });
  computer.answers({
    'set-chosen-remote': () => {
      throw new Error('The connection was lost');
    },
  });
  await does(() => github[1](SHOP, 'fork'));
  expect(github[0]).toEqual({ '/work/api': 'origin' });
  expect(alerts.texts()).toEqual(['The remote was not changed: This folder has no such remote.', 'The remote was not changed: The connection was lost']);
});

it('keeps the choice made while a refused one was on its way', async () => {
  let refuse = (_answer: unknown) => {};
  computer.answers({
    'set-chosen-remote': ({ remote }: { remote: string }) =>
      remote === 'fork'
        ? new Promise((resolve) => {
            refuse = resolve;
          })
        : { ok: true },
  });
  await does(() => github[1](SHOP, 'fork'));
  await does(() => github[1](SHOP, 'upstream'));
  await does(() => refuse({ error: 'No such remote' }));
  expect(github[0]).toEqual({ [SHOP]: 'upstream' });
});

it('follows a choice made on another device, and forgets them when the connection comes back', async () => {
  await does(() => computer.tells('chosen-remote-changed', 'p', 'gitlab', SHOP, 'lab'));
  await does(() => computer.tells('chosen-remote-changed', 'other', 'github', SHOP, 'fork'));
  expect([github[0], gitlab[0]]).toEqual([undefined, { [SHOP]: 'lab' }]);
  await does(() => computer.lost());
  expect(gitlab[0]).toEqual({ [SHOP]: 'lab' });
  // Another may have been chosen meanwhile: the computer has it.
  await does(() => computer.offers('set-chosen-remote'));
  expect(gitlab[0]).toBeUndefined();
});

it('holds the choice itself with a computer that keeps none, over a lost connection too', async () => {
  computer.offers('list-pull-requests');
  await does(() => github[1](SHOP, 'fork'));
  await does(() => computer.lost());
  await does(() => computer.offers('list-pull-requests'));
  expect(github[0]).toEqual({ [SHOP]: 'fork' });
  expect(computer.callsOf('set-chosen-remote')).toEqual([]);
});

it('takes a list of a moment ago only the first time it is read', () => {
  expect(firstAge(['pulls', 'p'])).toEqual({ maxAge: 60_000 });
  queryClient.setQueryData(['pulls', 'p'], []);
  expect(firstAge(['pulls', 'p'])).toEqual({});
  computer.offers('list-pull-requests');
  expect(firstAge(['issues', 'p'])).toEqual({});
});
