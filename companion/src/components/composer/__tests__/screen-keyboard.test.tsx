// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement } from 'react';
import { Platform } from 'react-native';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import ScheduleScreen from '@/app/schedule';
import { FileView } from '@/components/files/FileView';
import { FactoryTab } from '@/components/project/tabs/FactoryTab';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), useBottomInset: () => 0 }));
jest.mock('@/components/composer/KeyboardSpacer', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { KeyboardSpacer: () => <View testID="keyboard-spacer" /> };
});
jest.mock('@tanstack/react-query', () => ({ QueryClient: class {}, useQuery: () => ({ data: undefined, isLoading: true }), useQueryClient: () => ({}) }));
jest.mock('expo-router', () => ({ router: {}, usePreventRemove: () => {}, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ projectId: 'p' }) }));
jest.mock('@/store/connection', () => ({ request: jest.fn(), useCapability: () => false, useConnection: () => true, onDesktopEvent: () => () => {} }));
jest.mock('@/files/drafts/device-copy', () => ({ readCopy: () => null, writeCopy: async () => true, dropCopy: () => {} }));
jest.mock('@/projects/queries', () => ({ act: jest.fn(), useProject: () => ({ project: undefined }), useMinute: () => 0 }));

// What the file view shows, none of which moves for the keyboard.
jest.mock('expo-sharing', () => ({}));
jest.mock('@/components/files/DocumentView', () => ({ DocumentView: () => null }));
jest.mock('@/components/files/CodeEditor', () => ({ CodeEditor: () => null }));
jest.mock('@/components/files/DocumentView', () => ({ DocumentView: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/components/files/FileMenu', () => ({ FileMenu: () => null }));
jest.mock('@/components/files/FontSizeButtons', () => ({ FontSizeButtons: () => null }));
jest.mock('@/components/files/ImagePreview', () => ({ ImagePreview: () => null }));
jest.mock('@/files/live/useLiveCode', () => ({ useLiveCode: () => ({ can: null, note: null, problems: [], onLive: () => {} }), useUsageCounts: () => [] }));
jest.mock('@/components/files/ProblemsLine', () => ({ ProblemsLine: () => null }));
jest.mock('@/components/files/HtmlPreview', () => ({ HtmlPreview: () => null }));
jest.mock('@/components/files/JsonTree', () => ({ JsonTree: () => null }));
jest.mock('@/components/files/EditorTools', () => ({ EditorStatusLine: () => null, EditorToolsSheet: () => null, saveFirst: () => {} }));
jest.mock('@/editor/prefs', () => ({ useEditorPrefs: () => ({ prefs: {}, canHave: () => true, toggle: () => {} }) }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/components/files/ShareButton', () => ({ ShareButton: () => null }));
jest.mock('@/components/HeaderButton', () => ({ HeaderButton: () => null }));
jest.mock('@/files/download', () => ({ downloadSupported: () => false }));
jest.mock('@/files/markdown-mode', () => ({ initialRaw: () => false, rememberRaw: () => {} }));
jest.mock('@/files/file-source', () => ({ sourceKey: () => [], sourceName: () => 'a.txt', sourcePlace: () => ({ root: '/r', path: 'a.txt' }) }));

// The parts of the Factory tab.
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/project/useTabScroll', () => ({ useTabScroll: () => ({}) }));
jest.mock('@/components/factory/FactoryEnable', () => ({}));
jest.mock('@/components/factory/FactoryJobsSection', () => ({}));
jest.mock('@/components/factory/FactoryRunSection', () => ({}));
jest.mock('@/components/factory/FactoryRunSectionReduced', () => ({}));
jest.mock('@/components/factory/FactorySettings', () => ({}));
jest.mock('@/components/factory/FactoryQueueSheet', () => ({}));
jest.mock('@/components/factory/FactoryTimeline', () => ({}));
jest.mock('@/components/factory/FactoryViewBar', () => ({}));
jest.mock('@/factory/job-store', () => ({ useFactoryView: () => ['jobs', () => {}], useFormDraft: () => [null, () => {}] }));
jest.mock('@/factory/queries', () => ({ useFactoryFull: () => false, useFactoryState: () => ({ isLoading: true }), useFactorySupported: () => true }));

const SCREENS: [string, () => ReactElement][] = [
  ['the schedule form', () => <ScheduleScreen />],
  ['a file', () => <FileView source={{ kind: 'project', root: '/r', path: 'a.txt' }} />],
  ['the Factory tab', () => <FactoryTab project={{ id: 'p' } as never} />],
];

async function spacers(os: typeof Platform.OS, screen: () => ReactElement) {
  Platform.OS = os;
  const renderer = createRoot();
  await act(async () => {
    renderer.render(screen());
  });
  const found = renderer.container.queryAll((node) => node.props.testID === 'keyboard-spacer').length;
  await act(async () => {
    renderer.unmount();
  });
  return found;
}

describe.each(SCREENS)('%s and the keyboard', (_name, screen) => {
  it('keeps above it on Android, with the spacer of a session', async () => {
    expect(await spacers('android', screen)).toBe(1);
  });

  it('adds nothing on iOS, which moves the content itself', async () => {
    expect(await spacers('ios', screen)).toBe(0);
  });
});
