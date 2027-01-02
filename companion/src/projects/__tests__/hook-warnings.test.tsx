// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A worktree that is there although a hook of it failed: New project and Attach folder say so.
import { act, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import FolderPickerScreen from '@/app/folders';
import NewProjectScreen from '@/app/new-project';

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn() };
const mockAct = jest.fn<(...args: unknown[]) => Promise<unknown>>();

jest.mock('expo-router', () => ({
  router: { back: () => mockRouter.back(), replace: (to: unknown) => mockRouter.replace(to), push: (to: unknown) => mockRouter.push(to) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ projectId: 'p' }),
}));
jest.mock('@expo/vector-icons/Ionicons', () => () => null);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey[0] === 'folders' ? { path: '/work/libs', folders: [] } : undefined, isLoading: false }),
  useQueryClient: () => ({ invalidateQueries: () => {} }),
}));
jest.mock('@/store/connection', () => ({ useConnection: (pick: (s: unknown) => unknown) => pick({ status: { state: 'online' } }), useCapability: () => false, request: jest.fn() }));
jest.mock('@/projects/queries', () => ({ act: (...args: unknown[]) => mockAct(...args) }));
jest.mock('@/projects/new-project', () => ({ useNewFolders: () => ({ folders: [], scanning: false, add: () => {}, change: () => {}, remove: () => {} }) }));
jest.mock('@/projects/icon', () => ({ pickIcon: jest.fn(), uploadIcon: jest.fn() }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/projects/CreatePreview', () => ({ CreatePreview: () => null }));
jest.mock('@/components/projects/NewProjectFolder', () => ({ NewProjectFolder: () => null }));
jest.mock('@/components/project/Section', () => ({ Section: ({ children }: { children?: unknown }) => children ?? null, SectionLink: () => null }));
jest.mock('@/components/factory/FactoryButton', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return { FactoryButton: (props: Record<string, unknown>) => createElement('button', props) };
});

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

beforeEach(() => {
  mockAct.mockReset();
  alert.mockClear();
  mockRouter.back.mockClear();
});

async function draw(screen: ReactElement) {
  const renderer = createRoot();
  await act(async () => {
    renderer.render(screen);
  });
  return renderer.container;
}

describe('a hook of a new worktree that failed', () => {
  it('is said after the project is made', async () => {
    const container = await draw(<NewProjectScreen />);
    const [name] = container.queryAll((node) => node.props.placeholder === 'Website redesign');
    await act(async () => name?.props.onChangeText('Shop'));
    const create = async (answer: object) => {
      mockAct.mockResolvedValueOnce({ project: { id: 'p9' }, ...answer });
      const [button] = container.queryAll((node) => node.type === 'button');
      await act(async () => button?.props.onPress());
    };
    await create({ warnings: ['a: its hook failed', 'b: its hook failed'] });
    expect(alert.mock.calls).toEqual([['Project created', 'a: its hook failed\nb: its hook failed']]);
    await create({ warnings: [] });
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('is said once the folder is attached', async () => {
    const container = await draw(<FolderPickerScreen />);
    const attach = async (answer: unknown) => {
      mockAct.mockResolvedValueOnce(answer);
      const host = container.queryAll((found) => !!found.props.onClick && found.queryAll((inner) => inner.children.includes('Attach this folder')).length > 0).at(-1);
      await act(async () => host?.props.onClick({ stopPropagation() {} }));
    };
    await attach({ ok: true, warning: 'The worktree is there, but a hook of it failed: no' });
    expect(alert.mock.calls).toEqual([['The folder is attached', 'The worktree is there, but a hook of it failed: no']]);
    await attach({ ok: true });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(mockRouter.back).toHaveBeenCalledTimes(2);
  });
});
