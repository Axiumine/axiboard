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
      { key: 'shortcuts', label: 'Shortcuts' },
    ],
    { installers: false, squads: true },
  );
  expect(groups.map((group) => [group.name, group.items.map((item) => item.label)])).toEqual([
    ['Connection', ['Computer']],
    ['App', ['Shortcuts']],
    ['Sessions', ['CLIs', 'Agents & Squads', 'Voice']],
  ]);
  expect(settingsIndex([], { installers: true, squads: false })).toEqual([{ name: 'Tools', items: [{ key: 'installers', label: 'Installers' }] }]);
});
