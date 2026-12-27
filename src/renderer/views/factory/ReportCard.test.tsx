// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FactoryReport } from '../../../common/factory/types';
import { makeJob } from './factory.scenarios';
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
    const { container } = render(<ReportCard projectId="p1" report={full} level="pr" jobs={[]} onDone={onDone} />);
    expect(screen.getByRole('region', { name: 'While you were away' })).toBeInTheDocument();
    expect([...container.querySelectorAll('.fx-report-head')].map((head) => head.textContent)).toEqual(['Merged 1', 'Pull requests ready 1', 'Needs you 1', 'Stopped 1', 'Decided alone 1']);
    expect(screen.getByText('Export CSV')).toBeInTheDocument();
    expect(screen.getByText('The checks still fail')).toBeInTheDocument();
    expect(screen.getByText('Approved and merged')).toBeInTheDocument();
  });

  test('the measures of the last jobs have no count beside their title', () => {
    const { container } = render(<ReportCard projectId="p1" report={{ ...empty, measures: { jobs: 4, rounds: 1.5, interventions: 0.2 } }} level="pr" jobs={[]} onDone={onDone} />);
    expect(container.querySelector('.fx-report-head')?.textContent.trim()).toBe('Last 30 days');
    expect(screen.getByText('Jobs that ended')).toBeInTheDocument();
  });

  test('leaves out a group with nothing in it', () => {
    const { container } = render(<ReportCard projectId="p1" report={{ ...empty, merged: full.merged }} level="pr" jobs={[]} onDone={onDone} />);
    expect([...container.querySelectorAll('.fx-report-head')]).toHaveLength(1);
  });

  test('the list of ready jobs says pull requests only when each has one, and Ready for you for a branch to merge by hand', () => {
    const heads = (jobs: Parameters<typeof ReportCard>[0]['jobs']): (string | null)[] => {
      const { container, unmount } = render(<ReportCard projectId="p1" report={full} level="pr" jobs={jobs} onDone={onDone} />);
      const found = [...container.querySelectorAll('.fx-report-head')].map((head) => head.textContent);
      unmount();
      return found;
    };
    const withPr = makeJob({ id: 'b', stage: 'pr-ready', pr: { number: 3, url: 'https://example.test/pr/3' } });
    expect(heads([withPr])[1]).toBe('Pull requests ready 1');
    expect(heads([])[1]).toBe('Pull requests ready 1');
    expect(heads([makeJob({ id: 'b', stage: 'pr-ready' })])[1]).toBe('Ready for you 1');
    expect(heads([makeJob({ id: 'other', stage: 'pr-ready' })])[1]).toBe('Pull requests ready 1');
  });

  test('a job that was waiting for the user when the report was taken leaves Needs you once it moved on or was rejected', () => {
    const report: FactoryReport = {
      ...empty,
      needsYou: [
        { jobId: 'c', title: 'Shortcut for chat' },
        { jobId: 'f', title: 'Dark theme' },
        { jobId: 'g', title: 'Export CSV' },
      ],
    };
    const jobs = [makeJob({ id: 'c', stage: 'needs-human' }), makeJob({ id: 'f', stage: 'rejected' }), makeJob({ id: 'g', stage: 'build' })];
    const { container } = render(<ReportCard projectId="p1" report={report} level="pr" jobs={jobs} onDone={onDone} />);
    expect([...container.querySelectorAll('.fx-report-head')].map((head) => head.textContent)).toEqual(['Needs you 1']);
    expect([...container.querySelectorAll('.fx-report-title')].map((title) => title.textContent)).toEqual(['Shortcut for chat']);
  });

  test('a report whose only waiting jobs moved on has no Needs you group, and a job that is waiting for a question stays', () => {
    const report: FactoryReport = {
      ...empty,
      needsYou: [
        { jobId: 'c', title: 'Shortcut for chat' },
        { jobId: 'q', title: 'Which folder' },
      ],
    };
    const { container, rerender } = render(<ReportCard projectId="p1" report={report} level="pr" jobs={[makeJob({ id: 'c', stage: 'merged' }), makeJob({ id: 'q', stage: 'needs-info' })]} onDone={onDone} />);
    expect([...container.querySelectorAll('.fx-report-title')].map((title) => title.textContent)).toEqual(['Which folder']);
    rerender(<ReportCard projectId="p1" report={report} level="pr" jobs={[makeJob({ id: 'c', stage: 'merged' }), makeJob({ id: 'q', stage: 'stopped' })]} onDone={onDone} />);
    expect(container.querySelector('.fx-report-head')).toBeNull();
  });

  test('Got it tells the engine the user looked', async () => {
    render(<ReportCard projectId="p1" report={full} level="pr" jobs={[]} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'seen' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  test('the step down to L2 is only for a project that merges alone, and goes through the autonomy action that takes the merge from open jobs', async () => {
    const { rerender } = render(<ReportCard projectId="p1" report={full} level="spec" jobs={[]} onDone={onDone} />);
    expect(screen.queryByRole('button', { name: /^Switch to/ })).toBeNull();
    rerender(<ReportCard projectId="p1" report={full} level="pr" jobs={[]} onDone={onDone} />);
    expect(screen.queryByRole('button', { name: /^Switch to/ })).toBeNull();
    rerender(<ReportCard projectId="p1" report={full} level="merge" jobs={[]} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to L2 To the pull request' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'autonomy', to: 'pr' }));
    expect(saveFactorySettings).not.toHaveBeenCalled();
  });

  test('a refusal shows its error', async () => {
    factoryAction.mockResolvedValue({ error: 'Not now.' });
    render(<ReportCard projectId="p1" report={full} level="pr" jobs={[]} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not now.');
    expect(onDone).not.toHaveBeenCalled();
  });
});
