// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { FileView } from '../FileView';

// The title of an open file: on a phone it takes two lines beside the header's buttons.

let mockLayout = 'compact';
let mockOptions: { title?: string; headerTitle?: () => ReactNode } = {};
jest.mock('expo-router', () => ({
  usePreventRemove: () => {},
  Stack: {
    Screen: ({ options }: { options: typeof mockOptions }) => {
      mockOptions = options;
      return null;
    },
  },
}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useLayoutClass: () => mockLayout }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/files/CodeEditor', () => ({ CodeEditor: () => null }));
jest.mock('@/components/files/code/CodePanels', () => ({ CodePanels: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/DocumentView', () => ({ DocumentView: () => null }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
// The "more" menu of a narrow header has a test of its own, and brings the sheet's keyboard module.
jest.mock('@/components/files/FileMenu', () => ({ FileMenu: () => null }));
jest.mock('@/components/files/FontSizeButtons', () => ({ FontSizeButtons: () => null }));
jest.mock('@/components/files/ImagePreview', () => ({ ImagePreview: () => null }));
jest.mock('@/components/files/ShareButton', () => ({ ShareButton: () => null }));
jest.mock('@/components/HeaderButton', () => ({ HeaderButton: () => null }));
jest.mock('@/files/download', () => ({ downloadSupported: () => false }));
jest.mock('@/files/live/useLiveCode', () => ({ useLiveCode: () => ({ can: null, note: null, problems: [], onLive: () => {} }), useUsageCounts: () => [] }));
jest.mock('@/components/files/ProblemsLine', () => ({ ProblemsLine: () => null }));
jest.mock('@/components/files/HtmlPreview', () => ({ HtmlPreview: () => null }));
jest.mock('@/components/files/JsonTree', () => ({ JsonTree: () => null }));
jest.mock('@/components/files/EditorTools', () => ({ EditorStatusLine: () => null, EditorToolsSheet: () => null, saveFirst: () => {} }));
jest.mock('@/editor/prefs', () => ({ useEditorPrefs: () => ({ prefs: {}, canHave: () => true, toggle: () => {} }) }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/files/markdown-mode', () => ({ initialRaw: () => false, rememberRaw: () => {} }));
jest.mock('@/files/file-source', () => ({
  sourceKey: () => ['local-file', 'content://a/1'],
  sourceName: () => 'README.md',
  sourcePlace: () => ({ root: '', path: 'README.md' }),
  readSource: async () => ({ ok: true, previewType: 'text', content: '', version: '1' }),
}));
// The unsaved text has a test of its own (unsaved-text.test.tsx): nothing was left of the file here.
jest.mock('@/files/drafts/link', () => ({ draftLink: () => null }));
jest.mock('@/files/drafts/device-copy', () => ({ readCopy: () => null, writeCopy: async () => true, dropCopy: () => {} }));
jest.mock('@/store/connection', () => ({ useConnection: () => true, useCapability: () => false, onDesktopEvent: () => () => {} }));

const mounted: ReturnType<typeof createRoot>[] = [];
async function draw(element: ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
  });
  return renderer;
}

afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

describe('the title of an open file', () => {
  it('is the whole name on two lines in a narrow window', async () => {
    mockLayout = 'compact';
    await draw(<FileView source={{ kind: 'local', uri: 'content://a/1' }} />);
    const title = await draw(<>{mockOptions.headerTitle?.()}</>);
    expect(textsOf(title)).toEqual(['README.md']);
    expect(title.container.queryAll((node) => node.props.numberOfLines === 2)).toHaveLength(1);
    expect(mockOptions.title).toBe('README.md');
  });

  it("is the navigator's own where there is room", async () => {
    mockLayout = 'expanded';
    await draw(<FileView source={{ kind: 'local', uri: 'content://a/1' }} />);
    expect(mockOptions.headerTitle).toBeUndefined();
  });
});
