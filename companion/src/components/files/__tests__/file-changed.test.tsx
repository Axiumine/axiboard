// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type Ref } from 'react';
import { Alert } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { FileView } from '../FileView';

const mockSave = jest.fn<(source: unknown, text: string, version?: string) => Promise<unknown>>();
/** What is in the file now, as another app may have left it. */
let mockText = 'read';
/** What is read instead of the text. */
let mockPicture: object | null = null;
jest.mock('expo-router', () => ({ Stack: { Screen: ({ options }: { options: { headerRight: () => React.ReactNode } }) => options.headerRight() }, usePreventRemove: () => {} }));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/files/CodeEditor', () => ({
  CodeEditor: ({ ref, text, onState }: { ref: Ref<unknown>; text: string; onState: (state: unknown) => void }) => {
    jest.requireActual<typeof import('react')>('react').useImperativeHandle(ref, () => ({ getText: async () => 'mine', revert: () => onState({ dirty: false, canUndo: false, canRedo: false, cursors: 1 }), saved: () => {}, setText: () => {} }));
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return (
      <>
        <Text>{`shows ${text}`}</Text>
        <Text onPress={() => onState({ dirty: true, canUndo: true, canRedo: false, cursors: 1 })}>type</Text>
      </>
    );
  },
}));
jest.mock('@/components/files/code/CodePanels', () => ({ CodePanels: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/DocumentView', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { DocumentView: ({ kind }: { kind: string }) => <Text>{`draws a ${kind}`}</Text> };
});
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
// The "more" menu of a narrow header has a test of its own, and brings the sheet's keyboard module.
jest.mock('@/components/files/FileMenu', () => ({ FileMenu: () => null }));
jest.mock('@/components/files/FontSizeButtons', () => ({ FontSizeButtons: () => null }));
jest.mock('@/components/files/ImagePreview', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { ImagePreview: ({ uri }: { uri: string }) => <Text>{`picture ${uri}`}</Text> };
});
jest.mock('@/files/live/useLiveCode', () => ({ useLiveCode: () => ({ can: null, note: null, problems: [], onLive: () => {} }), useUsageCounts: () => [] }));
jest.mock('@/components/files/ProblemsLine', () => ({ ProblemsLine: () => null }));
jest.mock('@/components/files/HtmlPreview', () => ({ HtmlPreview: () => null }));
jest.mock('@/components/files/JsonTree', () => ({ JsonTree: () => null }));
jest.mock('@/components/files/EditorTools', () => ({ EditorStatusLine: () => null, EditorToolsSheet: () => null, saveFirst: () => {} }));
jest.mock('@/editor/prefs', () => ({ useEditorPrefs: () => ({ prefs: {}, canHave: () => true, toggle: () => {} }) }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/components/files/ShareButton', () => ({ ShareButton: () => null }));
jest.mock('@/components/HeaderButton', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { HeaderButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) => <Text onPress={onPress}>{accessibilityLabel}</Text> };
});
jest.mock('@/files/download', () => ({ downloadSupported: () => false }));
jest.mock('@/files/markdown-mode', () => ({ initialRaw: () => false, rememberRaw: () => {} }));
jest.mock('@/files/file-source', () => ({
  sourceKey: () => ['local-file', 'content://a/1'],
  sourceName: () => 'a.txt',
  sourcePlace: () => ({ root: '', path: 'a.txt' }),
  readSource: async () => mockPicture ?? { ok: true, previewType: 'text', content: mockText, version: mockText },
  saveSource: (source: unknown, text: string, version?: string) => mockSave(source, text, version),
}));
// The unsaved text has a test of its own (unsaved-text.test.tsx): nothing was left of the file here.
jest.mock('@/files/drafts/link', () => ({ draftLink: () => null }));
jest.mock('@/files/drafts/device-copy', () => ({ readCopy: () => null, writeCopy: async () => true, dropCopy: () => {} }));
jest.mock('@/store/connection', () => ({ useConnection: () => true, useCapability: () => false, onDesktopEvent: () => () => {} }));

const source = { kind: 'local' as const, uri: 'content://a/1' };
let alert: jest.SpiedFunction<typeof Alert.alert>;

const mounted: ReturnType<typeof createRoot>[] = [];

beforeEach(() => {
  mockText = 'read';
  mockPicture = null;
  mockSave.mockReset();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function open() {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <FileView source={source} />
      </QueryClientProvider>,
    );
  });
  await settle();
  return renderer;
}

async function editAndSave() {
  const renderer = await open();
  await pressText(renderer, 'Edit a.txt');
  await pressText(renderer, 'type');
  await pressText(renderer, 'Save');
  return renderer;
}

const changed = () => Object.assign(new Error('Another app changed it.'), { code: 'CHANGED' });

async function choose(choice: string) {
  const button = alert.mock.lastCall![2]!.find((b) => b.text === choice)!;
  await act(async () => {
    button.onPress!();
  });
  await settle();
}

describe('saving a file of this phone that another app changed', () => {
  it('asks, and writes over it only when told to', async () => {
    mockSave.mockRejectedValueOnce(changed()).mockResolvedValue(undefined);
    await editAndSave();
    expect(mockSave.mock.calls).toEqual([[source, 'mine', 'read']]);
    expect(alert).toHaveBeenCalledWith('The file changed', 'Another app changed it.', expect.anything());
    expect(alert.mock.lastCall![2]!.map((b) => b.text)).toEqual(['Cancel', 'Reload', 'Overwrite']);
    mockText = 'mine';
    await choose('Overwrite');
    expect(mockSave).toHaveBeenLastCalledWith(source, 'mine', undefined);
  });

  it("shows the other app's text on Reload, and drops the edit without writing", async () => {
    mockSave.mockRejectedValueOnce(changed());
    const renderer = await editAndSave();
    mockText = 'theirs';
    await choose('Reload');
    expect(textsOf(renderer)).toContain('shows theirs');
    expect(textsOf(renderer)).not.toContain('Save');
    expect(mockSave).toHaveBeenCalledTimes(1);
  });
});

describe('opening a file of this phone again', () => {
  it('reads it again, and shows nothing of the old text meanwhile', async () => {
    const first = await open();
    await act(async () => {
      first.unmount();
    });
    mounted.length = 0;
    mockText = 'theirs';
    const renderer = createRoot();
    mounted.push(renderer);
    act(() => {
      renderer.render(
        <QueryClientProvider client={queryClient}>
          <FileView source={source} />
        </QueryClientProvider>,
      );
    });
    expect(textsOf(renderer)).not.toContain('shows read');
    await settle();
    expect(textsOf(renderer)).toContain('shows theirs');
  });
});

describe('a picture', () => {
  it('is drawn by the view that zooms it', async () => {
    mockPicture = { ok: true, previewType: 'image', mimeType: 'image/png', base64: 'QUJD' };
    expect(textsOf(await open())).toContain('picture data:image/png;base64,QUJD');
  });
});
