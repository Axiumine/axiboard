// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A window of the terminal and its language servers: its number with every call, and its servers closed when it ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Desktop } from '../../src/engine/desktop.cjs';
import { lspDoors } from '../../src/engine/lsp-doors';

interface Call {
  readonly channel: string;
  readonly owner: unknown;
  readonly args: readonly unknown[];
}

const ownerOf = (event: object): unknown => ('owner' in event ? event.owner : undefined);

function engine(answer: (channel: string) => unknown, absent: readonly string[] = []) {
  const calls: Call[] = [];
  const getHandler: Desktop['getHandler'] = (channel) => {
    if (absent.includes(channel)) return null;
    return {
      kind: 'handle',
      fn: (event, ...args) => {
        calls.push({ channel, owner: ownerOf(event), args });
        return answer(channel);
      },
    };
  };
  return { calls, getHandler };
}

const call = (get: Desktop['getHandler'], channel: string, ...args: unknown[]): unknown => get(channel)?.fn({}, ...args);

test('another channel is the handler itself, and one that is not there stays so', () => {
  const { getHandler } = engine(() => 'same', ['absent']);
  const doors = lspDoors(getHandler);
  assert.equal(call(doors.getHandler, 'get-projects'), 'same');
  assert.equal(doors.getHandler('absent'), null);
});

test('each window has a number of its own, and closes the sessions it opened when it ends', async () => {
  const { calls, getHandler } = engine((channel) => (channel === 'lsp-open' ? Promise.resolve({ sessionId: 's1' }) : 'done'));
  const one = lspDoors(getHandler);
  const two = lspDoors(getHandler);
  assert.deepEqual(await call(one.getHandler, 'lsp-open', '/a.ts'), { sessionId: 's1' });
  assert.equal(call(one.getHandler, 'lsp-send', 's1', '{}'), 'done');
  call(two.getHandler, 'lsp-restart', 's9');
  one.close();
  two.close();
  const [opened, sent, restarted, closed] = calls;
  assert.equal(typeof opened?.owner, 'number');
  assert.equal(sent?.owner, opened?.owner);
  assert.notEqual(restarted?.owner, opened?.owner);
  assert.deepEqual(closed, { channel: 'lsp-close', owner: opened?.owner, args: ['s1'] });
  assert.equal(calls.length, 4);
});

test('no server, one that opens after its window ended, and an engine with no close', async () => {
  const refused = engine(() => ({ unavailable: 'off' }));
  const without = lspDoors(refused.getHandler);
  await call(without.getHandler, 'lsp-open', '/a.ts');
  without.close();
  assert.deepEqual(
    refused.calls.map((one) => one.channel),
    ['lsp-open'],
  );

  const silent = lspDoors(engine(() => null).getHandler);
  assert.equal(await call(silent.getHandler, 'lsp-open', '/a.ts'), null);

  const late = engine(() => ({ sessionId: 's2' }));
  const gone = lspDoors(late.getHandler);
  gone.close();
  await call(gone.getHandler, 'lsp-open', '/a.ts');
  assert.deepEqual(
    late.calls.map((one) => one.channel),
    ['lsp-open', 'lsp-close'],
  );

  const bare = engine(() => ({ sessionId: 's3' }), ['lsp-close']);
  const stuck = lspDoors(bare.getHandler);
  await call(stuck.getHandler, 'lsp-open', '/a.ts');
  stuck.close();
  assert.equal(bare.calls.length, 1);
});
