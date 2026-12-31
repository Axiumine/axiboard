// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the first project: a name, the folders, how to work in a repository, and Create.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CreateProjectAnswer } from '../../../common/ipc/types';
import { instance } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { alerts, makeComputer, openSteps, press, settle, step } from './onboarding.scenarios';

const shell = vi.hoisted(() => ({ loadProjects: vi.fn(() => Promise.resolve()), showProjectOverview: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: shell.loadProjects }));
vi.mock('../project-page/routing', () => ({ showProjectOverview: shell.showProjectOverview }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ setProjectTab: vi.fn(), saveProjectsUi: vi.fn() }), projectsUi: () => ({}) }));

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
  shell.showProjectOverview.mockClear();
});
afterEach(cleanup);

async function openProject() {
  const view = await openSteps();
  await step('project').open();
  return view;
}
const name = () => screen.getByRole('textbox', { name: 'Name' });
const write = (value: string) => {
  fireEvent.change(name(), { target: { value } });
};
const canCreate = () => !instance(screen.getByRole('button', { name: 'Create project' }), HTMLButtonElement).disabled;

test('a name is enough', async () => {
  await openProject();
  expect(document.activeElement).toBe(name());
  expect(canCreate()).toBe(false);
  write('  ');
  expect(canCreate()).toBe(false);
  write('Demo shop');
  expect(canCreate()).toBe(true);
  expect(step('project').says).toBe('First project: Demo shop');
});

test('a repository asks how to work in it before the project is made, and nothing else is looked for in it', async () => {
  await openProject();
  write('Demo shop');
  await press('Add folder');
  expect(canCreate()).toBe(false);
  await press('New worktree');
  expect(canCreate()).toBe(true);
  expect(computer.api.findFolderRepositories).not.toHaveBeenCalled();
  expect(computer.api.listEnvFiles).not.toHaveBeenCalled();
  await press('Create project');
  expect(computer.api.createProject).toHaveBeenCalledWith(expect.objectContaining({ name: 'Demo shop', folders: [{ path: '/code/demo-shop', mode: 'worktree', branch: '', copyEnv: [] }] }));
});

test('what is written stays when another step is opened', async () => {
  await openProject();
  write('Demo shop');
  await press('Back');
  await step('project').open();
  expect(instance(name(), HTMLInputElement).value).toBe('Demo shop');
});

test('a project that is not made says why, and the steps stay open', async () => {
  const { close } = await openProject();
  write('Demo shop');
  await press('Create project');
  expect(alerts()).toEqual(['The folder is not there.']);
  expect(close).not.toHaveBeenCalled();
});

test('Enter makes it when it can be made, then the steps close and the project opens', async () => {
  computer.api.createProject.mockResolvedValue(partly<CreateProjectAnswer>({ project: { id: 'p1' } }));
  const { close } = await openProject();
  fireEvent.keyDown(name(), { key: 'Enter' });
  write('Demo shop');
  fireEvent.keyDown(name(), { key: 'a' });
  await settle();
  expect(computer.api.createProject).not.toHaveBeenCalled();
  fireEvent.keyDown(name(), { key: 'Enter' });
  await settle();
  expect(computer.api.createProject).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(shell.showProjectOverview).toHaveBeenCalledTimes(1);
});
