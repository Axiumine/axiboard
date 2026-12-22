// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type Ref } from 'react';
import { Alert } from 'react-native';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText } from '@/activity/testing/press';
import { FileView } from '../FileView';

const mockSave = jest.fn<(source: unknown, text: string, version?: string) => Promise<unknown>>();
const mockRefetch = jest.fn(() => Promise.resolve());

jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: { ok: true, previewType: 'text', content: 'read', version: 'read' }, isLoading: false, refetch: mockRefetch }),
}));
jest.mock('expo-router', () => ({ Stack: { Screen: ({ options }: { options: { headerRight: () => React.ReactNode } }) => options.headerRight() } }));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/files/CodeEditor', () => ({
  CodeEditor: ({ ref, onState }: { ref: Ref<unknown>; onState: (state: unknown) => void }) => {
    jest.requireActual<typeof import('react')>('react').useImperativeHandle(ref, () => ({ getText: async () => 'mine', revert: () => {} }));
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text onPress={() => onState({ dirty: true, canUndo: true, canRedo: false, cursors: 1 })}>type</Text>;
  },
}));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/components/files/FontSizeButtons', () => ({ FontSizeButtons: () => null }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/components/files/ShareButton', () => ({ ShareButton: () => null }));
jest.mock('@/components/HeaderButton', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { HeaderButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) => <Text onPress={onPress}>{accessibilityLabel}</Text> };
});
jest.mock('@/files/download', () => ({ downloadSupported: () => false }));
jest.mock('@/files/markdown-mode', () => ({ initialRaw: () => false, rememberRaw: () => {} }));
jest.mock('@/files/file-source', () => ({
  sourceKey: () => [], sourceName: () => 'a.txt', sourcePlace: () => ({ root: '', path: 'a.txt' }),
  saveSource: (source: unknown, text: string, version?: string) => mockSave(source, text, version),
}));
jest.mock('@/store/connection', () => ({ useConnection: () => true }));

const source = { kind: 'local' as const, uri: 'content://a/1' };
let alert: jest.SpiedFunction<typeof Alert.alert>;

beforeEach(() => {
  mockSave.mockReset();
  mockRefetch.mockClear();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

async function editAndSave() {
  const renderer = createRoot();
  await act(async () => { renderer.render(<FileView source={source} />); });
  await pressText(renderer, 'Edit a.txt');
  await pressText(renderer, 'type');
  await pressText(renderer, 'Save');
  return renderer;
}

describe('saving a file of this phone that another app changed', () => {
  it('asks, and writes over it only when told to', async () => {
    mockSave.mockRejectedValueOnce(Object.assign(new Error('Another app changed it.'), { code: 'CHANGED' })).mockResolvedValue(undefined);
    await editAndSave();
    expect(mockSave.mock.calls).toEqual([[source, 'mine', 'read']]);
    expect(alert).toHaveBeenCalledWith('The file changed', 'Another app changed it.', expect.anything());
    const buttons = alert.mock.lastCall![2]!;
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Overwrite']);
    await act(async () => { buttons[1]!.onPress!(); });
    expect(mockSave).toHaveBeenLastCalledWith(source, 'mine', undefined);
    expect(mockRefetch).toHaveBeenCalled();
  });
});
