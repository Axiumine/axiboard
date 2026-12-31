// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a need of a project's factory, queue, pull requests or setup opens: its project first.
import { beforeEach, expect, test, vi } from 'vitest';
import { partly, unchecked } from '../../../../testing/stand-in';
import { app } from '../../app/shell/state';
import { answerNeed } from './answer-need';

const doubles = vi.hoisted(() => ({ runAction: vi.fn(() => Promise.resolve(true)), selectProject: vi.fn(), alert: vi.fn(), reveal: vi.fn() }));
vi.mock('../overview/actions', () => ({ runAction: doubles.runAction }));
vi.mock('../project-page/shell-page', () => ({ call: { findTreeProject: (id: string) => (id === 'p1' ? { id } : null) } }));
vi.mock('../projects/drawers-render', () => ({ selectProject: doubles.selectProject }));
vi.mock('../sidebar/reveal', () => ({ revealFromSidebar: doubles.reveal }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), alertOnTarget: doubles.alert }));

const need = (projectId: string | null) => partly<Parameters<typeof answerNeed>[0]>({ projectId });
const [OPEN_TAB, RETRY] = [unchecked<Parameters<typeof answerNeed>[1]>({ op: 'open-tab', tab: 'git' }), unchecked<Parameters<typeof answerNeed>[1]>({ op: 'retry' })];
const anchor = document.createElement('button');
const pressed = vi.fn();

beforeEach(() => {
  document.body.innerHTML = '<button class="sidebar-tab" data-tab="projects"></button>';
  document.querySelector('button')?.addEventListener('click', pressed);
  vi.clearAllMocks();
});

test('what opens something goes to the Projects tab and the project first', async () => {
  app.activeTab = 'agents';
  await answerNeed(need('p1'), OPEN_TAB, { anchor });
  expect(pressed).toHaveBeenCalled();
  expect(doubles.selectProject).toHaveBeenCalledWith('p1');
  expect(doubles.runAction).toHaveBeenCalled();
});

test('what only does something stays where the user is, and a project that is gone does nothing', async () => {
  app.activeTab = 'projects';
  await answerNeed(need('p1'), RETRY, { anchor });
  expect(doubles.selectProject).not.toHaveBeenCalled();
  expect(doubles.runAction).toHaveBeenCalledTimes(1);
  await answerNeed(need('gone'), RETRY, { anchor });
  await answerNeed(need(null), RETRY, { anchor });
  expect(doubles.runAction).toHaveBeenCalledTimes(1);
});

test('on the Projects tab already, what opens something does not press the tab again', async () => {
  app.activeTab = 'projects';
  await answerNeed(need('p1'), OPEN_TAB, { anchor });
  expect(pressed).not.toHaveBeenCalled();
  expect(doubles.selectProject).toHaveBeenCalledWith('p1');
});

test('a failure is said', async () => {
  doubles.runAction.mockRejectedValueOnce(new Error('No'));
  await answerNeed(need('p1'), RETRY, { anchor });
  expect(doubles.alert).toHaveBeenCalledWith('No');
});
