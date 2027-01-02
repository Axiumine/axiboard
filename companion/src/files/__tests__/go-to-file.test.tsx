// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import GoToFileScreen, { typedOf } from '@/app/go-to-file';
import { useProjectUiStore } from '@/projects/ui-store';
import { queryClient } from '@/remote/query';

const mockRouter = { replace: jest.fn(), dismissTo: jest.fn() };
const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockPrefs: Record<string, unknown> = {};
let mockClass = 'compact';
let mockOnline = true;
jest.mock('expo-router', () => ({ router: { replace: (to: unknown) => mockRouter.replace(to), dismissTo: (to: unknown) => mockRouter.dismissTo(to) }, useLocalSearchParams: () => ({ projectId: 'p' }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/files/FileIcon', () => ({ FileIcon: () => null }));
jest.mock('@/layout/size', () => ({ useLayoutClass: () => mockClass }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => mockPrefs, savePrefs: (patch: object) => Object.assign(mockPrefs, patch) }));
jest.mock('@/projects/queries', () => ({ useProject: () => ({ project: { id: 'p', name: 'Shop', root: '/plans', folders: [{ path: '/shop' }] } }) }));
jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => mockOnline, request: (method: string, params: unknown[]) => mockRequest(method, params) }));

type Field = { onChangeText(text: string): void; onSubmitEditing(): void };
const mounted: ReturnType<typeof createRoot>[] = [];
const settle = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
async function open() {
  const screen = createRoot();
  mounted.push(screen);
  await act(async () => {
    screen.render(
      <QueryClientProvider client={queryClient}>
        <GoToFileScreen />
      </QueryClientProvider>,
    );
  });
  const field = () => screen.container.queryAll((node) => node.type === 'TextInput')[0]!.props as unknown as Field;
  const type = async (text: string, wait = 180) => {
    await act(async () => field().onChangeText(text));
    await settle(wait);
    // The answer comes after the letters have settled.
    if (wait) await settle(20);
  };
  const enter = async () => {
    await act(async () => field().onSubmitEditing());
    await settle();
  };
  return { screen, type, enter };
}

beforeEach(() => {
  mockClass = 'compact';
  mockOnline = true;
  mockRouter.replace.mockClear();
  mockRouter.dismissTo.mockClear();
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (_method, [, query, most]) => ({
    files: [
      { folder: '/shop', rel: `src/${query}.ts` },
      { folder: '/plans', rel: `${query}.md` },
    ].slice(0, (most as number) ?? 2),
    total: 9,
  }));
  useProjectUiStore.setState({ byProject: {} });
  for (const key of Object.keys(mockPrefs)) delete mockPrefs[key];
});
afterEach(async () => {
  for (const screen of mounted.splice(0)) {
    await act(async () => {
      screen.unmount();
    });
  }
  queryClient.clear();
});

describe('Go to File', () => {
  it('asks the computer as the typing pauses, and opens the file on a phone', async () => {
    const { screen, type } = await open();
    expect(textsOf(screen).join(' ')).toContain('Type a part of the name');
    await type('c', 0);
    await type('cart');
    expect(mockRequest.mock.calls).toEqual([['find-project-files', [['/plans', '/shop'], 'cart']]]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['cart.ts', 'shop · src', 'cart.md', 'plans']));
    await pressText(screen, 'cart.ts');
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/file', params: { root: '/shop', path: 'src/cart.ts' } });
  });

  it('opens it at a line, in a tab beside the tree where there is room', async () => {
    mockClass = 'expanded';
    const { screen, type } = await open();
    await type('cart:12');
    await pressText(screen, 'cart.ts');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/project/[id]', params: { id: 'p' } });
    expect(useProjectUiStore.getState().get('p')).toMatchObject({ tab: 'files', files: { root: '/shop', editors: { groups: [{ tabs: [{ root: '/shop', path: 'src/cart.ts', line: 12 }] }] } } });
    // The tabs are there in the next run, and are what it lists with nothing typed.
    useProjectUiStore.setState({ byProject: {} });
    expect(textsOf((await open()).screen)).toContain('cart.ts');
  });

  it('opens with Return the first file of what is typed, not of the letter before', async () => {
    const { type, enter } = await open();
    await type('car');
    await type('cart', 0);
    await enter();
    expect(mockRequest).toHaveBeenLastCalledWith('find-project-files', [['/plans', '/shop'], 'cart', 1]);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/file', params: { root: '/shop', path: 'src/cart.ts' } });
  });

  it('says when nothing answers, and when there is no computer', async () => {
    mockRequest.mockResolvedValue({ files: [], total: 9 });
    const { screen, type, enter } = await open();
    await type('nothing');
    expect(textsOf(screen)).toContain('None of the 9 files of the project answers.');
    await enter();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    mockOnline = false;
    expect(textsOf((await open()).screen)).toContain('The computer is not connected.');
  });

  it('takes the line after the colon', () => {
    expect(typedOf(' cart.ts:12 ')).toEqual({ query: 'cart.ts', line: 12 });
    expect(typedOf('cart.ts:')).toEqual({ query: 'cart.ts' });
    expect(typedOf('a:b')).toEqual({ query: 'a:b' });
  });
});
