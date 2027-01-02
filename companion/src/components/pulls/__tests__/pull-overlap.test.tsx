// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import type { Overlap } from '@axiboard/shared/remote/dto-pulls';
import { PullOverlap } from '../PullOverlap';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const METHOD = 'get-overlapping-pulls';
const item = (number: number, files: string[]): Overlap => ({ number, title: `Change ${number}`, url: '', files });
const onOpen = jest.fn<(item: Overlap) => void>();
const page = (forge: 'github' | 'gitlab', remote?: string) => show(<PullOverlap projectId="p" folder="/code/widgets" forge={forge} remote={remote} number={7} onOpen={onOpen} />);

beforeEach(() => {
  newDesktop();
  desktop.methods.add(METHOD);
  onOpen.mockClear();
});
afterEach(unmountAll);

it('says how many others change the same files, then which ones and which files', async () => {
  desktop.answers[METHOD] = () => ({ ok: true, items: [item(3, ['a.ts', 'b.ts']), item(4, ['a.ts'])], incomplete: true });
  const shown = await page('github', 'origin');
  expect(asked(METHOD)).toEqual([['p', '/code/widgets', { forge: 'github', remote: 'origin', number: 7 }]]);
  expect(textsOf(shown)).toEqual(['2 open pull requests change the same files']);
  await pressText(shown, '2 open pull requests change the same files');
  expect(textsOf(shown)).toEqual(['2 open pull requests change the same files', '#3 Change 3', '2 shared files', 'a.ts', 'b.ts', '#4 Change 4', '1 shared file', 'a.ts', 'Not every open pull request and file was compared.']);
  await pressText(shown, '#4 Change 4');
  expect(onOpen).toHaveBeenCalledWith(item(4, ['a.ts']));
});

it('speaks of merge requests on GitLab', async () => {
  desktop.answers[METHOD] = () => ({ ok: true, items: [item(3, ['a.ts'])], incomplete: false });
  const shown = await page('gitlab');
  expect(asked(METHOD)[0]?.[2]).toEqual({ forge: 'gitlab', remote: null, number: 7 });
  await pressText(shown, '1 open merge request changes the same files');
  expect(textsOf(shown)).toEqual(['1 open merge request changes the same files', '!3 Change 3', '1 shared file', 'a.ts']);
});

it('draws nothing when none shares a file, on a failure, or with an older computer', async () => {
  desktop.answers[METHOD] = () => ({ ok: true, items: [], incomplete: false });
  expect(textsOf(await page('github'))).toEqual([]);
  desktop.answers[METHOD] = () => ({ error: 'No such pull request' });
  expect(textsOf(await page('gitlab'))).toEqual([]);
  desktop.methods.delete(METHOD);
  const before = asked(METHOD).length;
  expect(textsOf(await page('github', 'upstream'))).toEqual([]);
  expect(asked(METHOD)).toHaveLength(before);
});
