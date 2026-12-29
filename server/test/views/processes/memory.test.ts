// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listStatus, memoryCard } from '../../../src/views/processes/memory';
import { owner, usage } from './support';

const GB = 1024 ** 3;

test('the memory in use on the computer, and the parts of what is installed', () => {
  const card = memoryCard(usage({ owners: [owner({ rssBytes: 2 * GB })] }), new Map());
  assert.equal(card.values, '3.00 GB / 8.00 GB / 16.0 GB');
  assert.equal(card.key, 'App and sessions / in use / installed');
  assert.deepEqual([card.percent, card.percentLabel], ['50%', 'in use']);
  assert.match(card.hint, /^app 1\.00 GB · 1 session 2\.00 GB/);
  assert.deepEqual(
    card.slices.map((slice) => [slice.label, slice.value, slice.share]),
    [
      ['Axiboard', '1.00 GB', '6.3%'],
      ['Claude session', '2.00 GB', '13%'],
      ['Other apps', '5.00 GB', '31%'],
      ['Free', '8.00 GB', '50%'],
    ],
  );
});

test('a desktop that does not say what is in use gets two figures', () => {
  const data = usage();
  delete data.usedMemBytes;
  const card = memoryCard(data, new Map());
  assert.equal(card.values, '1.00 GB / 16.0 GB');
  assert.equal(card.key, 'App and sessions / installed');
  assert.deepEqual([card.percent, card.percentLabel], ['6.3%', 'app and sessions']);
  assert.equal(memoryCard(usage({ totalMemBytes: 0, usedMemBytes: 0 }), new Map()).percent, '—');
});

test('says how often the list is read, or that reading failed', () => {
  assert.equal(listStatus(usage(), true), 'Refresh failed');
  assert.equal(listStatus(usage(), false), `Live · every 3s · ${new Date(usage().sampledAt).toLocaleTimeString()}`);
});
