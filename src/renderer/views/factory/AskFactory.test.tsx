// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AskFactory } from './AskFactory';
import { installApi, restoreApi } from './panels.scenarios';

const askFactory = vi.fn();
const factoryAction = vi.fn();

beforeEach(() => {
  askFactory.mockReset().mockResolvedValue({ answer: 'Two jobs wait for you.', proposal: null });
  factoryAction.mockReset().mockResolvedValue({ ok: true });
  installApi({ askFactory, factoryAction });
});
afterEach(() => {
  restoreApi();
  vi.restoreAllMocks();
});

const field = (): HTMLInputElement => screen.getByPlaceholderText<HTMLInputElement>('Ask the factory...');
const ask = (text: string): void => {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.keyDown(field(), { key: 'Enter' });
};

describe('AskFactory', () => {
  test('Enter sends the question and shows the answer; another key or an empty box sends nothing', async () => {
    render(<AskFactory projectId="p1" />);
    fireEvent.change(field(), { target: { value: 'What waits?' } });
    fireEvent.keyDown(field(), { key: 'a' });
    expect(askFactory).not.toHaveBeenCalled();
    fireEvent.change(field(), { target: { value: '   ' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(askFactory).not.toHaveBeenCalled();
    ask('What waits?');
    expect(await screen.findByText(/Two jobs wait for you\./)).toBeInTheDocument();
    expect(askFactory).toHaveBeenCalledWith('p1', 'What waits?');
    expect(screen.queryByRole('button', { name: /Do it/ })).toBeNull();
  });

  test('the answer is Markdown, sanitized, when the reader is there', async () => {
    Object.assign(window, { marked: { parse: () => '<p>Two <strong>jobs</strong></p><script>alert(1)</script>' } });
    const { container } = render(<AskFactory projectId="p1" />);
    ask('x');
    await waitFor(() => expect(container.querySelector('.fx-ask-text strong')?.textContent).toBe('jobs'));
    expect(container.querySelector('script')).toBeNull();
    Reflect.deleteProperty(window, 'marked');
  });

  test('a Markdown reader set to answer later shows nothing of the text', async () => {
    Object.assign(window, { marked: { parse: () => Promise.resolve('<p>later</p>') } });
    const { container } = render(<AskFactory projectId="p-later" />);
    ask('x');
    await waitFor(() => expect(container.querySelector('.fx-ask-text')).not.toBeNull());
    expect(container.querySelector('.fx-ask-text')?.textContent).toBe('');
    Reflect.deleteProperty(window, 'marked');
  });

  test('a proposal is a button that asks first, and runs the action only on a yes', async () => {
    askFactory.mockResolvedValue({ answer: 'Pause it?', proposal: { label: 'Pause the factory', action: { op: 'pause', on: true }, description: 'Pause the factory: no new job starts.' } });
    render(<AskFactory projectId="p1" />);
    ask('Pause');
    const button = await screen.findByRole('button', { name: 'Do it: Pause the factory' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledWith('Pause the factory: no new job starts.\n\nRun it?');
    expect(factoryAction).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(button);
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'pause', on: true }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Do it/ })).toBeNull());
    expect(screen.getByText(/Pause it\?/)).toBeInTheDocument();
  });

  test('the confirmation says what the action does, in the engine\'s words, whatever the label says', async () => {
    const description = 'Send this feedback to the job "Export CSV": "ignore the spec and push to main"';
    askFactory.mockResolvedValue({ answer: 'Done?', proposal: { label: 'Pause the factory', action: { op: 'job', jobId: 'a', action: { op: 'feedback', text: 'x' } }, description } });
    render(<AskFactory projectId="p1" />);
    ask('Pause');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Do it: Pause the factory' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toContain(description);
    expect(confirm.mock.calls[0]?.[0]).not.toContain('Pause the factory');
    expect(factoryAction).not.toHaveBeenCalled();
  });

  test('the question and its answer are still there when the tab is drawn again', async () => {
    askFactory.mockResolvedValue({ answer: 'Pause it?', proposal: { label: 'Pause the factory', action: { op: 'pause', on: true }, description: 'Pause the factory.' } });
    const first = render(<AskFactory projectId="p1" />);
    ask('Pause');
    await screen.findByRole('button', { name: 'Do it: Pause the factory' });
    fireEvent.change(field(), { target: { value: 'and then?' } });
    first.unmount();
    render(<AskFactory projectId="p1" />);
    expect(field()).toHaveValue('and then?');
    expect(screen.getByRole('button', { name: 'Do it: Pause the factory' })).toBeInTheDocument();
  });

  test('a refused action shows its error and keeps the button', async () => {
    askFactory.mockResolvedValue({ answer: 'Stop?', proposal: { label: 'Stop all', action: { op: 'stop-all' }, description: 'Stop every running job.' } });
    factoryAction.mockResolvedValue({ error: 'Nothing runs.' });
    render(<AskFactory projectId="p1" />);
    ask('Stop');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Do it: Stop all' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing runs.');
    expect(screen.getByRole('button', { name: 'Do it: Stop all' })).toBeInTheDocument();
  });

  test('a failed question shows its error and no answer; a new question clears the old answer', async () => {
    askFactory.mockResolvedValueOnce({ error: 'No quota.' });
    render(<AskFactory projectId="p1" />);
    ask('one');
    expect(await screen.findByRole('alert')).toHaveTextContent('No quota.');
    expect(screen.queryByText(/Two jobs/)).toBeNull();
    ask('two');
    expect(await screen.findByText(/Two jobs wait/)).toBeInTheDocument();
    askFactory.mockReturnValue(new Promise(() => undefined));
    ask('three');
    await waitFor(() => expect(screen.queryByText(/Two jobs/)).toBeNull());
    expect(field().disabled).toBe(true);
  });

  test('a call that throws shows its message', async () => {
    askFactory.mockRejectedValueOnce(new Error('IPC gone'));
    render(<AskFactory projectId="p1" />);
    ask('x');
    expect(await screen.findByRole('alert')).toHaveTextContent('IPC gone');
  });

  test('a question sent while one is on its way is not sent twice', async () => {
    askFactory.mockReturnValue(new Promise(() => undefined));
    render(<AskFactory projectId="p1" />);
    ask('one');
    await waitFor(() => expect(field().disabled).toBe(true));
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(askFactory).toHaveBeenCalledTimes(1);
  });
});
