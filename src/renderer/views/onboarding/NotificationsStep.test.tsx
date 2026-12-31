// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the notifications: the settings of Settings › Notifications, saved as they change.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { makeComputer, openSteps, settle, step, turn } from './onboarding.scenarios';

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
afterEach(cleanup);

const minutes = () => screen.getByRole('spinbutton', { name: /Quiet For/ });
async function leave(value: string): Promise<void> {
  fireEvent.change(minutes(), { target: { value } });
  fireEvent.blur(minutes());
  await settle();
}

test('each kind is turned off by itself, and the list counts the ones that are on', async () => {
  await openSteps('all', { notifyAttention: false });
  await step('notifications').open();
  expect(step('notifications').says).toBe('Notifications: 2 of 3 on');
  await turn('When a Session Finishes');
  expect(computer.api.patchSetting).toHaveBeenCalledWith('global', { notifyFinished: false });
  expect(screen.getByText('Saved')).toBeTruthy();
});

test('with none on, it says so', async () => {
  await openSteps('all', { notifyAttention: false, notifyFinished: false, notifyAgents: false });
  expect(step('notifications').says).toBe('Notifications: Off');
});

test('the minutes are saved when the field is left, and only if they changed', async () => {
  await openSteps();
  await step('notifications').open();
  await leave('30');
  await leave('');
  expect(computer.api.patchSetting).not.toHaveBeenCalled();
  await leave('45');
  expect(computer.api.patchSetting).toHaveBeenCalledWith('global', { notifyQuietMinutes: 45 });
});
