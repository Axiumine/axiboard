// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the agents: what each says, the command to copy, and the check once more.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { must } from '../../../../testing/must';
import { alerts, foot, found, makeComputer, missing, openSteps, press, row, settle, step } from './onboarding.scenarios';

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
afterEach(cleanup);

const stateOf = (name: string) => screen.getByRole('group', { name }).dataset.state;

test('with one agent that works, one that is missing is no problem, and has its command', async () => {
  await openSteps();
  expect(row('Claude Code').getByText('2.1.358')).toBeTruthy();
  expect(row('Claude Code').queryByText('Copy')).toBeNull();
  expect([stateOf('Claude Code'), stateOf('Codex')]).toEqual(['ok', 'optional']);
  expect(screen.queryByText('GitHub CLI (gh)')).toBeNull();
  await press('Copy the command for Codex');
  expect(computer.api.writeClipboard).toHaveBeenCalledWith('install codex');
});

test('with none, each needs attention and the step may be left out', async () => {
  computer.rows.set('claude', missing('claude'));
  await openSteps();
  expect(step('agents')).toMatchObject({ says: 'Agents: None found', mark: 'open' });
  expect(stateOf('Claude Code')).toBe('fix');
  expect(screen.getByText('Paste a command in a terminal, then check again.')).toBeTruthy();
  expect(foot()).toEqual(['Close setup', 'Skip']);
});

test('they are named in the order of the list, whichever answered first', async () => {
  let answer = (): void => {};
  computer.api.checkInstallationPart.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          resolve(found('claude'));
        };
      }),
  );
  computer.rows.set('codex', found('codex', '0.180.0'));
  computer.rows.set('opencode', { id: 'opencode', label: 'OpenCode', state: 'ok', text: 'Sessions can start with it.' });
  await openSteps();
  expect(step('agents').says).toBe('Agents: Checking…');
  expect(row('Claude Code').getByText('Checking…')).toBeTruthy();
  answer();
  await settle();
  expect(step('agents').says).toBe('Agents: Claude Code, Codex, OpenCode');
  expect(screen.getByText('Installed another one? Check again.')).toBeTruthy();
});

test('Check again asks once more, and not while it is asking', async () => {
  computer.rows.set('claude', missing('claude'));
  await openSteps();
  computer.rows.set('claude', found('claude'));
  let answer = (): void => {};
  computer.api.checkInstallationPart.mockImplementationOnce(
    (id) =>
      new Promise((resolve) => {
        answer = () => {
          resolve(must(computer.rows.get(id)));
        };
      }),
  );
  await press('Check again');
  const asked = computer.api.getInstallationParts.mock.calls.length;
  await press('Check again');
  expect(computer.api.getInstallationParts).toHaveBeenCalledTimes(asked);
  answer();
  await settle();
  expect(step('agents').says).toBe('Agents: Claude Code');
});

test('a check that cannot be made is said, and nothing is taken for missing', async () => {
  computer.api.getInstallationParts.mockResolvedValue({ error: 'Not now.' });
  await openSteps();
  expect(step('agents').says).toBe('Agents: Not checked');
  expect(alerts()).toEqual(['Not everything could be checked. Not now.']);
});
