// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';

import type { LocalOpened } from '@/files/local-opened';
import { computer, useConnection } from '@/overview/testing/fake-connection';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import { OpenedFiles } from '../OpenedFiles';

// The Files page: what is pinned, in the order the user gives, the projects pinned to the top, several files at once, and a
// search that looks inside them.

const mockLocal: LocalOpened[] = [];
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/layout/shown', () => ({ useShown: () => true }));
jest.mock('@/files/local-opened', () => ({ loadLocalOpened: () => mockLocal, removeLocalOpened: () => [], saveLocalOpened: () => {} }));
jest.mock('@/components/files/FileIcon', () => ({ FileIcon: () => null }));

const file = (filePath: string) => ({ filePath, filename: filePath.split('/').pop() ?? '', displayPath: '~', modified: null, exists: true });
const agents = (name: string) => ({ folder: `-w-${name}`, projectPath: `/w/${name}`, shortName: name, files: [file(`/w/${name}/${name}.md`)] });
const memories = { global: { files: [] }, projects: [agents('web'), agents('shop')] };
const PINNED = ['/n/one.md', '/n/two.md', '/n/three.md'];
const lists = (pinned: string[] = PINNED, pinnedProjects: string[] = []) => ({
  opened: [
    { ...file('/n/open.md'), openedAt: '' },
    { ...file('/n/other.md'), openedAt: '' },
  ],
  pinned: pinned.map(file),
  pinnedProjects,
});

const METHODS = ['get-opened-files', 'set-file-pinned', 'remove-opened-file', 'move-pinned-file', 'set-files-project-pinned', 'move-pinned-files-project', 'search'];
let screen: ReturnType<typeof newScreen>;
const draw = async (query = '') => {
  await screen.draw(
    <QueryClientProvider client={queryClient}>
      <OpenedFiles query={query} />
    </QueryClientProvider>,
  );
  await screen.pass(300);
};
const settle = () => screen.pass(0);
const pick = async (row: string, choice: string) => {
  await screen.longPress(row);
  await screen.tap(choice);
  await settle();
};
/** The files and the titles in sight, from the top. */
const order = (names: string[]) =>
  screen
    .texts()
    .filter((text) => names.includes(text))
    .filter((text, at, all) => all.indexOf(text) === at);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockLocal.length = 0;
  computer.reset();
  useConnection.setState({ desktop: { deviceId: 'd' } } as never);
  computer.answers({ 'get-opened-files': () => lists(), 'get-memories': () => memories, 'get-project-tree': () => ({ projects: [] }), 'locate-file': () => null, search: () => [] });
  computer.offers(...METHODS);
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  await act(async () => {
    queryClient.clear();
  });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the pinned files', () => {
  it('move one place among themselves, and the list is the one the computer answers with', async () => {
    computer.answers({ 'move-pinned-file': () => lists(['/n/two.md', '/n/one.md', '/n/three.md']) });
    await draw();
    await screen.longPress('one.md, pinned');
    expect(screen.can('Move up')).toBe(false);
    await screen.tap('Move down');
    await settle();
    expect(computer.callsOf('move-pinned-file')).toEqual([['/n/one.md', 1]]);
    expect(order(['one.md', 'two.md', 'three.md'])).toEqual(['two.md', 'one.md', 'three.md']);
    // The menu is still there, on where the file is now.
    expect(screen.can('Move up')).toBe(true);
    await screen.tap('Move down');
    expect(computer.callsOf('move-pinned-file').at(-1)).toEqual(['/n/one.md', 2]);
  });

  it('have no place to move to while they are not pinned, or with an older computer', async () => {
    await draw();
    await screen.longPress('open.md');
    expect(screen.has('Move up')).toBe(false);
    await screen.tap('Cancel');
    await act(async () => computer.offers('get-opened-files', 'set-file-pinned'));
    await screen.longPress('one.md, pinned');
    expect(screen.has('Unpin')).toBe(true);
    expect(screen.has('Move up')).toBe(false);
  });
});

