// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of the computer picked from a device: added to the Files tab, or the program of the code graph.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import { textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { AddFile } from '@/components/files/AddFile';
import { ProgramActions } from '@/components/knowledge/program';
import type { KnowledgeBinary } from '@axiboard/shared/remote/dto-review';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

const HOME = { path: '/home', parent: '/', folders: [{ name: 'notes', path: '/home/notes' }], files: [{ name: 'a.md', path: '/home/a.md' }], isCut: false };
const NOTES = { path: '/home/notes', parent: '/home', folders: [], files: [], isCut: false };
let listings: Record<string, unknown>;
let alerts: string[];

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  alerts = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message) => void alerts.push(`${title}: ${message}`));
  listings = { home: HOME, '/home/notes': NOTES, '/home': HOME };
  desktop.methods.add('add-opened-file').add('use-knowledge-program-file');
  desktop.answers['list-folder-files'] = ([path]) => listings[path ?? 'home'];
  desktop.answers['locate-file'] = () => null;
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('a file added to the Files of the computer', () => {
  const open = async () => {
    const screen = await show(<AddFile />);
    await tap(screen, 'Add a file of the computer…');
    return screen;
  };

  it('is found folder by folder, goes in the lists and opens', async () => {
    const lists = { opened: [], pinned: [], pinnedProjects: [] };
    desktop.answers['add-opened-file'] = () => ({ ...lists, added: '/real/a.md' });
    const screen = await open();
    await tap(screen, 'notes');
    expect(shows(screen, '/home/notes')).toBe(true);
    expect(shows(screen, 'Nothing in this folder.')).toBe(true);
    await tap(screen, 'Up');
    await tap(screen, 'a.md');
    expect(asked('add-opened-file')).toEqual([['/home/a.md']]);
    expect(queryClient.getQueryData(['opened-files'])).toEqual(lists);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/file', params: { listed: '/real/a.md' } });
    expect(shows(screen, 'sheet: Add a file of the computer')).toBe(false);
  });

  it('is not added when the computer refuses it, which says why', async () => {
    desktop.answers['add-opened-file'] = () => ({ error: 'File not found' });
    await tap(await open(), 'a.md');
    desktop.answers['add-opened-file'] = () => Promise.reject('gone');
    await unmountAll();
    await tap(await open(), 'a.md');
    expect(alerts).toEqual(['Not added: File not found', 'Not added: gone']);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('can be a hidden one, and a long folder says that it is cut', async () => {
    listings.home = { ...HOME, isCut: true };
    const screen = await open();
    expect(shows(screen, 'Only the first 1 files are shown.')).toBe(true);
    await tap(screen, 'Hidden files');
    expect(asked('list-folder-files').at(-1)).toEqual([null, true]);
  });

  it('comes from a folder that can be read, with the way back from one that cannot', async () => {
    listings['/home/notes'] = { error: 'Folder not found' };
    const screen = await open();
    await tap(screen, 'notes');
    expect(shows(screen, 'Folder not found')).toBe(true);
    await tap(screen, 'Back to the start');
    expect(shows(screen, 'a.md')).toBe(true);
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'a.md')).toBe(false);
  });

  it('says why nothing was read', async () => {
    desktop.answers['list-folder-files'] = () => Promise.reject(new Error('The connection was lost'));
    expect(shows(await open(), 'The connection was lost')).toBe(true);
  });

  it('is not offered by an older computer, nor with none', async () => {
    // A file with no name yet needs no computer until it is saved.
    desktop.methods.clear();
    expect(textsOf(await show(<AddFile />))).not.toContain('Add a file of the computer…');
    desktop.methods.add('add-opened-file');
    desktop.state.status = { state: 'offline' };
    const texts = textsOf(await show(<AddFile />));
    expect(texts).not.toContain('Add a file of the computer…');
    expect(texts).toContain('New untitled file');
  });
});

describe('the program of the code graph', () => {
  const bin = { found: null, canDownload: false } as unknown as KnowledgeBinary;
  beforeEach(() => {
    desktop.answers['list-knowledge-programs'] = () => ({ programs: [] });
  });

  it('is any file of the computer, which refuses one that is not it', async () => {
    desktop.answers['use-knowledge-program-file'] = () => ({ error: 'This file does not say a version of codebase-memory-mcp' });
    const screen = await show(<ProgramActions bin={bin} />);
    await tap(screen, 'Choose the program…');
    await tap(screen, 'Another file of the computer…');
    await tap(screen, 'a.md');
    expect(asked('use-knowledge-program-file')).toEqual([['/home/a.md']]);
    expect(alerts).toEqual(['Not changed: This file does not say a version of codebase-memory-mcp']);
  });

  it('is one of those found with an older computer, and the picker is left as it was', async () => {
    const screen = await show(<ProgramActions bin={bin} />);
    await tap(screen, 'Choose the program…');
    await tap(screen, 'Another file of the computer…');
    await tap(screen, 'Close sheet');
    expect(asked('use-knowledge-program-file')).toEqual([]);
    desktop.methods.clear();
    await unmountAll();
    const older = await show(<ProgramActions bin={bin} />);
    await tap(older, 'Choose the program…');
    expect(await press(older, 'Another file of the computer…')).toBe(false);
  });
});
