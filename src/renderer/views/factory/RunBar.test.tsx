// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactoryState } from '../../../common/factory/types';
import { installApi, restoreApi, stateOf } from './panels.scenarios';
import { RunBar } from './RunBar';

afterEach(() => {
  restoreApi();
  vi.restoreAllMocks();
});

function setup(state: FactoryState = stateOf({ mergedCount: 10 }), calls: Parameters<typeof installApi>[0] = {}) {
  const api = installApi({
    factoryAction: vi.fn().mockResolvedValue({ ok: true }),
    saveFactorySettings: vi.fn().mockResolvedValue({ ok: true }),
    ...calls,
  });
  const onPick = vi.fn();
  const onConsent = vi.fn();
  render(<RunBar projectId="p1" state={state} onPick={onPick} onConsent={onConsent} />);
  return { api, onPick, onConsent };
}

describe('the buttons', () => {
  test('Run the queue and Run one item pick a mode', () => {
    const { onPick } = setup();
    fireEvent.click(screen.getByText('Run the queue'));
    fireEvent.click(screen.getByText('Run one item...'));
    expect(onPick.mock.calls).toEqual([['queue'], ['one']]);
  });

  test('Pause pauses, and a paused factory says Resume', async () => {
    const { api } = setup();
    fireEvent.click(screen.getByText('Pause'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'pause', on: true }));
  });

  test('Resume resumes', async () => {
    const { api } = setup(stateOf({ paused: true }));
    fireEvent.click(screen.getByText('Resume'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'pause', on: false }));
  });

  test('Stop all shows only while something runs', () => {
    setup();
    expect(screen.queryByText('Stop all')).toBeNull();
  });

  test('Stop all asks first, and stops only on a yes', async () => {
    const { api } = setup(stateOf({ running: 1 }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByText('Stop all'));
    expect(confirm).toHaveBeenCalledWith('Stop every running job?');
    expect(api.factoryAction).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText('Stop all'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'stop-all' }));
  });

  test('a refused action shows its error, a thrown one its message, and the next success clears it', async () => {
    const factoryAction = vi.fn()
      .mockResolvedValueOnce({ error: 'Not now.' })
      .mockRejectedValueOnce(new Error('IPC gone'))
      .mockRejectedValueOnce('plain text')
      .mockResolvedValue({ ok: true });
    setup(stateOf(), { factoryAction });
    fireEvent.click(screen.getByText('Pause'));
    expect(await screen.findByText('Not now.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Pause'));
    expect(await screen.findByText('IPC gone')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Pause'));
    expect(await screen.findByText('plain text')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Pause'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('the figures', () => {
  test('slots and the day\'s jobs', () => {
    setup(stateOf({ running: 1, startedToday: 2 }, { concurrency: 2, dailyJobs: 5 }));
    expect(screen.getByText('Slots 1/2')).toBeInTheDocument();
    expect(screen.getByText('Today 2/5 jobs')).toBeInTheDocument();
  });

  test('the quota: unknown, read, half read, and why it pauses', () => {
    const quota = (sessionPercent: number | null, weekPercent: number | null, pausedBy: 'quota' | 'unreadable' | null) => (
      { sessionPercent, weekPercent, resetsAt: null, pausedBy }
    );
    const shows = (state: FactoryState): string => {
      document.body.innerHTML = '';
      return render(<RunBar projectId="p1" state={state} onPick={vi.fn()} onConsent={vi.fn()} />).container.querySelector('.fx-quota')?.textContent ?? '';
    };
    installApi({});
    expect(shows(stateOf())).toBe('Quota unknown');
    expect(shows(stateOf({ quota: quota(null, null, 'unreadable') }))).toBe('Quota unknown');
    expect(shows(stateOf({ quota: quota(37.6, 12, null) }))).toBe('Quota 5h 38% · week 12%');
    expect(shows(stateOf({ quota: quota(80, null, 'quota') }))).toBe('Quota 5h 80% · week ?');
  });

  test('a paused factory shows a Paused chip, and the quota says why in its own chip', () => {
    const quota = (pausedBy: 'quota' | 'unreadable' | null) => ({ sessionPercent: 80, weekPercent: null, resetsAt: null, pausedBy });
    const chips = (state: FactoryState): string[] => {
      document.body.innerHTML = '';
      return [...render(<RunBar projectId="p1" state={state} onPick={vi.fn()} onConsent={vi.fn()} />).container.querySelectorAll('.fx-paused-chip')].map(chip => chip.textContent);
    };
    installApi({});
    expect(chips(stateOf())).toEqual([]);
    expect(chips(stateOf({ paused: true }))).toEqual(['Paused']);
    expect(chips(stateOf({ quota: quota('quota') }))).toEqual(['Paused: quota']);
    expect(chips(stateOf({ quota: quota('unreadable') }))).toEqual(['Paused: quota unreadable']);
    expect(chips(stateOf({ paused: true, quota: quota('quota') }))).toEqual(['Paused', 'Paused: quota']);
    expect(chips(stateOf({ paused: true, quota: quota(null) }))).toEqual(['Paused']);
  });
});

describe('the level', () => {
  test('a level is saved', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'spec' } });
    await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { level: 'spec' }));
  });

  test('merge without the typed consent asks for it and saves nothing', () => {
    const { api, onConsent } = setup();
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'merge' } });
    expect(onConsent).toHaveBeenCalledWith('merge');
    expect(api.saveFactorySettings).not.toHaveBeenCalled();
  });

  test('merge with the consent is saved', async () => {
    const { api, onConsent } = setup(stateOf({ mergedCount: 10 }, { mergeConsentAt: '2026-12-18T08:00:00.000Z' }));
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'merge' } });
    await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { level: 'merge' }));
    expect(onConsent).not.toHaveBeenCalled();
  });
});

describe('merging alone', () => {
  const mergeOption = (): HTMLOptionElement => screen.getByRole<HTMLOptionElement>('option', { name: 'Merge when approved' });

  test('is shut before 10 merged jobs, with the hint', () => {
    setup(stateOf({ mergedCount: 4 }));
    expect(mergeOption().disabled).toBe(true);
    expect(screen.getByText('After 10 merged jobs (now 4).')).toBeInTheDocument();
  });

  test('the hint is a note line under the run bar, not a part of the level control', () => {
    const { container } = render(<RunBar projectId="p1" state={stateOf({ mergedCount: 4 })} onPick={vi.fn()} onConsent={vi.fn()} />);
    const note = screen.getByText('After 10 merged jobs (now 4).');
    expect(note.classList.contains('fx-runbar-note')).toBe(true);
    expect(note.parentElement).toBe(container);
    expect(note.previousElementSibling).toBe(container.querySelector('.fx-runbar'));
    expect(container.querySelector('.fx-level-field')?.contains(note)).toBe(false);
    expect(container.querySelector('.fx-runbar')?.contains(note)).toBe(false);
  });

  test('counts none when the state has no count', () => {
    setup(stateOf());
    expect(mergeOption().disabled).toBe(true);
    expect(screen.getByText('After 10 merged jobs (now 0).')).toBeInTheDocument();
  });

  test('is open from 10 merged jobs, with no hint', () => {
    setup(stateOf({ mergedCount: 10 }));
    expect(mergeOption().disabled).toBe(false);
    expect(screen.queryByText(/After 10 merged jobs/)).toBeNull();
  });
});
