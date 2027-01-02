// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the first steps open: by themselves at the start, for whom they are, and from the settings.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CreateProjectAnswer } from '../../../common/ipc/types';
import { partly } from '../../../../testing/stand-in';
import { makeComputer, press, settle, step } from './onboarding.scenarios';
import { openFirstSteps, showFirstSteps } from './open';

const shell = vi.hoisted(() => ({ showProjectOverview: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: () => Promise.resolve() }));
vi.mock('../project-page/routing', () => ({ showProjectOverview: shell.showProjectOverview }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ setProjectTab: vi.fn(), saveProjectsUi: vi.fn() }), projectsUi: () => ({}) }));

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
/** Escape closes what a test left open. */
afterEach(async () => {
  act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
  await settle();
  document.body.innerHTML = '';
});

const dialogs = () => screen.queryAllByRole('dialog', { name: 'Set up Axiboard' }).length;
async function start(): Promise<void> {
  await act(() => showFirstSteps());
  await settle();
}

test('a new install sees them at the start, with its settings, and closing them is enough', async () => {
  computer.api.getSetting.mockResolvedValue({ notifyFinished: false });
  await start();
  expect(dialogs()).toBe(1);
  expect(screen.getByText('2 of 3 on')).toBeTruthy();
  expect(computer.api.endFirstSteps).not.toHaveBeenCalled();
  await press('Close setup');
  expect(dialogs()).toBe(0);
  expect(computer.api.endFirstSteps).toHaveBeenCalledTimes(1);
});

test('who has seen them sees nothing, nor a page that cannot ask', async () => {
  computer.api.getFirstSteps.mockResolvedValue(null);
  await start();
  window.api = partly<typeof window.api>({});
  await start();
  expect(dialogs()).toBe(0);
});

test('an install from before sees the voice', async () => {
  computer.api.getFirstSteps.mockResolvedValue('voice');
  await start();
  expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
});

test('an install from before that has no dictation has nothing new to see, now or later', async () => {
  computer.api.getFirstSteps.mockResolvedValue('voice');
  computer.voice.engines.unavailable = 'There is no dictation engine for Windows on Arm.';
  await start();
  computer.api.getSpeech.mockResolvedValue(null);
  await start();
  expect(dialogs()).toBe(0);
  expect(computer.api.endFirstSteps).toHaveBeenCalledTimes(2);
});

test('they open once, however many times they are asked for, and again after they are closed', async () => {
  await act(async () => {
    await Promise.all([openFirstSteps('all'), openFirstSteps('all')]);
  });
  expect(dialogs()).toBe(1);
  await press('Close setup');
  await act(() => openFirstSteps('all'));
  expect(dialogs()).toBe(1);
});

test('only at the first start is a mode suggested: opened from the settings, an install with none keeps having none', async () => {
  const picked = () =>
    screen
      .getAllByRole('radio')
      .filter((one) => one.matches(':checked'))
      .map((one) => one.getAttribute('aria-label'));
  await start();
  await step('permissions').open();
  expect(picked()).toEqual(['Auto']);
  await press('Close setup');
  await act(() => openFirstSteps('all'));
  await settle();
  await step('permissions').open();
  expect(picked()).toEqual(["Claude Code's own setting"]);
  await press('Continue');
  expect(computer.api.patchSetting).not.toHaveBeenCalled();
});

test('closed while the first project is being made, they end once, and the project opens all the same', async () => {
  let answer = (): void => {};
  computer.api.createProject.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          resolve(partly<CreateProjectAnswer>({ project: { id: 'p1' } }));
        };
      }),
  );
  await act(() => openFirstSteps('all'));
  await settle();
  await step('project').open();
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Demo shop' } });
  await press('Create project');
  act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
  });
  answer();
  await settle();
  expect(dialogs()).toBe(0);
  expect(computer.api.endFirstSteps).toHaveBeenCalledTimes(1);
  expect(shell.showProjectOverview).toHaveBeenCalledTimes(1);
});
