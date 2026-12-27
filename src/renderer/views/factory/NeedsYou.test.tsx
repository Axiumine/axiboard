// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NeedsYou } from './NeedsYou';
import { installApi, makeJob } from './factory.scenarios';
import { must, callsOf } from '../../../../testing/must';
import { fieldsOf } from '../../../common/unknown-values';

const factoryAction = vi.fn();
const readFactoryJobFile = vi.fn();
let restore: () => void;

beforeEach(() => {
  factoryAction.mockReset().mockResolvedValue({ ok: true });
  readFactoryJobFile.mockReset().mockResolvedValue({ names: ['spec.md'], text: '# The spec\n\nDo it.' });
  restore = installApi({ factoryAction, readFactoryJobFile });
});
afterEach(() => restore());

const info = makeJob({ id: 'info', stage: 'needs-info', question: 'Include archived phases?', updatedAt: '2026-12-18T08:00:00.000Z' });
const WORKTREE = '/work/wt/001';
const human = (patch = {}) => makeJob({ id: 'human', stage: 'needs-human', question: 'Look at this.', humanReason: 'escalation', updatedAt: '2026-12-18T09:00:00.000Z', ...patch });

function buttons(): string[] {
  return screen.queryAllByRole('button').map((button) => button.textContent);
}

describe('NeedsYou', () => {
  test('nothing waits: nothing is drawn', () => {
    const { container } = render(<NeedsYou projectId="p1" jobs={[makeJob({ stage: 'build' })]} onOpen={() => undefined} />);
    expect(container.innerHTML).toBe('');
  });

  test('a row for each job, the oldest first, with its reason and question', () => {
    const { container } = render(<NeedsYou projectId="p1" jobs={[human(), info]} onOpen={() => undefined} />);
    expect(container.querySelector('.fx-section-count')?.textContent).toBe('2');
    const rows = [...container.querySelectorAll('.fx-row')];
    expect(rows.map((row) => row.getAttribute('data-job'))).toEqual(['info', 'human']);
    expect(rows[0]?.querySelector('.fx-row-reason')?.textContent).toBe('Question');
    expect(rows[0]?.querySelector('.fx-row-question')?.textContent).toBe('Include archived phases?');
    expect(rows[0]?.querySelector('.fx-row-source')?.textContent).toBe('Todo');
    expect(rows[1]?.querySelector('.fx-row-reason')?.textContent).toBe('A decision for you');
  });

  test('a job with no reason says it needs you, and shows its error when it has no question', () => {
    render(<NeedsYou projectId="p1" jobs={[human({ humanReason: undefined, question: undefined, error: 'git failed' })]} onOpen={() => undefined} />);
    expect(screen.getByText('Needs you', { selector: '.fx-row-reason' })).toBeInTheDocument();
    expect(screen.getByText('git failed')).toBeInTheDocument();
  });

  test('the actions fit the job', () => {
    const { rerender } = render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Answer', 'Reject', 'Open']);
    rerender(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'spec-review' })]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Show the spec', 'Approve spec', 'Ask for changes', 'Reject', 'Open']);
    rerender(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'error' })]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Retry', 'Reject', 'Open']);
    rerender(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'error', worktree: WORKTREE })]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Retry', 'Feedback', 'Reject', 'Open']);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<NeedsYou projectId="p1" jobs={[human({ pr: { number: 12, url: 'https://example.test/pr/12' } })]} onOpen={() => undefined} />);
    const link = screen.getByRole('link', { name: 'Open PR' });
    expect(link).toHaveAttribute('href', 'https://example.test/pr/12');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  test('Open hands the job over', () => {
    const onOpen = vi.fn();
    render(<NeedsYou projectId="p1" jobs={[info]} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpen).toHaveBeenCalledWith(info);
  });

  test('Answer sends the text, then the row goes back to its buttons', async () => {
    render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(buttons()).toEqual(['Send', 'Cancel']);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(buttons()).toEqual(['Answer', 'Reject', 'Open']));
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'job', jobId: 'info', action: { op: 'answer', text: 'Yes' } });
  });

  test('Feedback and Reject send their text; Cancel closes the box', async () => {
    render(<NeedsYou projectId="p1" jobs={[human({ worktree: WORKTREE })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Use the other API' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Why reject it?' }), { target: { value: 'Not needed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(callsOf(factoryAction)).toEqual([
      ['p1', { op: 'job', jobId: 'human', action: { op: 'feedback', text: 'Use the other API' } }],
      ['p1', { op: 'job', jobId: 'human', action: { op: 'reject', reason: 'Not needed' } }],
    ]);
  });

  test('Approve spec and Retry send at once', async () => {
    const { rerender } = render(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'spec-review' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve spec' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledTimes(1));
    rerender(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'error' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledTimes(2));
    expect(callsOf(factoryAction).map((call) => fieldsOf(fieldsOf(call[1]).action).op)).toEqual(['approve-spec', 'retry']);
  });

  test('an error of the engine shows under the row and keeps the box open; the next try clears it', async () => {
    factoryAction.mockResolvedValueOnce({ error: 'The job moved on.' });
    render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Yes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The job moved on.');
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  test('a call that fails shows its message, whatever it threw', async () => {
    factoryAction.mockRejectedValueOnce(new Error('No connection.')).mockRejectedValueOnce('offline');
    render(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'error' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('offline'));
  });

  test('Ask for changes sends the text as feedback', async () => {
    render(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'spec-review' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask for changes' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'What should change in the spec?' }), { target: { value: 'Add a CSV header' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send changes' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'job', jobId: 'human', action: { op: 'feedback', text: 'Add a CSV header' } }));
  });

  test('at spec review it says the spec is written again with the words, and the build waits for the approval', () => {
    render(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'spec-review' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask for changes' }));
    expect(screen.getByText(/The spec will be written again with your words/)).toHaveTextContent('you approve it before the build starts');
  });

  test('the other composers have no such help', () => {
    render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(document.querySelector('.fx-composer-help')).toBeNull();
  });
});

describe('a row drawn again', () => {
  test('keeps its open box and the text, until it is sent', async () => {
    const first = render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Yes, archived too' } });
    first.unmount();
    const second = render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    expect(screen.getByRole('textbox')).toHaveValue('Yes, archived too');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(buttons()).toEqual(['Answer', 'Reject', 'Open']));
    second.unmount();
    render(<NeedsYou projectId="p1" jobs={[info]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Answer', 'Reject', 'Open']);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(screen.getByRole('textbox')).toHaveValue('');
  });
});

describe('the spec of a job that waits for its approval', () => {
  const review = human({ humanReason: 'spec-review' });

  test('is read only when it is opened, shown as Markdown, and hides again', async () => {
    Object.assign(window, { marked: { parse: () => '<h1>The spec</h1>' } });
    const { container } = render(<NeedsYou projectId="p1" jobs={[review]} onOpen={() => undefined} />);
    expect(readFactoryJobFile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show the spec' }));
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('.fx-spec-preview')).not.toBeNull());
    expect(readFactoryJobFile).toHaveBeenCalledWith('p1', 'human', 'spec.md');
    expect(container.querySelector('.fx-spec-preview')?.textContent).toContain('The spec');
    expect(screen.getByRole('button', { name: 'Hide the spec' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Hide the spec' }));
    expect(container.querySelector('.fx-spec-preview')).toBeNull();
    Reflect.deleteProperty(window, 'marked');
  });

  test('says when the file is not there, or could not be read', async () => {
    readFactoryJobFile.mockResolvedValueOnce({ names: [], text: null }).mockResolvedValueOnce({ error: 'No such job.' });
    const { unmount } = render(<NeedsYou projectId="p1" jobs={[review]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the spec' }));
    expect(await screen.findByText('The spec is not there.')).toBeInTheDocument();
    unmount();
    render(<NeedsYou projectId="p1" jobs={[review]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the spec' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No such job.');
  });

  test('is plain text when the Markdown reader is not there', async () => {
    render(<NeedsYou projectId="p1" jobs={[review]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the spec' }));
    expect(await screen.findByText(/# The spec/)).toBeInTheDocument();
  });
});

describe('the pull requests that are ready', () => {
  const ready = (patch = {}) => makeJob({ id: 'ready', stage: 'pr-ready', pr: { number: 9, url: 'https://example.test/pr/9' }, updatedAt: '2026-12-18T07:00:00.000Z', ...patch });

  test('are a part of their own, after the inbox, with their link', () => {
    const { container } = render(<NeedsYou projectId="p1" jobs={[ready(), info]} onOpen={() => undefined} />);
    const parts = [...container.querySelectorAll('section')].map((section) => section.getAttribute('aria-label'));
    expect(parts).toEqual(['Needs you', 'Pull requests ready']);
    const row = must(container.querySelector<HTMLElement>('.fx-ready .fx-row'));
    expect(row.querySelector('.fx-row-reason')?.textContent).toBe('Ready for review');
    expect(row.querySelector('.fx-row-question')?.textContent).toBe('Ready for your review and merge.');
    expect(within(row).getByRole('link', { name: 'Open PR' })).toHaveAttribute('href', 'https://example.test/pr/9');
  });

  test('offer Feedback only when the job still has its worktree', () => {
    const { rerender } = render(<NeedsYou projectId="p1" jobs={[ready()]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Reject', 'Open']);
    rerender(<NeedsYou projectId="p1" jobs={[ready({ worktree: WORKTREE })]} onOpen={() => undefined} />);
    expect(buttons()).toEqual(['Feedback', 'Reject', 'Open']);
  });

  test('Feedback and Reject send their text', async () => {
    render(<NeedsYou projectId="p1" jobs={[ready({ worktree: WORKTREE })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Rename it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Not wanted' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledTimes(2));
    expect(callsOf(factoryAction)).toEqual([
      ['p1', { op: 'job', jobId: 'ready', action: { op: 'feedback', text: 'Rename it' } }],
      ['p1', { op: 'job', jobId: 'ready', action: { op: 'reject', reason: 'Not wanted' } }],
    ]);
  });
});

describe('the box a row opens', () => {
  test('Answer, Feedback and Reject each open it with the focus in it', () => {
    const { rerender } = render(<NeedsYou projectId="p1" jobs={[makeJob({ id: 'q', stage: 'needs-info', question: 'Which one?' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    rerender(<NeedsYou projectId="p1" jobs={[makeJob({ id: 'r', stage: 'needs-human', humanReason: 'gate', worktree: '/wt' })]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByRole('textbox', { name: 'Why reject it?' })).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Feedback' }));
    expect(screen.getByRole('textbox', { name: 'What should change?' })).toHaveFocus();
  });
});

describe('a job with no pull request (a folder without GitHub)', () => {
  const local = (patch = {}) => makeJob({ id: 'local', stage: 'pr-ready', branch: 'job/local', baseBranch: 'main', folder: '/work/app', updatedAt: '2026-12-18T07:00:00.000Z', ...patch });
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  test('the part is Ready for you, and the row says what to merge, with a button that copies the command', async () => {
    const { container } = render(<NeedsYou projectId="p1" jobs={[local()]} onOpen={() => undefined} />);
    expect(container.querySelector('section')?.getAttribute('aria-label')).toBe('Ready for you');
    expect(screen.queryByText('Pull requests ready')).toBeNull();
    expect(container.querySelector('.fx-row-reason')?.textContent).toBe('Branch ready');
    expect(container.querySelector('.fx-row')).toHaveTextContent('Branch ready: merge job/local into main yourself (for example git merge job/local in the folder); the factory closes the job within 5 minutes after that.');
    expect(screen.queryByText('Ready for your review and merge.')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open PR' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    expect(writeText).toHaveBeenCalledWith('git -C /work/app merge --no-ff job/local');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  test('a clipboard that refuses leaves the button as it was', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<NeedsYou projectId="p1" jobs={[local()]} onOpen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Copy command' })).toBeInTheDocument();
  });

  test('a job with a pull request keeps its words and its link, in a part of pull requests', () => {
    const withPr = local({ id: 'pr', pr: { number: 9, url: 'https://example.test/pr/9' } });
    const { container } = render(<NeedsYou projectId="p1" jobs={[withPr]} onOpen={() => undefined} />);
    expect(container.querySelector('section')?.getAttribute('aria-label')).toBe('Pull requests ready');
    expect(screen.getByText('Ready for your review and merge.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open PR' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy command' })).toBeNull();
  });
});
