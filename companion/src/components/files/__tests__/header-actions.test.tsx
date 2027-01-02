// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { WHO_CHANGED } from '@axiboard/shared/agents-quality-checks';
import { FileView } from '../FileView';

// The buttons of an open file: those the name leaves no room for are rows of a "more" menu, with the same labels.

let mockWidth = 385;
const mockShare = jest.fn<(...args: unknown[]) => Promise<void>>(async () => {});
const mockBigger = jest.fn();

jest.mock('expo-router', () => ({ Stack: { Screen: ({ options }: { options: { headerRight?: () => ReactNode } }) => options.headerRight?.() ?? null }, usePreventRemove: () => {} }));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useAreaWidth: () => mockWidth }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/files/CodeEditor', () => ({ CodeEditor: () => null }));
jest.mock('@/components/files/code/CodePanels', () => ({ CodePanels: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/DocumentView', () => ({ DocumentView: () => null }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/components/files/ImagePreview', () => ({ ImagePreview: () => null }));
jest.mock('@/files/live/useLiveCode', () => ({ useLiveCode: () => ({ can: null, note: null, problems: [], onLive: () => {} }), useUsageCounts: () => [] }));
jest.mock('@/components/files/ProblemsLine', () => ({ ProblemsLine: () => null }));
jest.mock('@/components/files/HtmlPreview', () => ({ HtmlPreview: () => null }));
jest.mock('@/components/files/JsonTree', () => ({ JsonTree: () => null }));
jest.mock('@/components/files/EditorTools', () => ({ EditorStatusLine: () => null, EditorToolsSheet: () => null, saveFirst: () => {} }));
jest.mock('@/editor/prefs', () => ({ useEditorPrefs: () => ({ prefs: {}, canHave: () => true, toggle: () => {} }) }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/components/HeaderButton', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { HeaderButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) => <Text onPress={onPress}>{accessibilityLabel}</Text> };
});
jest.mock('@/components/Sheet', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: ({ visible, options }: { visible: boolean; options: { label: string; onPress: () => void }[] }) =>
      visible
        ? options.map((option) => (
            <Text key={option.label} onPress={option.onPress}>
              {`row ${option.label}`}
            </Text>
          ))
        : null,
  };
});
jest.mock('@/editor/font', () => {
  const state = { size: 14, bigger: () => mockBigger(), smaller: () => {} };
  return { FONT_MIN: 9, FONT_MAX: 30, useEditorFont: Object.assign((select: (value: typeof state) => unknown) => select(state), { getState: () => state }) };
});
jest.mock('@/agents/ask/about', () => ({ askAbout: () => {} }));
jest.mock('@/agents/ask/reads', () => ({ useCanAsk: () => true }));
jest.mock('@/agents/routes', () => ({ openWhoChanged: () => {} }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: undefined }) }));
jest.mock('@/files/download', () => ({ downloadSupported: () => true, shareProjectFile: (...args: unknown[]) => mockShare(...args) }));
jest.mock('@/files/markdown-mode', () => ({ initialRaw: () => false, rememberRaw: () => {} }));
jest.mock('@/files/file-source', () => ({
  sourceKey: () => ['project-file', '/r', 'a.txt'],
  sourceName: () => 'a.txt',
  sourcePlace: () => ({ root: '/r', path: 'a.txt' }),
  readSource: async () => ({ ok: true, previewType: 'text', content: 'read', version: '1' }),
}));
// The unsaved text has a test of its own (unsaved-text.test.tsx): nothing was left of the file here.
jest.mock('@/files/drafts/link', () => ({ draftLink: () => null }));
jest.mock('@/files/drafts/device-copy', () => ({ readCopy: () => null, writeCopy: async () => true, dropCopy: () => {} }));
jest.mock('@/store/connection', () => ({ useConnection: () => true, onDesktopEvent: () => () => {}, useCapability: (method: string) => method === 'get-file-sessions' || method === 'read-project-file-chunk' }));

let renderer: ReturnType<typeof createRoot>;

async function open(inline = false) {
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <FileView source={{ kind: 'project', root: '/r', path: 'a.txt' }} inline={inline} />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

/** The buttons and the rows of the menu, without the name and the path of a pane's bar. */
const labels = () => textsOf(renderer).filter((text) => text !== 'a.txt');

beforeEach(() => {
  mockWidth = 385;
  mockShare.mockClear();
  mockBigger.mockClear();
  renderer = createRoot();
});

afterEach(async () => {
  await act(async () => {
    renderer.unmount();
  });
  queryClient.clear();
});

describe('the buttons of an open file on a phone', () => {
  it('are few, and the others are in the menu', async () => {
    await open();
    expect(labels()).toEqual(['Find in file', 'More actions', 'Edit a.txt']);
    await pressText(renderer, 'More actions');
    expect(labels().slice(3)).toEqual(['row Smaller text', 'row Larger text', 'row Ask an agent about the selection', `row ${WHO_CHANGED}`, 'row Share a.txt', 'row Lines, folds and language…']);
    await pressText(renderer, 'row Larger text');
    expect(mockBigger).toHaveBeenCalledTimes(1);
    // iOS (as jest-expo is) opens nothing over a sheet still closing.
    jest.useFakeTimers();
    await pressText(renderer, 'row Share a.txt');
    expect(mockShare).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(450);
    });
    jest.useRealTimers();
    expect(mockShare).toHaveBeenCalledWith('/r', 'a.txt', 'a.txt', { text: 'read' });
  });

  it('are few while editing too', async () => {
    await open();
    await pressText(renderer, 'Edit a.txt');
    expect(labels()).toEqual(['Cancel', 'Undo', 'More actions', 'Save']);
    await pressText(renderer, 'More actions');
    expect(labels().slice(4)).toEqual(['row Find in file', 'row Smaller text', 'row Larger text', 'row Redo', 'row Lines, folds and language…']);
  });
});

describe('the buttons of an open file with room', () => {
  const all = ['Find in file', 'Smaller text', 'Larger text', 'Ask an agent about the selection', WHO_CHANGED, 'Share a.txt', 'Lines, folds and language', 'Edit a.txt'];

  it('are all in the header', async () => {
    mockWidth = 900;
    await open();
    expect(labels()).toEqual(all);
  });

  it('go by the width of the bar beside the tree, not the window', async () => {
    mockWidth = 900;
    await open(true);
    expect(labels()).toEqual(all);
    const bar = renderer.container.queryAll((node) => typeof node.props.onLayout === 'function').at(-1)!;
    await act(async () => {
      (bar.props.onLayout as (event: object) => void)({ nativeEvent: { layout: { width: 320 } } });
    });
    expect(labels()).toEqual(['Find in file', 'More actions', 'Edit a.txt']);
  });
});
