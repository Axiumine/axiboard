// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FactoryReport } from '../../../common/factory/types';
import { installApi, restoreApi } from './panels.scenarios';
import { ReportCard } from './ReportCard';

const factoryAction = vi.fn();
const saveFactorySettings = vi.fn();
const onDone = vi.fn();

beforeEach(() => {
  factoryAction.mockReset().mockResolvedValue({ ok: true });
  saveFactorySettings.mockReset().mockResolvedValue({ ok: true });
  onDone.mockReset();
  installApi({ factoryAction, saveFactorySettings });
});
afterEach(restoreApi);

const empty: FactoryReport = { since: '2026-12-18T08:00:00.000Z', merged: [], prReady: [], needsYou: [], stopped: [], decided: [] };
const full: FactoryReport = {
  ...empty,
  merged: [{ jobId: 'a', title: 'Export CSV' }],
  prReady: [{ jobId: 'b', title: 'Dark theme' }],
  needsYou: [{ jobId: 'c', title: 'Shortcut for chat' }],
  stopped: [{ jobId: 'd', title: 'Crash on start', why: 'The checks still fail' }],
  decided: [{ jobId: 'e', title: 'Rename button', decision: 'Approved and merged' }],
};

describe('ReportCard', () => {
  test('says what happened in each group, with the reason of a stop and the decision taken alone', () => {
    const { container } = render(<ReportCard projectId="p1" report={full} level="pr" onDone={onDone} />);
    expect(screen.getByRole('region', { name: 'While you were away' })).toBeInTheDocument();
    expect([...container.querySelectorAll('.fx-report-head')].map(head => head.textContent)).toEqual(['Merged 1', 'Pull requests ready 1', 'Needs you 1', 'Stopped 1', 'Decided alone 1']);
    expect(screen.getByText('Export CSV')).toBeInTheDocument();
    expect(screen.getByText('The checks still fail')).toBeInTheDocument();
    expect(screen.getByText('Approved and merged')).toBeInTheDocument();
  });

  test('leaves out a group with nothing in it', () => {
    const { container } = render(<ReportCard projectId="p1" report={{ ...empty, merged: full.merged }} level="pr" onDone={onDone} />);
    expect([...container.querySelectorAll('.fx-report-head')]).toHaveLength(1);
  });

  test('Got it tells the engine the user looked', async () => {
    render(<ReportCard projectId="p1" report={full} level="pr" onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'seen' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  test('Switch to Supervised is only for a project that merges alone, and saves level pr', async () => {
    const { rerender } = render(<ReportCard projectId="p1" report={full} level="spec" onDone={onDone} />);
    expect(screen.queryByRole('button', { name: 'Switch to Supervised' })).toBeNull();
    rerender(<ReportCard projectId="p1" report={full} level="pr" onDone={onDone} />);
    expect(screen.queryByRole('button', { name: 'Switch to Supervised' })).toBeNull();
    rerender(<ReportCard projectId="p1" report={full} level="merge" onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Supervised' }));
    await waitFor(() => expect(saveFactorySettings).toHaveBeenCalledWith('p1', { level: 'pr' }));
  });

  test('a refusal shows its error', async () => {
    factoryAction.mockResolvedValue({ error: 'Not now.' });
    render(<ReportCard projectId="p1" report={full} level="pr" onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not now.');
    expect(onDone).not.toHaveBeenCalled();
  });
});
