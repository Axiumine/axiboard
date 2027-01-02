// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';

import { FolderSettings } from '@/components/settings/FolderSettings';
import { ChooseFolder } from '@/components/worktrees/ChooseFolder';
import { computer } from '@/overview/testing/fake-connection';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import type { ListGroup } from '@/sessions/view';
import { GroupMenu } from '../Groups';

// A folder added to the lists of sessions, and one hidden from them: from its settings, or from the menu of a worktree.

jest.mock('@/components/project/ProjectActions', () => ({ ProjectActions: () => null }));

let screen: ReturnType<typeof newScreen>;
const draw = async (what: React.ReactElement) => {
  await screen.draw(<QueryClientProvider client={queryClient}>{what}</QueryClientProvider>);
  await screen.pass(0);
};
const OFFERED = ['add-project', 'remove-project', 'set-folder-settings', 'get-global-settings'];
let alert: jest.SpiedFunction<typeof Alert.alert>;
/** The answer to the question that is open: its button of that name. */
const answer = (label: string) =>
  act(async () => {
    alert.mock.lastCall?.[2]?.find(({ text }) => text === label)?.onPress?.();
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  computer.reset();
  computer.offers(...OFFERED);
  computer.answers({
    'add-project': () => ({ ok: true }),
    'remove-project': () => ({ ok: true }),
    'list-folders': () => ({ path: '/w/new', parent: null, folders: [] }),
    'get-project-tree': () => ({ projects: [] }),
    'get-projects': () => [],
    'get-folder-settings': () => ({}),
    'get-global-settings': () => ({}),
  });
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

describe('a folder to start in', () => {
  const onPick = jest.fn();
  const open = async () => {
    await draw(<ChooseFolder start={null} onPick={onPick} />);
    await screen.tap('Choose a folder…');
    await screen.pass(0);
  };

  it('is used as it is, or added to the lists first', async () => {
    await open();
    await screen.tap('Start here');
    expect(onPick.mock.calls).toEqual([['/w/new']]);
    expect(computer.callsOf('add-project')).toEqual([]);
    await open();
    await screen.tap('Add to the lists');
    expect(computer.callsOf('add-project')).toEqual([['/w/new']]);
    expect(onPick.mock.calls).toEqual([['/w/new'], ['/w/new']]);
    // The folders are closed once one is chosen.
    expect(screen.has('Start here')).toBe(false);
  });

  it('says why it was not added, and is not chosen', async () => {
    computer.answers({ 'add-project': () => ({ error: 'This folder is not answering' }) });
    await open();
    await screen.tap('Add to the lists');
    expect(alert).toHaveBeenCalledWith('Could not add the folder', 'This folder is not answering');
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.has('Start here')).toBe(true);
  });

  it('is only used with an older computer', async () => {
    computer.offers();
    await open();
    expect(screen.has('Start here')).toBe(true);
    expect(screen.has('Add to the lists')).toBe(false);
  });
});

describe('a worktree', () => {
  const PATH = '/w/web/.claude/worktrees/fix';
  const menu = (path: string) => draw(<GroupMenu group={{ key: 'f', label: 'fix', kind: 'folder', path, cards: [], older: [] } as unknown as ListGroup} sessions={[]} inProject={false} onClose={() => {}} />);

  it('is hidden from the menu of its group, after a question', async () => {
    await menu(PATH);
    await screen.tap('Hide worktree…');
    expect(alert.mock.lastCall?.slice(0, 2)).toEqual(['Hide worktree “fix”?', 'Session files are not deleted.']);
    expect(computer.callsOf('remove-project')).toEqual([]);
    await answer('Cancel');
    expect(computer.callsOf('remove-project')).toEqual([]);
    await answer('Hide');
    expect(computer.callsOf('remove-project')).toEqual([[PATH]]);
  });

  it('is what the menu hides: another folder has it in its settings', async () => {
    await menu('/w/web');
    expect(screen.has('Folder settings')).toBe(true);
    expect(screen.has('Hide worktree…')).toBe(false);
    await act(async () => computer.offers());
    await menu(PATH);
    expect(screen.has('Hide worktree…')).toBe(false);
  });
});

describe('the settings of a folder', () => {
  it('hide it, and close', async () => {
    await draw(<FolderSettings path="/w/web" />);
    await screen.tap('Hide this folder…');
    expect(alert.mock.lastCall?.[0]).toBe('Hide “w/web” from the lists?');
    await answer('Hide');
    expect(computer.callsOf('remove-project')).toEqual([['/w/web']]);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('stay open when it could not be hidden', async () => {
    computer.answers({ 'remove-project': () => ({ error: 'The settings are busy' }) });
    await draw(<FolderSettings path="/w/web" />);
    await screen.tap('Hide this folder…');
    await answer('Hide');
    expect(alert).toHaveBeenLastCalledWith('Could not hide the folder', 'The settings are busy');
    expect(router.back).not.toHaveBeenCalled();
  });
});
