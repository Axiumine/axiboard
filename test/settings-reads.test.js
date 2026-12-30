// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/settings-reads.ts: what the saved settings say of a CLI and of a folder, read again at each question.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsReads } = require(srcPaths.file('src/main/app/settings-reads.ts'));

const readsOf = (saved) => createSettingsReads({ getSetting: (key) => saved[key], DEFAULT_HARNESS: 'claude' });

test('with nothing saved every CLI is on, and a folder has the defaults', () => {
  const reads = readsOf({});
  assert.deepEqual([...reads.disabledHarnessIds()], []);
  assert.equal(reads.harnessEnabled('codex'), true);
  assert.deepEqual(reads.effectiveSettings('/work/a'), reads.effectiveSettings(null));
});

test('a CLI that is switched off is off at once, and a session that names none is of the default one', () => {
  const saved = {};
  const reads = readsOf(saved);
  assert.equal(reads.harnessEnabled(null), true);
  saved.global = { disabledHarnesses: ['claude'] };
  assert.deepEqual([...reads.disabledHarnessIds()], ['claude']);
  assert.deepEqual([null, undefined, '', 'claude', 'codex'].map(reads.harnessEnabled), [false, false, false, false, true]);
});

test('a folder has its own setting over the global one', () => {
  const reads = readsOf({ global: { shellProfile: 'zsh' }, 'project:/work/a': { shellProfile: 'fish' } });
  assert.deepEqual(
    ['/work/a', '/work/b', null].map((folder) => reads.effectiveSettings(folder).shellProfile),
    ['fish', 'zsh', 'zsh'],
  );
});
