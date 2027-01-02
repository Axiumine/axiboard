// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { openBrowserAsync } from 'expo-web-browser';

import { ProjectHeader } from '@/computer/ProjectHeader';
import { computer } from '@/overview/testing/fake-connection';
import { projectOf } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import { FolderChips } from '../FolderChips';

// The button of a folder that opens the page of its repository, on the phone and on a computer.

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
jest.mock('expo-router/react-navigation', () => ({ useNavigationState: () => 1 }));

const PAGES: Record<string, string | null> = { '/w/web': 'https://github.com/acme/web', '/w/notes': null, '/w/odd': 'file:///etc' };
const chips = [
  { path: '/w/web', name: 'web', branch: 'main', kind: 'folder' as const },
  { path: '/w/notes', name: 'notes', kind: 'folder' as const },
  { path: '/w/odd', name: 'odd', kind: 'worktree' as const },
];
const BUTTON = 'Open the page of web in the browser';
const views = [
  ['the folders of the phone', () => <FolderChips chips={chips} onAttach={() => {}} />],
  ['the header of a computer', () => <ProjectHeader project={projectOf()} now={0} chips={chips} onAttach={() => {}} onActions={() => {}} />],
] as const;

let screen: ReturnType<typeof newScreen>;
const draw = async (view: () => React.ReactElement) => {
  await screen.draw(<QueryClientProvider client={queryClient}>{view()}</QueryClientProvider>);
  await screen.pass(0);
};
const buttons = () => screen.labels().filter((label) => label.startsWith('Open the page of'));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  computer.reset();
  computer.answers({ 'get-folder-repo-url': (path: string) => ({ ok: true, url: PAGES[path] }) });
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  await act(async () => {
    queryClient.clear();
  });
  jest.useRealTimers();
});

it.each(views)('%s: opens the page, and has no button for a folder with none', async (_name, view) => {
  computer.offers('get-folder-repo-url');
  await draw(view);
  expect(buttons()).toEqual([BUTTON]);
  await screen.tap(BUTTON);
  expect(openBrowserAsync).toHaveBeenCalledWith('https://github.com/acme/web', expect.anything());
});

it.each(views)('%s: asks an older computer for none', async (_name, view) => {
  await draw(view);
  expect(buttons()).toEqual([]);
  expect(computer.asked).toEqual([]);
});
