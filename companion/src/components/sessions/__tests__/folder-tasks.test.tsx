// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a folder that is in no project: from the menu of its group to the screen that runs them.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import TasksScreen from '@/app/tasks';
import type { ListGroup } from '@/sessions/view';
import { GroupMenu } from '../Groups';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, useIsFocused: () => false, useLocalSearchParams: () => mockParams }));
jest.mock('@/components/project/ProjectActions', () => ({ ProjectActions: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

const group = { key: 'f', label: 'notes', kind: 'folder', path: '/code/notes', cards: [], older: [] } as unknown as ListGroup;
const menu = () => show(<GroupMenu group={group} sessions={[]} inProject={false} onClose={() => {}} />);

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  desktop.answers['get-project-tree'] = () => ({ projects: [] });
  desktop.answers['list-folder-tasks'] = () => ({ tasks: [{ label: 'dev' }] });
  desktop.answers['list-project-tasks'] = () => ({ tasks: [{ label: 'build' }] });
  desktop.answers['start-task'] = () => ({ running: true });
});
afterEach(unmountAll);

it('are in the menu of the folder, with a computer that lets a device run them', async () => {
  expect(await press(await menu(), 'Tasks')).toBe(false);
  await unmountAll();
  desktop.methods.add('list-folder-tasks');
  await tap(await menu(), 'Tasks');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/tasks', params: { folder: '/code/notes' } });
});

it('are listed and run by the folder alone', async () => {
  mockParams = { folder: '/code/notes' };
  const screen = await show(<TasksScreen />);
  expect(shows(screen, 'dev')).toBe(true);
  await tap(screen, 'Run');
  expect(asked('start-task')).toEqual([['/code/notes', 'dev']]);
  expect(asked('list-project-tasks')).toEqual([]);
});

it('of a project are asked as before', async () => {
  mockParams = { projectId: 'p' };
  desktop.answers['get-project-tree'] = () => ({ projects: [{ id: 'p', name: 'Shop', root: '/demo/shop', folders: [], tracks: [] }] });
  desktop.methods.add('get-project-tree');
  expect(shows(await show(<TasksScreen />), 'build')).toBe(true);
  expect(asked('list-folder-tasks')).toEqual([]);
  await unmountAll();
  mockParams = {};
  expect(shows(await show(<TasksScreen />), 'This project is gone.')).toBe(true);
});
