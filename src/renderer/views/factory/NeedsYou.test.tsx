// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NeedsYou } from './NeedsYou';
import { installApi, makeJob } from './factory.scenarios';

const factoryAction = vi.fn();
let restore: () => void;

beforeEach(() => {
  factoryAction.mockReset().mockResolvedValue({ ok: true });
  restore = installApi({ factoryAction });
});
afterEach(() => restore());

const info = makeJob({ id: 'info', stage: 'needs-info', question: 'Include archived phases?', updatedAt: '2026-12-18T08:00:00.000Z' });
const human = (patch = {}) => makeJob({ id: 'human', stage: 'needs-human', question: 'Look at this.', humanReason: 'escalation', updatedAt: '2026-12-18T09:00:00.000Z', ...patch });

function buttons(): string[] {
  return screen.queryAllByRole('button').map(button => button.textContent);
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
    expect(rows.map(row => row.getAttribute('data-job'))).toEqual(['info', 'human']);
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
    expect(buttons()).toEqual(['Approve spec', 'Feedback', 'Reject', 'Open']);
    rerender(<NeedsYou projectId="p1" jobs={[human({ humanReason: 'error' })]} onOpen={() => undefined} />);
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
    render(<NeedsYou projectId="p1" jobs={[human()]} onOpen={() => undefined} />);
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
    expect(factoryAction.mock.calls).toEqual([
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
    expect(factoryAction.mock.calls.map(call => (call[1] as { action: { op: string } }).action.op)).toEqual(['approve-spec', 'retry']);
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
});
