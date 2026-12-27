// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Later" in a session's menu, and its dialog: the date, the reason, and the stop that is asked for.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const alertOnTarget = vi.hoisted(() => vi.fn());
vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget }));

import { sessionsLater } from '../../state/session-later';
import { laterMenuItems } from './later-menu';

const at = (day: number, hour: number) => new Date(2027, 0, day, hour).toISOString();
const setSessionLater = vi.fn<typeof window.api.setSessionLater>();
const stopSession = vi.fn<typeof window.api.stopSession>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 4, 12)); // a Monday
  setSessionLater.mockResolvedValue({ ok: true });
  stopSession.mockResolvedValue({ ok: true });
  window.api = partly<typeof window.api>({ setSessionLater, stopSession });
  sessionsLater.set({ isOn: true, bySession: {} });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  sessionsLater.set({ isOn: false, bySession: {} });
});

const dialog = () => document.querySelector<HTMLElement>('.later-dialog');
const inDialog = (selector: string) => must(must(dialog()).querySelector<HTMLInputElement>(selector));
const presets = () => [...must(dialog()).querySelectorAll('.later-preset')];
const preset = (name: string) => must(presets().find((button) => button.textContent === name));
const chosen = () =>
  presets()
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent);

function choose(session: { sessionId: string }, label: string, isRunning = false): void {
  act(() => {
    must(laterMenuItems(session, isRunning).find((item) => item.label === label)).onClick();
  });
}
async function confirm(): Promise<void> {
  fireEvent.click(inDialog('.gg-dialog-primary'));
  await act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve);
      }),
  );
}

test('a terminal and an archived session have no Later, nor has any with the switch in Features off', () => {
  expect(laterMenuItems({ sessionId: 'a', type: 'terminal' }, true)).toEqual([]);
  expect(laterMenuItems({ sessionId: 'a', archived: 1 }, false)).toEqual([]);
  expect(laterMenuItems({ sessionId: 'a' }, false).map((item) => item.label)).toEqual(['Later…']);
  sessionsLater.set({ isOn: false, bySession: {} });
  expect(laterMenuItems({ sessionId: 'a' }, false)).toEqual([]);
});

test('the dialog opens on tomorrow morning; the date and the reason are what the user gives, and nothing is stopped', async () => {
  choose({ sessionId: 'a' }, 'Later…', true);
  expect(presets().map((button) => button.textContent)).toEqual(['In 1 hour', 'In 3 hours', 'This evening', 'Tomorrow', 'Next week']);
  expect([inDialog('input[type="datetime-local"]').value, chosen()]).toEqual(['2027-01-05T09:00', ['Tomorrow']]);
  expect(document.activeElement).toBe(inDialog('.later-note'));
  fireEvent.click(preset('This evening'));
  expect([inDialog('input[type="datetime-local"]').value, chosen()]).toEqual(['2027-01-04T18:00', ['This evening']]);
  fireEvent.change(inDialog('input[type="datetime-local"]'), { target: { value: '2027-01-08T10:30' } });
  expect(chosen()).toEqual([]);
  fireEvent.change(inDialog('.later-note'), { target: { value: 'after the release' } });
  expect(inDialog('input[type="checkbox"]').checked).toBe(false);
  await confirm();
  expect(setSessionLater.mock.calls).toEqual([['a', { until: new Date(2027, 0, 8, 10, 30).toISOString(), note: 'after the release' }]]);
  expect(dialog()).toBeNull();
  expect(stopSession).not.toHaveBeenCalled();
});

test('the box stops the session too, once it is set aside; one that is not running has no box', async () => {
  choose({ sessionId: 'a' }, 'Later…');
  expect(must(dialog()).querySelector('input[type="checkbox"]')).toBeNull();
  fireEvent.click(inDialog('.gg-dialog-cancel'));
  expect(dialog()).toBeNull();
  choose({ sessionId: 'a' }, 'Later…', true);
  fireEvent.click(inDialog('input[type="checkbox"]'));
  await confirm();
  expect(stopSession).toHaveBeenCalledWith('a');
  expect(alertOnTarget).not.toHaveBeenCalled();
  stopSession.mockResolvedValueOnce({ unconfirmed: true, error: 'It may still run.' });
  choose({ sessionId: 'a' }, 'Later…', true);
  fireEvent.click(inDialog('input[type="checkbox"]'));
  await confirm();
  expect(alertOnTarget).toHaveBeenCalledWith('It may still run.');
});

test('a date that is past or missing, and a refusal, are said in the dialog, which stays', async () => {
  choose({ sessionId: 'a' }, 'Later…', true);
  fireEvent.click(inDialog('input[type="checkbox"]'));
  for (const value of ['2027-01-04T11:00', '']) {
    fireEvent.change(inDialog('input[type="datetime-local"]'), { target: { value } });
    await confirm();
    expect(inDialog('.gg-dialog-error').textContent).toBe('Pick a time in the future.');
  }
  expect(setSessionLater).not.toHaveBeenCalled();
  setSessionLater.mockResolvedValueOnce({ error: 'No session.' });
  fireEvent.click(preset('Tomorrow'));
  await confirm();
  expect(inDialog('.gg-dialog-error').textContent).toBe('No session.');
  expect(stopSession).not.toHaveBeenCalled();
});

test('one that is set aside comes back from its menu, or takes another date', async () => {
  sessionsLater.set({ isOn: true, bySession: { a: { until: at(6, 9), note: 'why' } } });
  const items = laterMenuItems({ sessionId: 'a' }, false);
  expect(items.map((item) => item.label)).toEqual(['Bring back now', 'Change when it comes back…']);
  expect(items.at(0)?.hint).toMatch(/^set aside until Wed 9:00\sAM$/);
  await items.at(0)?.onClick();
  expect(setSessionLater).toHaveBeenCalledWith('a', null);
  setSessionLater.mockResolvedValueOnce({ error: 'No session.' });
  await items.at(0)?.onClick();
  expect(alertOnTarget).toHaveBeenCalledExactlyOnceWith('No session.');
  choose({ sessionId: 'a' }, 'Change when it comes back…');
  expect([inDialog('input[type="datetime-local"]').value, inDialog('.later-note').value]).toEqual(['2027-01-06T09:00', 'why']);
});