describe('the projects', () => {
  // Few files: a list draws its first ten rows only, until it has a size.
  const few = (pinnedProjects: string[] = []) => ({ ...lists([], pinnedProjects), opened: [{ ...file('/n/open.md'), openedAt: '' }] });
  beforeEach(() => computer.answers({ 'get-opened-files': () => few() }));

  it('are pinned to the top, and put in order there', async () => {
    computer.answers({ 'set-files-project-pinned': () => few(['-w-web', '-w-shop']), 'move-pinned-files-project': () => few(['-w-shop', '-w-web']) });
    await draw();
    await screen.tap('More for shop');
    expect(screen.has('Move up')).toBe(false);
    await screen.tap('Pin project to the top');
    await settle();
    expect(computer.callsOf('set-files-project-pinned')).toEqual([['-w-shop', true]]);
    expect(order(['Opened', 'web', 'shop'])).toEqual(['web', 'shop', 'Opened']);
    await screen.tap('More for shop');
    expect(screen.can('Move down')).toBe(false);
    await screen.tap('Move up');
    await settle();
    expect(computer.callsOf('move-pinned-files-project')).toEqual([['-w-shop', 0]]);
    expect(order(['web', 'shop'])).toEqual(['shop', 'web']);
    expect(screen.can('Move up')).toBe(false);
    await screen.tap('Unpin project');
    expect(computer.callsOf('set-files-project-pinned').at(-1)).toEqual(['-w-shop', false]);
  });

  it('have no menu with an older computer', async () => {
    computer.offers('get-opened-files');
    await draw();
    expect(screen.labels().filter((label) => label.startsWith('More for'))).toEqual([]);
    expect(screen.has('shop')).toBe(true);
  });
});

describe('several files', () => {
  const answers = () => computer.answers({ 'set-file-pinned': () => lists(), 'remove-opened-file': () => lists() });

  it('are ticked, pinned together, and the page is as before', async () => {
    answers();
    await draw();
    await pick('open.md', 'Select');
    expect(screen.has('1 file')).toBe(true);
    await screen.tap('other.md');
    await screen.tap('one.md, pinned');
    expect(screen.has('3 files')).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
    // Only what is not pinned yet.
    await screen.tap('Pin');
    await settle();
    expect(computer.callsOf('set-file-pinned')).toEqual([
      ['/n/open.md', true],
      ['/n/other.md', true],
    ]);
    expect(screen.has('3 files')).toBe(false);
  });

  it('are taken off the list after a question, and unpinned', async () => {
    answers();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await draw();
    await pick('open.md', 'Select');
    await screen.tap('two.md, pinned');
    await screen.tap('Remove from list');
    expect(computer.callsOf('remove-opened-file')).toEqual([]);
    expect(alert.mock.calls[0]?.[0]).toBe('Remove 1 file from the list?');
    await act(async () => alert.mock.calls[0]?.[2]?.[1]?.onPress?.());
    expect(computer.callsOf('remove-opened-file')).toEqual([['/n/open.md']]);
    await pick('two.md, pinned', 'Select');
    await screen.tap('Unpin');
    await settle();
    expect(computer.callsOf('set-file-pinned')).toEqual([['/n/two.md', false]]);
  });

  it('are ticked and unticked, and the last one unticked ends it', async () => {
    await draw();
    await pick('open.md', 'Select');
    await screen.tap('open.md');
    expect(screen.has('1 file')).toBe(false);
    await pick('open.md', 'Select');
    await screen.tap('Cancel');
    expect(screen.has('1 file')).toBe(false);
  });

  it('stop at the first the computer refuses, and it is told', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    computer.answers({ 'set-file-pinned': () => ({ error: 'Not now' }) });
    await draw();
    await pick('open.md', 'Select');
    await screen.tap('other.md');
    await screen.tap('Pin');
    await settle();
    expect(alert.mock.calls).toEqual([['That did not work', 'Not now']]);
    expect(computer.callsOf('set-file-pinned')).toHaveLength(1);
  });

  it('are those of the computer alone', async () => {
    mockLocal.push({ uri: 'file:///mine.txt', name: 'mine.txt', openedAt: 0 } as unknown as LocalOpened);
    await draw();
    await screen.longPress('mine.txt');
    expect(screen.has('Select')).toBe(false);
    await screen.tap('Cancel');
    await pick('open.md', 'Select');
    await screen.tap('mine.txt');
    expect(screen.has('1 file')).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('the search', () => {
  it('finds the agent files and the opened ones by their text', async () => {
    computer.answers({ search: (type: string) => [{ id: type === 'memory' ? '/w/shop/shop.md' : '/n/other.md', snippet: '' }] });
    await draw('deploy');
    expect(order(['one.md', 'open.md', 'other.md', 'web.md', 'shop.md'])).toEqual(['other.md', 'shop.md']);
    expect(computer.callsOf('search')).toEqual([
      ['memory', 'deploy', false],
      ['opened', 'deploy', false],
    ]);
  });
});
