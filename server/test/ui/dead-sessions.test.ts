// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows kept of sessions that died before they saved a message.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Folder, Session } from '@axiboard/shared/session-rows';
import { deadOf, dropDead, isDead, keepDead, MOST_DEAD, withDead } from '../../src/ui/dead-sessions';
import { createFakeLink } from '../support/fake-link';

const session = (sessionId: string, projectPath = '/w'): Session => ({ sessionId, projectPath });
const folder = (projectPath: string, sessions: Session[]): Folder => ({ folder: projectPath, projectPath, sessions });
const idsOf = (folders: readonly Folder[]): string[][] => folders.map((one) => [one.projectPath, ...one.sessions.map((each) => each.sessionId)]);

test('a dead session is listed in its folder, or in one of its own, while the computer lists it no more', () => {
  const link = createFakeLink();
  const read = [folder('/w', [session('a')]), folder('/x', [session('b', '/x')])];
  assert.equal(withDead(read, deadOf(link).get()), read);
  keepDead(link, session('gone'));
  keepDead(link, session('alone', '/y'));
  keepDead(link, session('other', '/y'));
  assert.deepEqual(idsOf(withDead(read, deadOf(link).get())), [
    ['/w', 'a', 'gone'],
    ['/x', 'b'],
    ['/y', 'alone', 'other'],
  ]);
  // One the computer lists again, as once it was resumed, is not there twice.
  const again = [folder('/w', [session('gone')])];
  assert.deepEqual(idsOf(withDead(again, new Map([['gone', session('gone')]]))), [['/w', 'gone']]);
});

test('a row is dropped, and no more than the newest are kept', () => {
  const link = createFakeLink();
  keepDead(link, session('a'));
  assert.ok(isDead(link, 'a'));
  const before = deadOf(link).get();
  dropDead(link, 'nobody');
  assert.equal(deadOf(link).get(), before);
  dropDead(link, 'a');
  assert.ok(!isDead(link, 'a'));
  for (let at = 0; at <= MOST_DEAD; at += 1) keepDead(link, session(`s${at}`));
  assert.deepEqual([deadOf(link).get().size, isDead(link, 's0'), isDead(link, 's1')], [MOST_DEAD, false, true]);
});
