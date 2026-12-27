// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AutonomySelect } from './AutonomySelect';
import { JobDrawer } from './JobDrawer';
import { installApi, makeItem, makeJob } from './factory.scenarios';
import { must } from '../../../../testing/must';

const factoryAction = vi.fn();
const readFactoryJobFile = vi.fn();
let restore: () => void;

beforeEach(() => {
  factoryAction.mockReset().mockResolvedValue({ ok: true });
  readFactoryJobFile.mockReset().mockResolvedValue({ names: ['spec.md'], text: null });
  restore = installApi({ factoryAction, readFactoryJobFile });
});
afterEach(() => restore());

const names = (): string[] =>
  screen
    .getAllByRole('button')
    .map((button) => button.textContent)
    .filter((text) => text !== 'Close' && text !== 'spec.md');

describe('JobDrawer', () => {
  test('shows the job: title, stage, level, folder, cost, and no branch or PR when it has none', async () => {
    const { container } = render(<JobDrawer projectId="p1" job={makeJob({ costUsd: 1.5, item: makeItem({ title: 'Export CSV' }) })} onClose={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Export CSV' })).toBeInTheDocument();
    expect(screen.getByLabelText('Export CSV', { selector: 'aside' })).toBeInTheDocument();
    expect([...container.querySelectorAll('dt')].map((term) => term.textContent)).toEqual(['Stage', 'Level', 'Folder', 'Cost']);
    expect([...container.querySelectorAll('dd')].map((value) => value.textContent)).toEqual(['Build', 'To the pull request', '/work/app', '$1.50']);
    await screen.findByRole('button', { name: 'spec.md' });
  });

  test('shows the branch and the PR link when it has them', async () => {
    const job = makeJob({ branch: 'factory/001', pr: { number: 7, url: 'https://example.test/pr/7' } });
    const { container } = render(<JobDrawer projectId="p1" job={job} onClose={() => undefined} />);
    expect([...container.querySelectorAll('dt')].map((term) => term.textContent)).toEqual(['Stage', 'Level', 'Folder', 'Branch', 'Pull request', 'Cost']);
    const link = screen.getByRole('link', { name: 'PR #7' });
    expect(link).toHaveAttribute('href', 'https://example.test/pr/7');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
    await screen.findByRole('button', { name: 'spec.md' });
  });

  test('Escape and the Close button close it; the key listener goes with the panel', async () => {
    const onClose = vi.fn();
    const view = render(<JobDrawer projectId="p1" job={makeJob()} onClose={onClose} />);
    await screen.findByRole('button', { name: 'spec.md' });
    fireEvent.keyDown(document, { key: 'a' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    view.unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('Escape closes one layer: not the drawer under a dialog, nor from a field the user types in, nor an Escape already handled', async () => {
    const onClose = vi.fn();
    render(<JobDrawer projectId="p1" job={makeJob()} onClose={onClose} />);
    await screen.findByRole('button', { name: 'spec.md' });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Why reject it?' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    const overlay = document.createElement('div');
    overlay.className = 'new-session-overlay fx-overlay';
    document.body.append(overlay);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    overlay.remove();
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handled.preventDefault();
    screen.getByRole('button', { name: 'Close' }).dispatchEvent(handled);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('Escape in the list of the autonomy beside the drawer closes the list and leaves the drawer open; the next Escape closes the drawer', async () => {
    const onClose = vi.fn();
    render(
      <>
        <AutonomySelect value="assisted" onPick={() => undefined} />
        <JobDrawer projectId="p1" job={makeJob()} onClose={onClose} />
      </>,
    );
    await screen.findByRole('button', { name: 'spec.md' });
    const combobox = screen.getByRole('combobox', { name: 'Autonomy' });
    fireEvent.click(combobox);
    expect(await screen.findByRole('listbox', { name: 'Autonomy' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 5));
    fireEvent.keyDown(combobox, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Autonomy' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(combobox, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('its open box and the text come back when the tab is drawn again, and go once sent', async () => {
    const first = render(<JobDrawer projectId="p1" job={makeJob()} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Why reject it?' }), { target: { value: 'Duplicate' } });
    first.unmount();
    const second = render(<JobDrawer projectId="p1" job={makeJob()} onClose={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Why reject it?' })).toHaveValue('Duplicate');
    fireEvent.click(must(screen.getAllByRole('button', { name: 'Reject' }).at(1)));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    second.unmount();
    render(<JobDrawer projectId="p1" job={makeJob()} onClose={() => undefined} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByRole('textbox', { name: 'Why reject it?' })).toHaveValue('');
  });

  test('a running job can be stopped or rejected, not retried', async () => {
    render(<JobDrawer projectId="p1" job={makeJob({ stage: 'review' })} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    expect(names()).toEqual(['Stop', 'Reject']);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'job', jobId: '001-export-csv', action: { op: 'stop' } }));
  });

  test('retry is for a job that failed to run, or one that was stopped', async () => {
    const view = render(<JobDrawer projectId="p1" job={makeJob({ stage: 'needs-human', humanReason: 'error' })} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    expect(names()).toEqual(['Stop', 'Retry', 'Reject']);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'job', jobId: '001-export-csv', action: { op: 'retry' } }));
    view.rerender(<JobDrawer projectId="p1" job={makeJob({ stage: 'needs-human', humanReason: 'gate' })} onClose={() => undefined} />);
    expect(names()).toEqual(['Stop', 'Reject']);
    view.rerender(<JobDrawer projectId="p1" job={makeJob({ stage: 'stopped' })} onClose={() => undefined} />);
    expect(names()).toEqual(['Retry', 'Reject']);
  });

  test('a finished job has nothing to stop or reject', async () => {
    render(<JobDrawer projectId="p1" job={makeJob({ stage: 'merged' })} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    expect(names()).toEqual([]);
  });

  test('Reject asks a reason, sends it, and closes the box; Cancel closes it too', async () => {
    render(<JobDrawer projectId="p1" job={makeJob()} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Why reject it?' }), { target: { value: 'Duplicate' } });
    fireEvent.click(must(screen.getAllByRole('button', { name: 'Reject' }).at(1)));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'job', jobId: '001-export-csv', action: { op: 'reject', reason: 'Duplicate' } });
  });

  test('Reject opens its box with the focus in it, scrolled into view', async () => {
    render(<JobDrawer projectId="p1" job={makeJob()} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByRole('textbox', { name: 'Why reject it?' })).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });

  test('Open session shows when the builder has one, and asks the engine', async () => {
    const { rerender } = render(<JobDrawer projectId="p1" job={makeJob()} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    expect(screen.queryByRole('button', { name: 'Open session' })).toBeNull();
    rerender(<JobDrawer projectId="p1" job={makeJob({ builderSessionId: 'abc' })} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open session' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'open-session', jobId: '001-export-csv' }));
  });

  test('an error of the engine shows in the panel and the box stays open', async () => {
    factoryAction.mockResolvedValueOnce({ error: 'Already stopped.' }).mockResolvedValueOnce({ error: 'Not now.' });
    render(<JobDrawer projectId="p1" job={makeJob({ builderSessionId: 'abc' })} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Already stopped.'));
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'No' } });
    fireEvent.click(must(screen.getAllByRole('button', { name: 'Reject' }).at(1)));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Not now.'));
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  test('Feedback is offered to a job that waits for the user and has its worktree', async () => {
    const { rerender } = render(<JobDrawer projectId="p1" job={makeJob({ stage: 'pr-ready' })} onClose={() => undefined} />);
    await screen.findByRole('button', { name: 'spec.md' });
    expect(screen.queryByRole('button', { name: 'Feedback' })).toBeNull();
    rerender(<JobDrawer projectId="p1" job={makeJob({ stage: 'pr-ready', worktree: '/work/wt' })} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'What should change?' }), { target: { value: 'Rename it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'job', jobId: '001-export-csv', action: { op: 'feedback', text: 'Rename it' } });
  });

  test('shows the live log while a stage runs, and nothing when the job is idle', async () => {
    const { rerender } = render(<JobDrawer projectId="p1" job={makeJob({ active: true })} onClose={() => undefined} />);
    expect(screen.getByRole('region', { name: 'Live log' })).toBeInTheDocument();
    rerender(<JobDrawer projectId="p1" job={makeJob({ active: false })} onClose={() => undefined} />);
    expect(screen.queryByRole('region', { name: 'Live log' })).toBeNull();
    await screen.findByRole('button', { name: 'spec.md' });
  });
});

describe('JobDrawer, a rejected job', () => {
  test('says why in its header: Rejected and the reason; a job that is not rejected, or has no reason, says nothing', async () => {
    const { container, rerender } = render(<JobDrawer projectId="p1" job={makeJob({ stage: 'rejected', question: 'Out of scope for this project.' })} onClose={() => undefined} />);
    expect(container.querySelector('.fx-drawer-reason')?.textContent).toBe('Rejected: Out of scope for this project.');
    expect(container.querySelector('.fx-drawer-top')?.nextElementSibling).toBe(container.querySelector('.fx-drawer-reason'));
    rerender(<JobDrawer projectId="p1" job={makeJob({ stage: 'rejected' })} onClose={() => undefined} />);
    expect(container.querySelector('.fx-drawer-reason')).toBeNull();
    rerender(<JobDrawer projectId="p1" job={makeJob({ stage: 'stopped', question: 'A question' })} onClose={() => undefined} />);
    expect(container.querySelector('.fx-drawer-reason')).toBeNull();
    await screen.findByRole('button', { name: 'spec.md' });
  });
});

describe('JobDrawer, a job waiting for a merge by hand', () => {
  test('tells how to merge the branch, with the command to copy; a job with a pull request does not', async () => {
    const { rerender } = render(<JobDrawer projectId="p1" job={makeJob({ stage: 'pr-ready', branch: 'job/001-export-csv' })} onClose={() => undefined} />);
    expect(screen.getByText(/Branch ready: merge job\/001-export-csv into main yourself/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy command' })).toBeInTheDocument();
    expect(document.querySelector('.fx-facts dd')?.textContent).toBe('Branch ready');
    rerender(<JobDrawer projectId="p1" job={makeJob({ stage: 'pr-ready', pr: { number: 4, url: 'https://example.test/pr/4' } })} onClose={() => undefined} />);
    expect(screen.queryByText(/Branch ready/)).toBeNull();
    await screen.findByRole('button', { name: 'spec.md' });
  });
});

describe('what ran the job', () => {
  const withRuns = (job: ReturnType<typeof makeJob>): ReturnType<typeof makeJob> => ({
    ...job,
    runs: [
      { stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.5, at: '2026-12-18T10:00:00.000Z' },
      { stage: 'build', provider: 'codex', model: 'gpt-5.5', costUsd: 1.25, costEstimated: true, at: '2026-12-18T11:00:00.000Z' },
    ],
  });

  test('lists the runs with their provider, model and cost, and says estimate where it is one', async () => {
    render(<JobDrawer projectId="p1" job={withRuns(makeJob())} onClose={() => undefined} />);
    const rows = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['spec', 'Claude Code', 'opus', '$0.50'],
      ['build', 'Codex', 'gpt-5.5', '$1.25 (estimate)'],
    ]);
    await screen.findByRole('button', { name: 'spec.md' });
  });

  test('the total and the runs of a Codex run say not measured, with its tokens, and never $0', async () => {
    const job = makeJob({
      costUsd: 0.5,
      runs: [
        { stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.5, at: '2026-12-18T10:00:00.000Z' },
        { stage: 'build', provider: 'codex', model: 'default', costUsd: 0, costNotMeasured: true, tokens: { input: 1200, output: 300 }, at: '2026-12-18T11:00:00.000Z' },
      ],
    });
    const { container } = render(<JobDrawer projectId="p1" job={job} onClose={() => undefined} />);
    expect(container.querySelector('dl')?.textContent).toContain('$0.50 + not measured (1.2k in, 300 out)');
    expect(
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => [...row.querySelectorAll('td')].at(-1)?.textContent),
    ).toEqual(['$0.50', 'not measured (1.2k in, 300 out)']);
    await screen.findByRole('button', { name: 'spec.md' });
  });

  test('a builder on Claude Code opens its session and shows no provider', async () => {
    render(<JobDrawer projectId="p1" job={makeJob({ builderSessionId: 's1', builderProvider: 'claude' })} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open session' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'open-session', jobId: '001-export-csv' }));
    expect(screen.queryByText(/Built on/)).toBeNull();
  });

  test('a builder on another provider says so beside the session button, which opens Claude Code sessions only', async () => {
    render(<JobDrawer projectId="p1" job={makeJob({ builderSessionId: 's1', builderProvider: 'codex' })} onClose={() => undefined} />);
    expect(screen.getByText('Built on Codex')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Open session' });
    expect(button).toBeDisabled();
    expect(button.title).toBe('Opens Claude Code sessions only');
    await screen.findByRole('button', { name: 'spec.md' });
    expect(factoryAction).not.toHaveBeenCalled();
  });

  test('a builder on another provider with no session still says so', () => {
    render(<JobDrawer projectId="p1" job={makeJob({ builderProvider: 'opencode' })} onClose={() => undefined} />);
    expect(screen.getByText('Built on OpenCode')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open session' })).toBeNull();
  });
});
