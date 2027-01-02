// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { StyleSheet } from 'react-native';
import { expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { Microphone, MICROPHONE_ROOM } from '../Microphone';

jest.mock('@/shell/words', () => ({ APP_NAME: 'Axiboard Remote', ON_COMPUTER: true }));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => true }));
jest.mock('@/store/connection', () => ({ request: async () => ({ ok: true }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));

it('is as small as the other buttons of a field on a computer, whose rows are low', async () => {
  const renderer = createRoot();
  await act(async () => renderer.render(<Microphone id="field" take={() => {}} />));
  const button = renderer.container.queryAll((node) => node.props.accessibilityLabel === 'Dictate')[0]!;
  expect(StyleSheet.flatten(button.props.style)).toMatchObject({ width: 24, height: 24 });
  expect(MICROPHONE_ROOM).toBe(28);
  await act(async () => renderer.unmount());
});
