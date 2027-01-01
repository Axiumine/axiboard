// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typing the prompt into the session, and what the window's actions do once it holds nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoxNow } from '../../../src/ui/prompt-box';
import { createStore } from '../../../src/ui/store';
import { change, discard, improve, stop, typeIn, type Panel, type PanelDeps } from '../../../src/views/prompt-improver/panel';
import { put } from '../../../src/views/prompt-improver/put';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs } from '../support/fakes';

const EMPTY: BoxNow = { text: '', confident: true, reason: null, seen: true };
const asked = { sessionId: 's1', cli: 'claude', text: 'Better', read: EMPTY, now: () => EMPTY };

test('an empty box is not cleared first, and states that are no list say the session is not running', async () => {
  const link = createFakeLink({ 'get-session-states': [{ sessionId: 's1' }], 'terminal-input': {} });
  const typist = { link, dialogs: fakeDialogs() };
  assert.equal(await put(typist, { ...asked, how: 'replace' }), '');
  assert.deepEqual(link.callsOf('terminal-input'), [['s1', 'Better']]);
  link.answer('get-session-states', {});
  assert.equal(await put(typist, { ...asked, how: 'replace' }), null);
  assert.equal(link.callsOf('terminal-input').length, 1);
});

test('with the window gone its actions do nothing', () => {
  const link = createFakeLink();
  const deps: PanelDeps = { link, dialogs: fakeDialogs(), store: createStore<Panel | null>(null), now: () => EMPTY, show: () => assert.fail('nothing was typed') };
  change(deps, { at: 1 });
  improve(deps);
  stop(deps);
  typeIn(deps, 'insert', () => assert.fail('nothing was typed'));
  discard(deps);
  assert.equal(deps.store.get(), null);
  assert.equal(link.calls.length, 0);
});
