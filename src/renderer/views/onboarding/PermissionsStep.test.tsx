// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the permissions: which mode is selected, for whom, and that nothing but Continue saves one. An install that
// has a mode, or none, never finds another because the steps were opened again.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { alerts, foot, found, makeComputer, missing, openSteps, press, settle, step } from './onboarding.scenarios';

const OWN = "Claude Code's own setting";
const FOUR = ['Auto', 'Manual', 'Accept edits', 'Bypass'];

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
afterEach(cleanup);

async function openPermissions(saved: Record<string, unknown> = {}, isFirstTime = true): Promise<() => void> {
  const { close } = await openSteps('all', saved, isFirstTime);
  await step('permissions').open();
  return close;
}
const radios = (): HTMLElement[] => screen.getAllByRole('radio');
const offered = (): (string | null)[] => radios().map((one) => one.getAttribute('aria-label'));
const picked = (): (string | null)[] =>
  radios()
    .filter((one) => one.matches(':checked'))
    .map((one) => one.getAttribute('aria-label'));
function pick(name: string): void {
  fireEvent.click(screen.getByRole('radio', { name }));
}
const saves = () => computer.api.patchSetting.mock.calls;

test('at the first start Auto is selected, and Continue saves it, once', async () => {
  await openPermissions();
  expect(offered()).toEqual(FOUR);
  expect(picked()).toEqual(['Auto']);
  expect(screen.getByText(/It can be wrong, and it can push to your repository/)).toBeTruthy();
  expect(saves()).toEqual([]);
  await press('Continue');
  expect(saves()).toEqual([['global', { permissionMode: 'auto' }]]);
  expect(step('permissions')).toMatchObject({ says: 'Permissions: Auto', mark: 'done' });
  await press('Back');
  await press('Continue');
  expect(saves()).toHaveLength(1);
});

test('another mode is saved as it is picked, and Manual is the one Claude Code calls default', async () => {
  await openPermissions();
  pick('Manual');
  await press('Continue');
  expect(saves()).toEqual([['global', { permissionMode: 'default' }]]);
  expect(step('permissions').says).toBe('Permissions: Manual');
});

test.each([
  ['the button that closes', () => press('Close setup')],
  ['Escape', () => Promise.resolve(fireEvent.keyDown(document, { key: 'Escape' }))],
  ['another step of the list', () => step('phone').open()],
  ['Back', () => press('Back')],
])('left with %s, nothing is saved: Claude starts as it is set in Claude Code', async (_name, leave) => {
  await openPermissions();
  pick('Bypass');
  await leave();
  await settle();
  expect(saves()).toEqual([]);
  expect(step('permissions').says).toBe(`Permissions: ${OWN}`);
  expect(step('permissions').mark).not.toBe('done');
});

test.each([
  ['a new install of a version before, whose steps were never closed', true],
  ['one that opens the steps again', false],
])('a mode that is saved is the one selected, and Continue does not write it: %s', async (_name, isFirstTime) => {
  await openPermissions({ permissionMode: 'bypassPermissions' }, isFirstTime);
  expect(offered()).toEqual(FOUR);
  expect(picked()).toEqual(['Bypass']);
  await press('Continue');
  expect(saves()).toEqual([]);
  expect(step('permissions')).toMatchObject({ says: 'Permissions: Bypass', mark: 'done' });
});

test.each([
  ['none was ever saved', {}, false],
  ['none is what the user chose', { permissionMode: null }, false],
  ['none is what the user chose, and the steps were never closed', { permissionMode: null }, true],
])("with no mode Claude Code's own setting is selected, never Auto, and Continue writes nothing: %s", async (_name, saved, isFirstTime) => {
  await openPermissions(saved, isFirstTime);
  expect(offered()).toEqual([...FOUR, OWN]);
  expect(picked()).toEqual([OWN]);
  await press('Continue');
  expect(saves()).toEqual([]);
  expect(step('permissions')).toMatchObject({ says: `Permissions: ${OWN}`, mark: 'done' });
});

test('a mode of the settings that is not among the four is there too, and stays', async () => {
  await openPermissions({ permissionMode: 'plan' }, false);
  expect(offered()).toEqual([...FOUR, 'Plan Mode']);
  expect(picked()).toEqual(['Plan Mode']);
  await press('Continue');
  expect(saves()).toEqual([]);
});

test('a mode nobody knows is not replaced either', async () => {
  await openPermissions({ permissionMode: 'from-the-future' }, false);
  expect(offered()).toEqual(FOUR);
  expect(picked()).toEqual([]);
  expect(step('permissions').says).toBe('Permissions: from-the-future');
  await press('Continue');
  expect(saves()).toEqual([]);
});

test('Bypass says what it means as soon as it is selected, to a screen reader too', async () => {
  await openPermissions();
  expect(alerts()).toEqual([]);
  pick('Bypass');
  expect(alerts()).toEqual([expect.stringMatching(/^Nothing checks what Claude does\..*container or a virtual machine\.$/)]);
  pick('Auto');
  expect(alerts()).toEqual([]);
});

test('without Claude Code nothing is selected, and the step can be skipped or a mode chosen for when it is there', async () => {
  computer.rows.set('claude', missing('claude'));
  computer.rows.set('codex', found('codex'));
  await openPermissions();
  expect(screen.getByText(/Your choice will hold once it works/)).toBeTruthy();
  expect(picked()).toEqual([]);
  expect(foot()).toEqual(['Close setup', 'Back', 'Skip']);
  await press('Skip');
  expect(saves()).toEqual([]);
  await press('Back');
  pick('Accept edits');
  await press('Continue');
  expect(saves()).toEqual([['global', { permissionMode: 'acceptEdits' }]]);
});

test('with a Claude Code too old for Auto it is not selected, and the step says to update first', async () => {
  computer.rows.set('claude', found('claude', '2.1.344'));
  await openPermissions();
  expect(screen.getByText(/needs Claude Code 2\.1\.345 or newer, and this computer has 2\.1\.344/)).toBeTruthy();
  expect(picked()).toEqual([]);
  cleanup();
  computer.rows.set('claude', found('claude', '2.1.345'));
  await openPermissions();
  expect(picked()).toEqual(['Auto']);
});

test('a version that is not known stops nothing', async () => {
  computer.rows.set('claude', { id: 'claude', label: 'Claude Code', state: 'unknown', text: 'Sessions start inside WSL.' });
  await openPermissions();
  expect(picked()).toEqual(['Auto']);
});

test('a mode that could not be saved is told in the list, and is not taken for saved', async () => {
  computer.api.patchSetting.mockResolvedValueOnce({ ok: false, settings: {}, error: 'The disk is full' });
  await openPermissions();
  await press('Continue');
  expect(step('permissions')).toMatchObject({ says: 'Permissions: Not saved', mark: 'left' });
  await step('permissions').open();
  expect(screen.getByText('The disk is full')).toBeTruthy();
  await press('Continue');
  expect(saves()).toHaveLength(2);
  expect(step('permissions')).toMatchObject({ says: 'Permissions: Auto', mark: 'done' });
});
