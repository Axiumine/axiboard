// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import { settingsIndex } from '../index-groups';

it('groups the pages there are, and leaves out an empty group', () => {
  const groups = settingsIndex(
    [
      { key: 'computer', label: 'Computer' },
      { key: 'voice', label: 'Voice' },
      { key: 'agents', label: 'CLIs' },
    ],
    false,
  );
  expect(groups.map((group) => [group.name, group.items.map((item) => item.label)])).toEqual([
    ['Connection', ['Computer']],
    ['Sessions', ['CLIs', 'Voice']],
  ]);
  expect(settingsIndex([], true)).toEqual([{ name: 'Tools', items: [{ key: 'installers', label: 'Installers' }] }]);
});
