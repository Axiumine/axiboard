// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactoryState } from '../../../common/factory/types';
import { installApi, restoreApi, stateOf } from './panels.scenarios';
import { RunBar } from './RunBar';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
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
  render(<RunBar projectId="p1" projectName="Demo" state={state} onPick={onPick} />);
  return { api, onPick };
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
      return render(<RunBar projectId="p1" projectName="Demo" state={state} onPick={vi.fn()} />).container.querySelector('.fx-quota')?.textContent ?? '';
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
      return [...render(<RunBar projectId="p1" projectName="Demo" state={state} onPick={vi.fn()} />).container.querySelectorAll('.fx-paused-chip')].map(chip => chip.textContent);
    };
    installApi({});
    expect(chips(stateOf())).toEqual([]);
    expect(chips(stateOf({ paused: true }))).toEqual(['Paused']);
    expect(chips(stateOf({ quota: quota('quota') }))).toEqual(['Paused: quota']);
    expect(chips(stateOf({ quota: quota('unreadable') }))).toEqual(['Paused: quota unreadable']);
    expect(chips(stateOf({ paused: true, quota: quota('quota') }))).toEqual(['Paused', 'Paused: quota']);
    expect(chips(stateOf({ paused: true, quota: quota(null) }))).toEqual(['Paused']);
  });

  test('a pause the engine made says why, beside the chip; one the user made says nothing more', () => {
    installApi({});
    const why = (state: FactoryState): string | undefined => render(<RunBar projectId="p1" projectName="Demo" state={state} onPick={vi.fn()} />).container.querySelector('.fx-paused-why')?.textContent ?? undefined;
    const engine = stateOf({ paused: true });
    expect(why({ ...engine, settings: { ...engine.settings, paused: true, pausedWhy: 'Paused after 3 failed jobs in a row.' } })).toBe('Paused after 3 failed jobs in a row.');
    document.body.innerHTML = '';
    expect(why(stateOf({ paused: true }))).toBeUndefined();
  });
});

describe('the machine', () => {
  const chip = (state: FactoryState): HTMLElement | null => {
    document.body.innerHTML = '';
    render(<RunBar projectId="p1" projectName="Demo" state={state} onPick={vi.fn()} />);
    return screen.queryByText('Waiting for CPU or memory');
  };

  test('a factory that waits for the machine says so, with the load and the free memory in the title', () => {
    installApi({});
    expect(chip(stateOf())).toBeNull();
    expect(chip(stateOf({ waitingFor: 'resources' }))?.title).toBe('The machine is busy: a new stage starts when it has room.');
    expect(chip(stateOf({ waitingFor: 'resources', resources: { load: 7.46, cpus: 8, freeMb: 812 } }))?.title)
      .toBe('Load 7.5 on 8 CPUs, 812 MB of memory free. A new stage starts when the machine has room.');
  });
});

