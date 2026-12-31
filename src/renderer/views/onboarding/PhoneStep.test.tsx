// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the phone: the access turned on, the code, its link, and a phone that uses it.
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { code, foot, makeComputer, openSteps, phone, press, row, settle, step, turn } from './onboarding.scenarios';

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ACCESS = 'Mobile app access';
async function openPhone() {
  const view = await openSteps();
  await step('phone').open();
  return view;
}
const hasCode = () => document.querySelector('.remote-qr') !== null;
const told = () => document.querySelector('.remote-message')?.textContent;

test('turned on, it shows a code at once, and says so when a phone has used it', async () => {
  await openPhone();
  expect(hasCode()).toBe(false);
  await turn(ACCESS);
  expect(computer.api.setRemoteAccessEnabled).toHaveBeenCalledWith(true);
  expect(screen.getByText('On, port 47210')).toBeTruthy();
  expect(hasCode()).toBe(true);
  expect(step('phone').says).toBe('Phone: Waiting for a phone');
  computer.devices.push(phone('p1', 'My phone'));
  await computer.tellAccess({ clients: [{ id: 'p1' }] });
  expect(hasCode()).toBe(false);
  expect(told()).toBe('Paired with My phone.');
  expect(row('My phone').getByText('connected')).toBeTruthy();
  expect(step('phone')).toMatchObject({ says: 'Phone: My phone', mark: 'done' });
  expect(foot()).toEqual(['Close setup', 'Back', 'Continue']);
});

test('with a phone already paired no code comes by itself, and one can be asked for', async () => {
  computer.devices.push(phone('p1', 'My phone'));
  await openPhone();
  await turn(ACCESS);
  expect(hasCode()).toBe(false);
  expect(row('My phone').queryByText('connected')).toBeNull();
  await press('Add a device');
  expect(hasCode()).toBe(true);
});

test('until the access is known it offers nothing', async () => {
  computer.api.remoteAccessStatus.mockReturnValue(new Promise(() => {}));
  await openPhone();
  expect(screen.getByRole('heading', { name: 'Axiboard on your phone' })).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('turned off, the code goes', async () => {
  await openPhone();
  await turn(ACCESS);
  await turn(ACCESS);
  expect(hasCode()).toBe(false);
  expect(step('phone').says).toBe('Phone: Off');
});

test('an access that does not start says why, and asks for no code', async () => {
  computer.status.error = 'port 47210 is already in use';
  await openPhone();
  await turn(ACCESS);
  expect(computer.api.startRemotePairing).not.toHaveBeenCalled();
  expect(screen.getByText(/already in use/)).toBeTruthy();
  expect(step('phone').says).toBe('Phone: Not started');
  await computer.tellAccess({ running: true, error: null });
  expect(step('phone').says).toBe('Phone: On, with no phone');
  await press('Show a code');
  expect(hasCode()).toBe(true);
});

test('a switch pressed twice in a row turns once', async () => {
  let answer = (): void => {};
  computer.api.setRemoteAccessEnabled.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          resolve({ ...computer.status, enabled: true, running: true });
        };
      }),
  );
  await openPhone();
  await turn(ACCESS);
  await turn(ACCESS);
  expect(computer.api.setRemoteAccessEnabled).toHaveBeenCalledTimes(1);
  answer();
  await settle();
  expect(hasCode()).toBe(true);
});

test('the time that is left goes down, and an expired code goes', async () => {
  await openPhone();
  vi.useFakeTimers();
  cleanup();
  await openPhone();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  await turn(ACCESS);
  const left = () => document.querySelector('.remote-pair-expiry')?.textContent;
  expect(left()).toBe('2:00');
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(left()).toBe('1:58');
  await act(() => vi.advanceTimersByTimeAsync(118_000));
  expect(hasCode()).toBe(false);
  expect(told()).toBe('The pairing code expired.');
});

test('a code that is refused says why', async () => {
  computer.api.startRemotePairing.mockResolvedValue(code({ error: 'Not now.' }));
  await openPhone();
  await turn(ACCESS);
  expect(hasCode()).toBe(false);
  expect(told()).toBe('Not now.');
});

test('the first copy of the link is of a code that lasts longer, and the next ones are of the same', async () => {
  await openPhone();
  await turn(ACCESS);
  computer.api.startRemotePairing.mockResolvedValue(code({ link: 'axiboard://longer' }));
  await press('Copy link');
  expect(computer.api.startRemotePairing).toHaveBeenLastCalledWith(true);
  expect(computer.api.writeClipboard).toHaveBeenLastCalledWith('axiboard://longer');
  const asked = computer.api.startRemotePairing.mock.calls.length;
  await press('Copy again');
  expect(computer.api.startRemotePairing).toHaveBeenCalledTimes(asked);
  expect(computer.api.writeClipboard).toHaveBeenCalledTimes(2);
});

test('a link that cannot be made copies nothing', async () => {
  await openPhone();
  await turn(ACCESS);
  computer.api.startRemotePairing.mockResolvedValue(code({ error: 'Not now.' }));
  await press('Copy link');
  expect(computer.api.writeClipboard).not.toHaveBeenCalled();
  expect(told()).toBe('Not now.');
});

test('closed with a code in sight, the code pairs nobody any more', async () => {
  const { unmount } = await openPhone();
  await turn(ACCESS);
  unmount();
  expect(computer.api.cancelRemotePairing).toHaveBeenCalledTimes(1);
  expect(computer.listenersOfAccess()).toBe(0);
});

test('closed with no code, it takes back none: the one of the dialog of the phone stays', async () => {
  const { unmount } = await openPhone();
  unmount();
  expect(computer.api.cancelRemotePairing).not.toHaveBeenCalled();
});

test('a code that comes once the steps are closed is taken back', async () => {
  let answer = (): void => {};
  computer.api.startRemotePairing.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          resolve(code());
        };
      }),
  );
  const { unmount } = await openPhone();
  await turn(ACCESS);
  unmount();
  answer();
  await settle();
  expect(computer.api.cancelRemotePairing).toHaveBeenCalledTimes(1);
});

test('devices that are told once the steps are closed change nothing', async () => {
  let answer = (): void => {};
  computer.api.listRemoteDevices.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          resolve([phone('p1', 'My phone')]);
        };
      }),
  );
  const { unmount } = await openPhone();
  unmount();
  answer();
  await settle();
  expect(screen.queryByText('My phone')).toBeNull();
});
