// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settled } from 'node:timers/promises';
import { checkAll, installationHead, installationRow, readParts, startChecking, withAnswer, type InstallationNow, type PartAnswer } from '../../../src/views/installers/installation';
import { createFakeLink } from '../../support/fake-link';

const PARTS = [
  { id: 'git', label: 'Git' },
  { id: 'gh', label: 'GitHub CLI' },
];
const ROW = { id: 'git', label: 'Git', state: 'ok', text: 'Fine.', version: '2.50.0', source: 'installed' } as const;

test('the parts, or why there are none', async () => {
  assert.deepEqual(await readParts(createFakeLink({ 'get-installation-parts': PARTS })), PARTS);
  await assert.rejects(readParts(createFakeLink({ 'get-installation-parts': { error: 'Not here.' } })), { message: 'Not here.' });
  await assert.rejects(readParts(createFakeLink({ 'get-installation-parts': null })), { message: 'This computer cannot check itself.' });
});

test('each part is asked, and each answer told', async () => {
  const answers: Record<string, unknown> = { git: ROW, gh: { error: 'No such part.' }, x: {} };
  const link = createFakeLink({ 'check-installation-part': (id: string) => answers[id] });
  const told: PartAnswer[] = [];
  checkAll(link, [...PARTS, { id: 'x', label: 'X' }], (answer) => told.push(answer));
  await settled();
  assert.deepEqual(
    told.toSorted((a, b) => a.id.localeCompare(b.id)),
    [
      { id: 'gh', problem: 'No such part.' },
      { id: 'git', row: ROW },
      { id: 'x', problem: 'This part cannot be checked.' },
    ],
  );
});

const details = (now: InstallationNow): (string | undefined)[] => now.parts.map((part) => installationRow(part).detail);

test('the rows while the answers come, and after', () => {
  let now = startChecking(PARTS, null);
  assert.deepEqual(details(now), ['Checking…', 'Checking…']);
  assert.equal(installationHead(now), 'Checking… 0 of 2.');
  now = withAnswer(now, { id: 'git', row: ROW });
  assert.deepEqual(details(now), ['In order · 2.50.0, installed on the computer', 'Checking…']);
  now = withAnswer(now, { id: 'gh', problem: 'Timed out.' });
  assert.deepEqual(details(now), ['In order · 2.50.0, installed on the computer', 'Not checked']);
  assert.equal(installationHead(now), 'Not everything could be checked. Timed out.');
});

test('asked again, what was said stays', () => {
  const before = withAnswer(startChecking(PARTS, null), { id: 'git', row: ROW });
  const again = startChecking(PARTS, before);
  assert.equal(again.parts[0]?.row, ROW);
  assert.equal(again.problem, null);
  assert.equal(withAnswer(again, { id: 'git', problem: 'No.' }).parts[0]?.row, ROW);
});
