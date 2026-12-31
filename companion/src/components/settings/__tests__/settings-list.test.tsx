// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone's Settings: the pages in groups, each opening, and the bar over the open one that leads back.
import { act } from 'react';
import { expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { settingsIndex } from '@/settings/index-groups';
import { SettingsList, SettingsPageBar } from '../SettingsList';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

it('lists the pages in groups, the computer first with no heading, and opens the one tapped', async () => {
  const open = jest.fn();
  const groups = settingsIndex(
    [
      { key: 'computer', label: 'Computer' },
      { key: 'voice', label: 'Voice' },
    ],
    { installers: true, squads: false },
  );
  const renderer = createRoot();
  await act(async () => renderer.render(<SettingsList groups={groups} onOpen={open} />));
  expect(textsOf(renderer)).toEqual(['Computer', 'Paired computers, this phone’s notifications', 'Sessions', 'Voice', 'Dictation, language, engines', 'Tools', 'Installers', 'Entries, install prompt, import and export']);
  await pressText(renderer, 'Voice');
  await pressText(renderer, 'Installers');
  expect(open.mock.calls).toEqual([['voice'], ['installers']]);
});

it('leads back to the list from a page', async () => {
  const back = jest.fn();
  const renderer = createRoot();
  await act(async () => renderer.render(<SettingsPageBar title="Voice" onBack={back} />));
  expect(textsOf(renderer)).toEqual(['Voice']);
  await pressLabel(renderer, 'Back to Settings');
  expect(back).toHaveBeenCalledTimes(1);
});
