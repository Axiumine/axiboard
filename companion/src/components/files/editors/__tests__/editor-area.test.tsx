// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useState } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { NO_EDITORS, openTab, openToSide, tabId, type Editors } from '@/files/editors/model';
import { EditorArea } from '../EditorArea';

let mockClass = 'expanded';
let mockStays = false;
const mockLeave = jest.fn(async (_key?: string) => !mockStays);
const mockWindow = jest.fn();
const mockMounted = new Set<string>();
jest.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
jest.mock('@expo/vector-icons/Ionicons', () => () => null);
jest.mock('@/layout/size', () => ({ useLayoutClass: () => mockClass }));
jest.mock('@/windows/PopOut', () => ({ useFileWindow: () => mockWindow }));
jest.mock('@/files/drafts/open-files', () => ({ leaveFiles: (key?: string) => mockLeave(key), useUnsavedFiles: () => ['|/shop/b.ts'] }));
jest.mock('@/files/drafts/useFileDrafts', () => ({ useFileDrafts: () => [{ place: { root: '/shop', relativePath: 'c.ts' } }] }));
jest.mock('@/components/files/FileIcon', () => ({ FileIcon: () => null }));
jest.mock('@/components/files/FileView', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    FileView: ({ source, isFront }: { source: { path: string }; isFront: boolean }) => {
      react.useEffect(() => {
        mockMounted.add(source.path);
        return () => void mockMounted.delete(source.path);
      }, [source.path]);
      return isFront ? <Text>{`front ${source.path}`}</Text> : null;
    },
  };
});
jest.mock('@/components/Sheet', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: ({ options }: { options: { label: string; onPress: () => void; disabled?: boolean }[] }) =>
      options.map(({ label, onPress, disabled }) => (
        <Text key={label} onPress={disabled ? undefined : onPress}>
          {label}
        </Text>
      )),
  };
});

const at = (path: string) => ({ root: '/shop', path });
const open = (...paths: string[]): Editors => paths.reduce((now, path) => openTab(now, at(path)), NO_EDITORS);

async function draw(start: Editors) {
  let now = start;
  const reveal = jest.fn();
  function Page() {
    const [editors, setEditors] = useState(start);
    now = editors;
    return <EditorArea editors={editors} onChange={setEditors} onReveal={reveal} />;
  }
  const screen = createRoot();
  await act(async () => {
    screen.render(<Page />);
  });
  type Fiber = { memoizedProps?: { onLongPress?: () => void }; return: Fiber | null };
  const menu = async (name: string) => {
    let node = screen.container.queryAll((each) => each.type === 'Text' && each.children.join('').startsWith(name))[0]!.unstable_fiber as Fiber | null;
    while (node && !node.memoizedProps?.onLongPress) node = node.return;
    await act(async () => node!.memoizedProps!.onLongPress!());
  };
  return { screen, menu, reveal, shown: () => now.groups.map(({ tabs, active }) => tabs.map((tab) => (tabId(tab) === active ? `[${tab.path}]` : tab.path)).join(' ')) };
}

beforeEach(() => {
  mockClass = 'expanded';
  mockStays = false;
  mockLeave.mockClear();
  mockMounted.clear();
});

describe('the files open beside the tree', () => {
  it('stay open as another one is shown, the last few of them', async () => {
    const { screen } = await draw(open('a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts'));
    expect([...mockMounted]).toEqual(['f.ts']);
    for (const name of ['a.ts', 'b.ts', 'd.ts', 'e.ts']) await pressText(screen, name);
    expect([...mockMounted].sort()).toEqual(['a.ts', 'b.ts', 'd.ts', 'e.ts']);
    expect(textsOf(screen)).toContain('front e.ts');
    expect(mockLeave).not.toHaveBeenCalled();
  });

  it('close once what is typed in them is settled', async () => {
    const { screen, shown } = await draw(open('a.ts', 'b.ts'));
    mockStays = true;
    await pressLabel(screen, 'Close b.ts');
    expect(mockLeave).toHaveBeenCalledWith('|/shop/b.ts');
    expect(shown()).toEqual(['a.ts [b.ts]']);
    mockStays = false;
    await pressLabel(screen, 'Close b.ts');
    expect(shown()).toEqual(['[a.ts]']);
  });

  it('open at the side, where the same file closes without a question', async () => {
    const { screen, menu, shown, reveal } = await draw(open('a.ts', 'b.ts'));
    await menu('a.ts');
    await pressText(screen, 'Open to the side');
    expect(shown()).toEqual(['a.ts [b.ts]', '[a.ts]']);
    expect(textsOf(screen)).toContain('front a.ts');
    await menu('a.ts');
    await pressText(screen, 'Show in the tree');
    expect(reveal).toHaveBeenCalledWith(expect.objectContaining(at('a.ts')));
    await pressText(screen, 'Open in a window of its own');
    expect(mockWindow).toHaveBeenCalledWith('file', { root: '/shop', path: 'a.ts' });
    await pressText(screen, 'Close');
    expect(mockLeave).not.toHaveBeenCalled();
    expect(shown()).toEqual(['[b.ts]', '[a.ts]']);
    await menu('b.ts');
    expect(await pressText(screen, 'Close others')).toBe(false);
    await pressText(screen, 'Close all');
    expect(shown()).toEqual(['[a.ts]']);
  });

  it('are one strip, with no side, in an area as wide as a phone', async () => {
    mockClass = 'compact';
    const { screen, menu, shown } = await draw(openToSide(open('a.ts', 'b.ts'), at('a.ts')));
    expect(textsOf(screen).filter((text) => text === 'a.ts')).toHaveLength(1);
    await menu('a.ts');
    expect(textsOf(screen)).not.toContain('Open to the side');
    await pressText(screen, 'Close');
    // Closed at both sides.
    expect(mockLeave).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(['[b.ts]']);
  });

  it('say which ones have text that is not saved', async () => {
    const { screen } = await draw(open('a.ts', 'b.ts', 'c.ts'));
    for (const [label, count] of [
      ['a.ts', 1],
      ['b.ts, not saved', 1],
      ['c.ts, not saved', 1],
    ] as const)
      expect(screen.container.queryAll((node) => node.props.accessibilityLabel === label)).toHaveLength(count);
  });
});
