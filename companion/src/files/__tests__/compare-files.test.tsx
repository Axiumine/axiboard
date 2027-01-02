// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, textsOf } from '@/activity/testing/press';
import CompareFilesScreen from '@/app/compare-files';
import KnowledgeFileScreen from '@/app/knowledge/file';
import { queryClient } from '@/remote/query';

let mockParams: Record<string, string> = {};
const mockFiles: Record<string, object> = {};
const mockPush = jest.fn();
const mockAsked = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/windows/PopOut', () => ({ PopOutButton: () => null }));
jest.mock('@/components/git/DiffBody', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { DiffBody: ({ lines }: { lines: { type: string; text: string }[] }) => lines.map((line, i) => <Text key={i}>{line.text}</Text>) };
});
jest.mock('@/components/knowledge/views', () => ({ openSymbol: (...at: unknown[]) => mockPush(at) }));
jest.mock('@/knowledge/queries', () => ({
  useKnowledgeQuery: (...asked: unknown[]) => {
    mockAsked(...asked);
    return {
      data: {
        cols: ['qn', 'label', 'file', 'lines'],
        rows: [
          ['shop.cart.total', 'Function', 'src/cart.ts', '3-9'],
          ['x.other', 'Function', 'lib/src/cart.ts', '1-2'],
        ],
        total: 2,
      },
    };
  },
}));
jest.mock('@/store/connection', () => ({ useConnection: () => true, useCapability: () => false, onDesktopEvent: () => () => {}, onComputerChange: () => () => {}, hasCapability: () => false, request: async (_method: string, [root, path]: string[]) => mockFiles[`${root}/${path}`] }));

const mounted: ReturnType<typeof createRoot>[] = [];
async function open(Screen: () => React.ReactNode, params: Record<string, string>) {
  mockParams = params;
  const screen = createRoot();
  mounted.push(screen);
  await act(async () => {
    screen.render(
      <QueryClientProvider client={queryClient}>
        <Screen />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return screen;
}
afterEach(async () => {
  for (const screen of mounted.splice(0)) {
    await act(async () => {
      screen.unmount();
    });
  }
  queryClient.clear();
});

const text = (content: string) => ({ ok: true, previewType: 'text', content });

describe('two files compared', () => {
  const both = { otherRoot: '/shop', other: 'a.ts', root: '/site', path: 'b.ts' };

  it('show what each has and the other has not', async () => {
    Object.assign(mockFiles, { '/shop/a.ts': text('one\ntwo\n'), '/site/b.ts': text('one\n2\n') });
    const texts = textsOf(await open(CompareFilesScreen, both)).join('\n');
    expect(texts).toContain('− a.ts\n+ b.ts');
    expect(texts).toContain('two');
    expect(texts).toContain('2');
  });

  it('say that they are the same, or why one cannot be read', async () => {
    Object.assign(mockFiles, { '/site/b.ts': text('one\ntwo\n') });
    expect(textsOf(await open(CompareFilesScreen, both))).toContain('The two files are the same.');
    queryClient.clear();
    Object.assign(mockFiles, { '/site/b.ts': { ok: false, error: 'The file does not exist' } });
    expect(textsOf(await open(CompareFilesScreen, both))).toContain('b.ts: The file does not exist');
    queryClient.clear();
    Object.assign(mockFiles, { '/site/b.ts': { ok: true, previewType: 'image' } });
    expect(textsOf(await open(CompareFilesScreen, both))).toContain('b.ts: It is not a text file.');
  });
});

describe('the symbols of a file', () => {
  it('are those of that file alone, and lead to each', async () => {
    const screen = await open(KnowledgeFileScreen, { projectId: 'p', folder: '/shop', path: 'src/cart.ts' });
    expect(mockAsked).toHaveBeenCalledWith('p', '/shop', 'search_graph', { file_pattern: 'src/cart.ts', limit: 200 }, true);
    expect(textsOf(screen)).toContain('total');
    expect(textsOf(screen)).not.toContain('other');
    await pressLabel(screen, 'total, Function, src/cart.ts:3');
    expect(mockPush).toHaveBeenCalledWith(['p', '/shop', 'shop.cart.total']);
  });
});