describe('the autonomy', () => {
  const combo = (): HTMLElement => screen.getByRole('combobox', { name: 'Autonomy' });

  test('says the level of the settings, and what it does', () => {
    setup(stateOf({}, { level: 'pr', autopilot: false }));
    expect(combo().textContent).toBe('L1 Assisted');
    expect(screen.getByText(/You start every job. It goes on by itself to the pull request/)).toBeInTheDocument();
    expect(screen.queryByText('Works only while Axiboard is open.')).toBeNull();
  });

  test('is the stored autonomy when the settings hold one', () => {
    setup(stateOf({}, { autonomy: 'merge', level: 'pr', autopilot: false, mergeConsentAt: '2026-12-18T08:00:00.000Z' }));
    expect(combo().textContent).toBe('L3 With merge');
  });

  test('choosing another level opens its dialog and saves nothing', () => {
    const { api } = setup(stateOf({}, { level: 'pr', autopilot: false }));
    fireEvent.click(combo());
    fireEvent.click(screen.getByRole('option', { name: /L2 To the pull request/ }));
    expect(screen.getByRole('dialog', { name: 'L2 To the pull request — Demo' })).toBeInTheDocument();
    expect(screen.getByText(/From L1 Assisted\./)).toBeInTheDocument();
    expect(api.saveFactorySettings).not.toHaveBeenCalled();
    expect(api.factoryAction).not.toHaveBeenCalled();
  });

  test('choosing the level it is at does nothing', () => {
    setup(stateOf({}, { level: 'pr', autopilot: false }));
    fireEvent.click(combo());
    fireEvent.click(screen.getByRole('option', { name: /L1 Assisted/ }));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test('L3 waits for 10 merged jobs, with the hint', () => {
    setup(stateOf({ mergedCount: 4 }));
    fireEvent.click(combo());
    expect(screen.getByRole('option', { name: /L3 With merge/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByText('After 10 merged jobs (now 4).').length).toBeGreaterThan(1);
  });

  test('L3 is open from 10 merged jobs, with no hint', () => {
    setup(stateOf({ mergedCount: 10 }));
    fireEvent.click(combo());
    expect(screen.getByRole('option', { name: /L3 With merge/ }).getAttribute('aria-disabled')).toBe('false');
    expect(screen.queryByText(/After 10 merged jobs/)).toBeNull();
  });

  test('the hint is a note line under the run bar, not a part of the control', () => {
    const { container } = render(<RunBar projectId="p1" projectName="Demo" state={stateOf({ mergedCount: 4 })} onPick={vi.fn()} />);
    const note = screen.getByText('After 10 merged jobs (now 4).');
    expect(note.classList.contains('fx-runbar-note')).toBe(true);
    expect(note.parentElement).toBe(container);
    expect(container.querySelector('.fx-runbar')?.contains(note)).toBe(false);
  });

  test('counts none when the state has no count', () => {
    setup(stateOf());
    expect(screen.getByText('After 10 merged jobs (now 0).')).toBeInTheDocument();
  });

  test('on Windows and Linux a level that starts work by itself says it works only while Axiboard is open', () => {
    const api = setup(stateOf({}, { level: 'pr', autopilot: true, autopilotConsentAt: '2026-12-18T08:00:00.000Z' })).api as unknown as { platform?: string };
    for (const platform of ['win32', 'linux']) {
      api.platform = platform;
      cleanup();
      render(<RunBar projectId="p1" projectName="Demo" state={stateOf({}, { level: 'pr', autopilot: true })} onPick={vi.fn()} />);
      expect(screen.getByText('Works only while Axiboard is open.')).toBeInTheDocument();
    }
    api.platform = 'darwin';
    cleanup();
    render(<RunBar projectId="p1" projectName="Demo" state={stateOf({}, { level: 'pr', autopilot: true })} onPick={vi.fn()} />);
    expect(screen.queryByText('Works only while Axiboard is open.')).toBeNull();
    api.platform = 'linux';
    cleanup();
    render(<RunBar projectId="p1" projectName="Demo" state={stateOf({}, { level: 'pr', autopilot: false })} onPick={vi.fn()} />);
    expect(screen.queryByText('Works only while Axiboard is open.')).toBeNull();
  });

  test('on Windows a level that merges says it too', () => {
    const api = setup(stateOf({ mergedCount: 10 }, { level: 'merge', autopilot: true })).api as unknown as { platform?: string };
    api.platform = 'win32';
    cleanup();
    render(<RunBar projectId="p1" projectName="Demo" state={stateOf({ mergedCount: 10 }, { level: 'merge', autopilot: true })} onPick={vi.fn()} />);
    expect(screen.getByText('Works only while Axiboard is open.')).toBeInTheDocument();
  });
});

describe('a provider that is paused', () => {
  test('has its chip in the bar', () => {
    setup({ ...stateOf({ mergedCount: 10 }), providerPause: { codex: { reason: 'quota used up' } } });
    expect(screen.getByText('Codex paused: quota used up')).toBeInTheDocument();
  });
});
