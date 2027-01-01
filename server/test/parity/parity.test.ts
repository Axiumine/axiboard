// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal version mirrors the desktop app. Every channel of window.api (the preload's table, and what the preload
// writes by hand) and every method a phone has is named somewhere under src/, or is in excluded.ts with why a terminal
// does not need it or cannot do it, or is in pending.ts. A name counts when a file of src/ has it in quotes, outside a
// comment and outside the door's own lists (named.ts): views call it through link.request, link.computer and helpers of
// their own, and the typecheck holds every call to its contract.
import { REMOTE_METHODS } from '@axiboard/shared/remote/method-names';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { API_TABLE } from '../../../src/common/ipc/api-table';
import { EXCLUDED } from './excluded';
import { namedIn, namedInText } from './named';
import { PENDING, PENDING_BY_PHASE } from './pending';

const pathOf = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/** The members the preload writes by hand call channels too. */
const BY_HAND = [...readFileSync(pathOf('../../../src/preload/index.ts'), 'utf8').matchAll(/\b(?:invoke|listen)\('([a-z][a-z0-9-]*)'/g)].map((match) => match[1] ?? '');
const CHANNELS = [...new Set([...Object.values(API_TABLE).map((member) => member.channel), ...BY_HAND])];
const NAMES: ReadonlySet<string> = new Set([...CHANNELS, ...REMOTE_METHODS]);

const named = namedIn(pathOf('../../src/'), NAMES);
const listed = [...Object.keys(EXCLUDED), ...PENDING, ...Object.values(PENDING_BY_PHASE).flat()];
const accounted: ReadonlySet<string> = new Set([...named, ...listed]);
const HOW = 'call these under src/, or add them to test/parity/excluded.ts with the reason, or to pending.ts';

test('every channel of the desktop app is in the terminal interface, has its reason not to be, or is pending', () => {
  assert.ok(BY_HAND.includes('projects-changed'), 'the channels written by hand are read');
  assert.deepEqual(
    CHANNELS.filter((name) => !accounted.has(name)),
    [],
    HOW,
  );
});

test('every method a phone has likewise', () => {
  assert.deepEqual(
    REMOTE_METHODS.filter((name) => !accounted.has(name)),
    [],
    HOW,
  );
});

test('a name is in one list, once, and only while the interface does not name it', () => {
  assert.deepEqual(
    listed.filter((name) => !NAMES.has(name)),
    [],
    'no channel and no method has these names',
  );
  assert.deepEqual(
    listed.filter((name, at) => listed.indexOf(name) !== at),
    [],
    'listed twice',
  );
  assert.deepEqual(
    listed.filter((name) => named.has(name)),
    [],
    'the interface names these: take them out of their list',
  );
  for (const reason of Object.values(EXCLUDED)) assert.notEqual(reason.trim(), '');
});

test('no method waits for its view at a release (AXIBOARD_RELEASE=1, release.yml)', () => {
  if (process.env['AXIBOARD_RELEASE'] === '1') assert.deepEqual(PENDING, []);
});

test('a name counts where the code has it: over more than one line, not in a comment, as a word or in the door', () => {
  assert.deepEqual([...namedIn(pathOf('./fixtures/'), NAMES)], ['get-projects', 'stop-session']);
  const names = new Set(['search', 'get-projects']);
  assert.deepEqual(namedInText("// 'get-projects'\n * 'get-projects'\nconst key = { label: 'search' };", names), []);
  assert.deepEqual(namedInText("await link.request(\n  'search', 'session');\nawait act(link, 'search');", names), ['search', 'search']);
});
