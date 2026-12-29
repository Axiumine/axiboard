// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAll, installationHead, installationRows, readParts, startChecking, withAnswer, type InstallationNow, type PartAnswer } from '../../../src/views/installers/installation';
import { fakeLink } from './fake-link';

const PARTS = [
  { id: 'git', label: 'Git' },
  { id: 'gh', label: 'GitHub CLI' },
];
const ROW = { id: 'git', label: 'Git', state: 'ok', text: 'Fine.', version: '2.50.0', source: 'installed' } as const;

test('the parts, or why there are none', async () => {
  assert.deepEqual(await readParts(fakeLink({ 'get-installation-parts': PARTS }).link), PARTS);
  await assert.rejects(readParts(fakeLink({ 'get-installation-parts': { error: 'Not here.' } }).link), { message: 'Not here.' });
});

test('each part is asked, and each answer told', async () => {
  const { link } = fakeLink({
    'check-installation-part': (id: unknown) => {
      if (id === 'git') return ROW;
      if (id === 'gh') return { error: 'No such part.' };
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- what is not an Error is said as it is
      throw 'broken';
    },
  });
  const told: PartAnswer[] = [];
  await checkAll(link, [...PARTS, { id: 'x', label: 'X' }], (answer) => told.push(answer));
  assert.deepEqual(
    told.sort((a, b) => a.id.localeCompare(b.id)),
    [
      { id: 'gh', problem: 'No such part.' },
      { id: 'git', row: ROW },
      { id: 'x', problem: 'broken' },
    ],
  );
});

const details = (now: InstallationNow): (string | undefined)[] => installationRows(now).map(({ detail }) => detail);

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
