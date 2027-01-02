// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The door to the computer's channels: each open one is a call of the window, and is typed as that call alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API_TABLE } from '../../../src/common/ipc/api-table';
import type { RemoteStatus } from '../../../src/common/ipc/p3-answers';
import { COMPUTER } from '../../src/link/computer-methods';
import { createFakeLink } from '../support/fake-link';

test('every open channel is one the window calls, not one it only hears', () => {
  const called = new Set<string>(
    Object.values(API_TABLE)
      .filter(({ kind }) => kind !== 'on')
      .map(({ channel }) => channel),
  );
  // The licences have a bridge of their own in the window: the table has no line for them.
  // A CLI the user added is started by the window's open-terminal: this interface has a start of its own (engine/link.ts).
  const apart = (channel: string): boolean => channel.startsWith('license-documents-') || channel === 'start-other-cli';
  assert.deepEqual(
    Object.keys(COMPUTER).filter((channel) => !called.has(channel) && !apart(channel)),
    [],
  );
});

test('a channel that a listener shares is typed by its call, and answers once', async () => {
  const link = createFakeLink({}, { computer: { 'remote-access-status': { enabled: true } } });
  // The typecheck is the test here: with the listener's type too, or a promise of a promise, this does not compile.
  const status: Promise<RemoteStatus> = link.computer('remote-access-status');
  assert.deepEqual(await status, { enabled: true });
});
