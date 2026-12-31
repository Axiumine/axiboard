// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several folders picked at once: Attach folder asks one question for all the repositories among
// them, and the New project dialog adds each folder once.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act } from 'react';
import { NewProjectController } from '../new-project/new-project-controller';
import { setListEnv } from './list-env';
import type { ListEnv } from './list-env';
import { attachFolderAsk } from './menus-items';
import type { PProject } from './types';
import { partly } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

const PICKED = ['/code/web', '/code/docs', '/code/api'];
const REPOS = ['/code/web', '/code/api'];
const project = partly<PProject>({ id: 'p1', name: 'Shop', folders: [] });
let attached: Array<[string, string]> = [];
let before: ListEnv;

beforeEach(() => {
  attached = [];
  before = setListEnv(
    partly<ListEnv>({
      pathBasename: (path: string) => String(path.split('/').at(-1)),
      attachFolderFlow: (_project: PProject, mode: string, folder: string) => {
        attached.push([folder, mode]);
        return Promise.resolve();
      },
    }),
  );
  vi.stubGlobal('api', {
    browseFolders: () => Promise.resolve(PICKED),
    getFolderGitStatus: (folder: string) => Promise.resolve({ git: REPOS.includes(folder), branch: 'main' }),
    listEnvFiles: () => Promise.resolve({ files: [], defaults: [] }),
    findFolderRepositories: () => Promise.resolve({ repos: [] }),
  });
});
afterEach(() => {
  setListEnv(before);
  vi.unstubAllGlobals();
});

async function answerWith(button: string): Promise<void> {
  let run: Promise<void> | undefined;
  await act(async () => {
    run = attachFolderAsk(project);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(document.querySelectorAll('.np-ask-dialog')).toHaveLength(1);
  expect(document.querySelector('.np-ask-dialog h3')?.textContent).toBe('web, api');
  expect(document.querySelector('.np-ask-dialog .add-project-hint')?.textContent).toBe('These are 2 git repositories. How should the project work in them?');
  await act(async () => {
    document.querySelector<HTMLButtonElement>(button)?.click();
    await run;
  });
  expect(document.querySelector('.np-ask-dialog')).toBeNull();
}

test('one answer holds for every repository, and a plain folder attaches as it is', async () => {
  await answerWith('.np-ask-btn[data-mode="worktree"]');
  expect(attached).toEqual([
    ['/code/web', 'worktree'],
    ['/code/docs', 'in-place'],
    ['/code/api', 'worktree'],
  ]);
});

test('Cancel attaches none of them', async () => {
  await answerWith('.add-project-cancel-btn');
  expect(attached).toEqual([]);
});

test('New project adds every folder picked, in order, and none twice', async () => {
  const controller = new NewProjectController();
  await controller.browse();
  await controller.browse();
  expect(controller.folders.map((folder) => folder.path)).toEqual(PICKED);
});
