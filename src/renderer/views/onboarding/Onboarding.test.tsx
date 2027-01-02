// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window of the first steps: moving among them, what the list on the left says of each, and how it closes.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { foot, makeComputer, openSteps, press, step } from './onboarding.scenarios';

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
afterEach(cleanup);

test('a new install starts from the agents, and the list says how each step is without opening it', async () => {
  await openSteps();
  expect(screen.getByRole('dialog', { name: 'Set up Axiboard' })).toBeTruthy();
  expect(['agents', 'permissions', 'voice', 'notifications', 'phone', 'project'].map((id) => step(id).says)).toEqual(['Agents: Claude Code', "Permissions: Claude Code's own setting", 'Voice: 39 MB to download', 'Notifications: 3 of 3 on', 'Phone: Off', 'First project: Optional']);
  expect(step('agents').isOpen).toBe(true);
  expect(document.activeElement?.textContent).toBe('Agents on this computer');
  expect(computer.api.getSpeech).not.toHaveBeenCalled();
});

test('a step that is set is done, one that was left out has a dash, and the others are to come', async () => {
  await openSteps();
  expect(step('agents').mark).toBe('done');
  await press('Continue');
  await press('Continue');
  expect(step('permissions').mark).toBe('done');
  expect(step('voice')).toMatchObject({ isOpen: true, mark: 'open' });
  await press('Skip');
  expect(step('voice')).toMatchObject({ isOpen: false, mark: 'left' });
  expect(step('notifications').mark).toBe('done');
  expect(step('phone').mark).toBe('open');
});

test('Back goes to the step before, and any step opens from the list', async () => {
  await openSteps();
  expect(foot()).toEqual(['Close setup', 'Continue']);
  await press('Continue');
  expect(foot()).toEqual(['Close setup', 'Back', 'Continue']);
  await press('Continue');
  expect(foot()).toEqual(['Close setup', 'Back', 'Skip']);
  await press('Back');
  expect(step('permissions').isOpen).toBe(true);
  await press('Back');
  expect(step('agents').isOpen).toBe(true);
  await step('phone').open();
  expect(screen.getByRole('heading', { name: 'Axiboard on your phone' })).toBe(document.activeElement);
});

test('it closes with its button and with Escape, and with no other key', async () => {
  const { close } = await openSteps();
  fireEvent.keyDown(document, { key: 'a' });
  expect(close).not.toHaveBeenCalled();
  await press('Close setup');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(2);
});

test('the last step ends without a project too', async () => {
  const { close } = await openSteps();
  await step('project').open();
  expect(foot()).toEqual(['Back', 'Finish without a project', 'Create project']);
  await press('Finish without a project');
  expect(close).toHaveBeenCalledTimes(1);
  expect(computer.api.createProject).not.toHaveBeenCalled();
});

test('an install from before sees the voice alone', async () => {
  const { close } = await openSteps('voice');
  expect(document.querySelector('.first-rail')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Dictate in any text field' })).toBeTruthy();
  expect(computer.api.checkInstallationPart).not.toHaveBeenCalled();
  expect(foot()).toEqual(['Not now']);
  await computer.engineIs({ state: 'downloading', bytes: 1 });
  expect(foot()).toEqual(['Done']);
  await computer.engineIs({ state: 'ready' });
  await press('Done');
  expect(close).toHaveBeenCalledTimes(1);
});
