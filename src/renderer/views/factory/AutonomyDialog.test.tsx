// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactoryAutonomy } from '../../../common/factory/types';
import { showAutonomyDialog } from './AutonomyDialog';
import { AUTOPILOT_POINTS, MERGE_POINTS, MERGE_RISKS } from '../../../../shared/src/factory-consent-text';
import { installApi, restoreApi } from './panels.scenarios';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
});

function open(from: FactoryAutonomy, to: FactoryAutonomy, factoryAction = vi.fn().mockResolvedValue({ ok: true }), counts: { marked?: number } = {}) {
  installApi({ factoryAction });
  showAutonomyDialog({ projectId: 'p1', projectName: 'Demo', from, to, marked: counts.marked ?? 2 });
  return factoryAction;
}

const apply = (): HTMLButtonElement => screen.getByText<HTMLButtonElement>('Apply');
const applyAndRun = (): HTMLButtonElement => screen.getByText<HTMLButtonElement>('Apply and run 2 marked items now');
const type = (text: string): void => {
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: text } });
};

describe('what changes', () => {
  test('going up to L2 says what will run without you, and its limits', () => {
    open('assisted', 'pr');
    expect(screen.getByRole('dialog', { name: 'L2 To the pull request — Demo' })).toBeInTheDocument();
    expect(screen.getByText('From L1 Assisted. Going up to L2 To the pull request changes what runs without you:')).toBeInTheDocument();
    expect(screen.getByText(/It will start work by itself/)).toBeInTheDocument();
    expect(screen.queryByText(/A job will go on to the pull request/)).toBeNull();
    expect(screen.getByText('While it runs by itself')).toBeInTheDocument();
    for (const point of AUTOPILOT_POINTS) expect(screen.getByText(point)).toBeInTheDocument();
    expect(screen.queryByLabelText('Project name')).toBeNull();
    expect(screen.queryByText('Merging alone')).toBeNull();
  });

  test('going up to L3 asks for the project name, lists the merge rules and explains the risks, whatever the jobs merged so far', () => {
    open('pr', 'merge');
    expect(screen.getByText(/It will merge the pull requests its approver lets through/)).toBeInTheDocument();
    expect(screen.queryByText(/It will start work by itself/)).toBeNull();
    expect(screen.queryByText('While it runs by itself')).toBeNull();
    expect(screen.getByText('Merging alone')).toBeInTheDocument();
    for (const point of MERGE_POINTS) expect(screen.getByText(point)).toBeInTheDocument();
    expect(screen.queryByText(/merged so far/)).toBeNull();
    expect(screen.queryByText(/10 jobs/)).toBeNull();
    expect(screen.getByText('The risks')).toBeInTheDocument();
    for (const point of MERGE_RISKS.points) expect(screen.getByText(point)).toBeInTheDocument();
    expect(screen.getByLabelText('Project name')).toBeInTheDocument();
  });

  test('going down says what stops', () => {
    open('merge', 'assisted');
    expect(screen.getByText('From L3 With merge. Going down to L1 Assisted changes what stops:')).toBeInTheDocument();
    expect(screen.getByText(/It will stop starting work by itself/)).toBeInTheDocument();
    expect(screen.getByText(/It will no longer merge/)).toBeInTheDocument();
    expect(screen.queryByText('While it runs by itself')).toBeNull();
    expect(screen.queryByLabelText('Project name')).toBeNull();
  });
});

describe('Apply', () => {
  test('sends the level and closes, and runs nothing by itself', async () => {
    const factoryAction = open('assisted', 'manual');
    expect(screen.getByText(/A job will stop after its spec/)).toBeInTheDocument();
    fireEvent.click(apply());
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'autonomy', to: 'manual' });
  });

  test('Apply and run the marked items says so to the engine, and names how many there are', async () => {
    const factoryAction = open('manual', 'assisted');
    fireEvent.click(applyAndRun());
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'autonomy', to: 'assisted', runNow: true }));
  });

  test('L3 waits for the name, then sends it', async () => {
    const factoryAction = open('pr', 'merge');
    expect(apply().disabled).toBe(true);
    expect(applyAndRun().disabled).toBe(true);
    type('Dem');
    expect(apply().disabled).toBe(true);
    fireEvent.click(apply());
    expect(factoryAction).not.toHaveBeenCalled();
    type('Demo');
    expect(apply().disabled).toBe(false);
    fireEvent.click(applyAndRun());
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'autonomy', to: 'merge', typed: 'Demo', runNow: true }));
  });

  test('the error the engine answers stays on screen, and nothing closes', async () => {
    const factoryAction = open('pr', 'merge', vi.fn().mockResolvedValue({ error: 'Type the name of the project to confirm.' }));
    type('Demo');
    fireEvent.click(apply());
    expect(await screen.findByText('Type the name of the project to confirm.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(factoryAction).toHaveBeenCalledTimes(1);
  });
});

describe('the marked items', () => {
  test('the button says how many items it will queue, one or more', () => {
    open('manual', 'assisted', undefined, { marked: 1 });
    expect(screen.getByText('Apply and run 1 marked item now')).not.toBeDisabled();
  });

  test('with nothing marked it queues nothing, and says so instead of closing in silence', () => {
    const factoryAction = open('manual', 'assisted', undefined, { marked: 0 });
    const button = screen.getByText<HTMLButtonElement>('Apply and run the marked items now');
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('Nothing is marked: mark items in the plan, the todos or the issues, or use Run the queue.');
    fireEvent.click(button);
    expect(factoryAction).not.toHaveBeenCalled();
    expect(apply().disabled).toBe(false);
  });

  test('when the level changed but the marked work could not be queued, the dialog says so and can only be closed: its "From" is old', async () => {
    const error = 'The level is now assisted, but the work was not queued: There is no work item todo:gone.';
    const factoryAction = open('manual', 'assisted', vi.fn().mockResolvedValue({ error }));
    fireEvent.click(applyAndRun());
    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(apply().disabled).toBe(true);
    expect(applyAndRun().disabled).toBe(true);
    expect(screen.queryByText('Cancel')).toBeNull();
    fireEvent.click(screen.getByText('Close'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(factoryAction).toHaveBeenCalledTimes(1);
  });
});

describe('the keys and Cancel', () => {
  test('Escape and Cancel close without saving', () => {
    const factoryAction = open('manual', 'pr');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    open('manual', 'pr', factoryAction);
    fireEvent.click(screen.getByText('Cancel'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(factoryAction).not.toHaveBeenCalled();
  });

  test('Cmd+Enter does nothing while the name of the project is still to type', async () => {
    const factoryAction = open('pr', 'merge');
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(factoryAction).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('Cmd+Enter applies, without running the queue', async () => {
    const factoryAction = open('manual', 'assisted');
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'autonomy', to: 'assisted' });
  });
});
