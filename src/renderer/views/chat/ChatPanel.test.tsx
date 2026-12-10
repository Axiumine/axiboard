// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat (views/chat) against a mocked window.api: the rows of each kind of item from a small transcript, the
// transcript following new entries and earlier ones, the composer (send, new line, stop, not running), the
// generative UI card of a show_ui call, and the links in a message.
import * as React from 'react';
import { marked } from 'marked';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Session = { cli: string; isShell: boolean; running: boolean; cwd?: string; activity: 'busy' | 'attention' | 'idle' };
let session: Session;
vi.mock('./session-source', () => ({
  useChatSession: () => session,
  fileContextOf: () => ({ cwd: '/work', projectRoot: null, folders: [] }),
}));
// The message viewer's text path with the real marked and sanitizer (the page's registry is the window's here).
vi.mock('../transcript/text', async () => {
  const { sanitizeMarkdownHtml } = await import('../../ui/markdown-html');
  return { renderJsonlText: (text: string) => sanitizeMarkdownHtml(marked.parse(text) as string) };
});
vi.mock('../../genui/GenUiView', () => ({
  GenUiView: ({ source, onSend }: { source: string; onSend?: (text: string) => void }) => (
    <div data-testid="genui-view"><pre>{source}</pre><button type="button" onClick={() => onSend?.('Approve it')}>approve</button></div>
  ),
}));
const openGenUiDialog = vi.fn();
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: (...args: unknown[]) => openGenUiDialog(...args) }));
const openFileInPanel = vi.fn();
vi.mock('../files/file-panel', () => ({ openFileInPanel: (...args: unknown[]) => openFileInPanel(...args) }));

import { ChatPanel } from './ChatPanel';

type Listener = (...args: unknown[]) => void;
type Api = Record<string, ReturnType<typeof vi.fn>>;
let api: Api;
let listeners: Record<string, Listener[]>;

const on = (name: string) => vi.fn((callback: Listener) => {
  (listeners[name] ||= []).push(callback);
  return () => { listeners[name] = (listeners[name] || []).filter((l) => l !== callback); };
});
const emit = (name: string, ...args: unknown[]) => act(() => { for (const l of listeners[name] || []) l(...args); });

let n = 0;
const message = (type: 'user' | 'assistant', content: unknown[], time = '2026-12-07T10:00:00Z') => (
  { type, uuid: `u${++n}`, timestamp: time, message: { content } }
);
const text = (value: string) => ({ type: 'text', text: value });
const call = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });
const result = (id: string, content: string, is_error = false) => ({ type: 'tool_result', tool_use_id: id, content, is_error });

const GEN_UI = 'root = Card([CardHeader("Plan")])';
const TRANSCRIPT = [
  message('user', [text('Fix the bug in src/app.ts')]),
  message('assistant', [{ type: 'thinking', thinking: 'Let me look.' }, text('I will check `src/app.ts` first.\n\n```js\nconst a = 1;\n```')]),
  message('assistant', [call('t1', 'Read', { file_path: '/work/src/app.ts' })]),
  message('user', [result('t1', 'line one\nline two')]),
  message('assistant', [call('t2', 'Edit', { file_path: '/work/src/app.ts', old_string: 'a = 1', new_string: 'a = 2' })]),
  message('user', [result('t2', 'ok')]),
  message('assistant', [call('t3', 'Bash', { command: 'npm test' })]),
  message('user', [result('t3', 'all green')]),
  message('user', [text('<command-name>/compact</command-name><command-args></command-args>')]),
  message('user', [text('This session is being continued from a previous conversation that ran out of context.\nSummary:\nWe fixed things.')]),
  message('assistant', [call('p1', 'ExitPlanMode', { plan: '# Ship it\n\nStep one', planFilePath: '/Users/someone/.claude/plans/ship.md' })]),
  message('user', [result('p1', 'User has approved your plan')]),
  message('assistant', [call('g1', 'mcp__axiboard__show_ui', { title: 'Release plan', ui: GEN_UI })]),
  message('user', [result('g1', 'Shown to the user in Axiboard: axiboard-ui://aB3dE6gH9j (Release plan)')]),
];

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  n = 0;
  listeners = {};
  session = { cli: 'Claude', isShell: false, running: true, cwd: '/work', activity: 'idle' };
  api = {
    readSessionTail: vi.fn(() => Promise.resolve({ entries: TRANSCRIPT, cursor: 100 })),
    readSessionEntries: vi.fn(() => Promise.resolve({ entries: [], cursor: 100 })),
    readSessionBefore: vi.fn(() => Promise.resolve({ entries: [], earlier: 0 })),
    onProjectsChanged: on('projects'),
    onCliBusyState: on('busy'),
    onTerminalNotification: on('notice'),
    onProcessExited: on('exit'),
    onSessionDetected: on('detected'),
    sendInput: vi.fn(),
    writeClipboard: vi.fn(() => Promise.resolve()),
    openExternal: vi.fn(() => Promise.resolve()),
    resolveTerminalFiles: vi.fn(() => Promise.resolve([{ filePath: '/work/src/app.ts', line: 12 }])),
  };
  (window as unknown as { api: Api }).api = api;
  openGenUiDialog.mockClear();
  openFileInPanel.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as unknown as { api?: Api }).api;
});

const mount = (props: Partial<React.ComponentProps<typeof ChatPanel>> = {}) => {
  const onOpenTerminal = vi.fn();
  const view = render(<ChatPanel sessionId="s1" onOpenTerminal={onOpenTerminal} {...props} />);
  return { ...view, onOpenTerminal };
};

describe('ChatPanel rows', () => {
  test('draws a row for each kind of item', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    expect(api.readSessionTail).toHaveBeenCalledWith('s1', 500);
    // assistant markdown, the fenced code, and the path in `code` as a link
    expect(screen.getByText('const a = 1;')).toBeInTheDocument();
    expect(document.querySelector('code.chat-path')).toHaveTextContent('src/app.ts');
    // thinking folded, and its text only once opened
    expect(screen.queryByText('Let me look.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thinking' }));
    expect(screen.getByText('Let me look.')).toBeInTheDocument();
    // three tool calls in a row are one folded group
    const group = screen.getByRole('button', { name: /Read 1 file, edited 1 file, ran 1 command/i });
    expect(group).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(group);
    expect(screen.getByRole('button', { name: /^Read \/work\/src\/app\.ts/ })).toBeInTheDocument();
    // the command chip, the compaction summary and the plan
    expect(screen.getByText('/compact')).toBeInTheDocument();
    expect(screen.getByText('Conversation compacted')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('Ship it')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open plan' })).toBeInTheDocument();
    expect(document.querySelectorAll('.chat-time').length).toBeGreaterThan(0);
  });

  test('a tool row opens to its details: command, output, diff', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [
        message('assistant', [call('t3', 'Bash', { command: 'npm test' })]),
        message('user', [result('t3', 'all green')]),
        message('assistant', [text('between')]),
        message('assistant', [call('t2', 'Edit', { file_path: '/work/a.ts', old_string: 'a = 1', new_string: 'a = 2' })]),
        message('user', [result('t2', 'ok')]),
      ],
      cursor: 5,
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /^Bash npm test/ }));
    expect(screen.getByText('$ npm test')).toBeInTheDocument();
    expect(screen.getByText('all green')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Edit /i }));
    expect(screen.getByText(/^-\s+a = 1/)).toBeInTheDocument();
    expect(screen.getByText(/^\+\s+a = 2/)).toBeInTheDocument();
  });

  test('a running tool opens its group and spins only while the session works', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [
        message('assistant', [call('a', 'Read', { file_path: '/work/a.ts' })]),
        message('user', [result('a', 'x')]),
        message('assistant', [call('b', 'Bash', { command: 'sleep 9' })]),
      ],
      cursor: 3,
    });
    session.activity = 'busy';
    mount();
    const group = await screen.findByRole('button', { name: /Read 1 file, ran 1 command/i });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^Bash sleep 9, running/ })).toBeInTheDocument();
    cleanup();
    session.activity = 'idle';
    mount();
    expect((await screen.findByRole('button', { name: /Read 1 file, ran 1 command/i })).getAttribute('aria-expanded')).toBe('false');
  });

  test('a plan without an answer waits for approval only while the session waits', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [message('assistant', [call('p', 'ExitPlanMode', { plan: '# Do it\n\nSteps', planFilePath: '/Users/someone/.claude/plans/do.md' })])],
      cursor: 1,
    });
    session.activity = 'attention';
    mount();
    expect(await screen.findByText('Waiting for your approval')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read here' }));
    expect(screen.getAllByText('Steps').length).toBeGreaterThan(0);
    cleanup();
    session.activity = 'idle';
    mount();
    await screen.findByText('Do it');
    expect(screen.queryByText('Waiting for your approval')).toBeNull();
  });

  test('a background task notification is one line that opens to its report', async () => {
    const notice = '<task-notification><task-id>a1</task-id><summary>Agent "Pairing" finished</summary><result>**Short answers:** yes</result></task-notification>';
    api.readSessionTail.mockImplementation(() => Promise.resolve({ entries: [{ ...message('user', [text(notice)]), origin: { kind: 'task-notification' } }], cursor: 1 }));
    mount();
    await flush();
    const line = screen.getByRole('button', { name: 'Agent "Pairing" finished' });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.chat-user')).toBeNull();
    expect(screen.queryByText('Short answers:')).toBeNull();
    fireEvent.click(line);
    expect(screen.getByText('Short answers:')).toBeTruthy();
  });

  test('copies a message', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy text' })[0]);
    expect(api.writeClipboard).toHaveBeenCalledWith('Fix the bug in src/app.ts');
  });

  test('says so when there are no messages', async () => {
    api.readSessionTail.mockResolvedValue({ entries: [], cursor: 0 });
    mount();
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument();
  });

  test('a shell has no conversation, and no session shows nothing to read', async () => {
    session.isShell = true;
    const { onOpenTerminal } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(onOpenTerminal).toHaveBeenCalled();
    expect(api.readSessionTail).not.toHaveBeenCalled();
    cleanup();
    mount({ sessionId: null });
    expect(screen.getByText('No session selected')).toBeInTheDocument();
    expect(api.readSessionTail).not.toHaveBeenCalled();
  });
});

describe('transcript following', () => {
  test('reads what was written since when the sessions change, and when the CLI stops working', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    api.readSessionEntries.mockResolvedValueOnce({ entries: [message('assistant', [text('Fresh answer')])], cursor: 150 });
    emit('projects', 'sessions');
    expect(await screen.findByText('Fresh answer')).toBeInTheDocument();
    expect(api.readSessionEntries).toHaveBeenCalledWith('s1', 100);

    api.readSessionEntries.mockClear();
    emit('projects', 'plans');
    emit('busy', 'other-session', false);
    emit('busy', 's1', true);
    await flush();
    expect(api.readSessionEntries).not.toHaveBeenCalled();
    emit('busy', 's1', false);
    await waitFor(() => expect(api.readSessionEntries).toHaveBeenCalledWith('s1', 150));
  });

  test('one read at a time: a change during a read reads once more', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    let release!: (value: unknown) => void;
    api.readSessionEntries.mockReturnValueOnce(new Promise((r) => { release = r; }));
    emit('projects', 'sessions');
    emit('projects', 'sessions');
    expect(api.readSessionEntries).toHaveBeenCalledTimes(1);
    release({ entries: [], cursor: 100 });
    await waitFor(() => expect(api.readSessionEntries).toHaveBeenCalledTimes(2));
  });

  test('a reset starts the transcript over', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    api.readSessionEntries.mockResolvedValueOnce({ reset: true, entries: [message('assistant', [text('Rewritten')])], cursor: 7 });
    emit('projects', 'sessions');
    expect(await screen.findByText('Rewritten')).toBeInTheDocument();
    expect(screen.queryByText('Fix the bug in src/app.ts')).toBeNull();
  });

  test('another session starts over and reads its own', async () => {
    const view = mount();
    await screen.findByText('Fix the bug in src/app.ts');
    n += 100;
    api.readSessionTail.mockResolvedValueOnce({ entries: [message('user', [text('Other conversation')])], cursor: 3 });
    view.rerender(<ChatPanel sessionId="s2" onOpenTerminal={() => {}} />);
    expect(await screen.findByText('Other conversation')).toBeInTheDocument();
    expect(screen.queryByText('Fix the bug in src/app.ts')).toBeNull();
    expect(api.readSessionTail).toHaveBeenLastCalledWith('s2', 500);
  });

  test('loads earlier messages above the ones shown', async () => {
    api.readSessionTail.mockResolvedValue({ entries: [message('user', [text('Newest')])], cursor: 9, earlier: 25, before: 40 });
    api.readSessionBefore.mockResolvedValue({ entries: [message('user', [text('Oldest')])], earlier: 15, before: 20 });
    mount();
    await screen.findByText('Newest');
    expect(screen.getByText(/25 earlier messages are not shown here/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load 10 earlier messages' }));
    expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 40, 10);
    expect(await screen.findByText('Oldest')).toBeInTheDocument();
    const texts = [...document.querySelectorAll('.chat-user-text')].map((el) => el.textContent);
    expect(texts).toEqual(['Oldest', 'Newest']);
    expect(screen.getByText(/15 earlier messages are not shown here/)).toBeInTheDocument();
  });
});

describe('composer', () => {
  const field = () => screen.getByRole('textbox', { name: 'Message Claude' });

  test('Enter types the line, then presses Enter 80 ms later; Shift+Enter is a new line', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    vi.useFakeTimers();
    fireEvent.change(field(), { target: { value: 'hello' } });
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
    expect(api.sendInput).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(api.sendInput).toHaveBeenCalledTimes(1);
    expect(api.sendInput).toHaveBeenCalledWith('s1', 'hello');
    vi.advanceTimersByTime(79);
    expect(api.sendInput).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r');
    expect(field()).toHaveValue('');
  });

  test('Send is disabled with nothing written', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.change(field(), { target: { value: 'x' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  test('while the session works and nothing is written, Send is Stop (Escape)', async () => {
    session.activity = 'busy';
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    expect(screen.getByText(/Claude is working/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(api.sendInput).toHaveBeenCalledWith('s1', '\u001b');
    fireEvent.change(field(), { target: { value: 'more' } });
    expect(screen.queryByRole('button', { name: 'Stop' }) && screen.getAllByRole('button', { name: 'Stop' }).length).toBe(1);
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  test('waiting for an answer points to the terminal', async () => {
    session.activity = 'attention';
    const { onOpenTerminal } = mount();
    await screen.findByText('Fix the bug in src/app.ts');
    expect(screen.getByText('Claude is waiting for your answer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(onOpenTerminal).toHaveBeenCalled();
  });

  test('disabled when the session is not running', async () => {
    session.running = false;
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    expect(field()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });
});

describe('generative UI', () => {
  test('a show_ui call is a card with the view, Open in window and Source', async () => {
    mount();
    const card = await screen.findByTestId('chat-genui');
    expect(within(card).getByText('Release plan')).toBeInTheDocument();
    expect(within(card).getByTestId('genui-view')).toHaveTextContent(GEN_UI);
    // not folded into the tool group, and not a plain tool row
    expect(screen.queryByRole('button', { name: /show_ui/ })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Open in window' }));
    expect(openGenUiDialog).toHaveBeenCalledWith({ id: 'aB3dE6gH9j', title: 'Release plan', source: GEN_UI, sessionId: 's1' });
    expect(card.querySelector('.chat-genui-source')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Source' }));
    expect(card.querySelector('.chat-genui-source')).toHaveTextContent(GEN_UI);
  });

  test('an action of the view is sent to the session as a line', async () => {
    mount();
    await screen.findByTestId('chat-genui');
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'approve' }));
    expect(api.sendInput).toHaveBeenCalledWith('s1', 'Approve it');
    vi.advanceTimersByTime(80);
    expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r');
  });

  test('a call without a result yet shows a placeholder', async () => {
    api.readSessionTail.mockResolvedValue({ entries: [message('assistant', [call('g', 'mcp__axiboard__show_ui', { title: 'Soon', ui: GEN_UI })])], cursor: 1 });
    mount();
    const card = await screen.findByTestId('chat-genui');
    expect(within(card).getByText('Preparing the interface…')).toBeInTheDocument();
    expect(within(card).queryByTestId('genui-view')).toBeNull();
  });

  test('an error shows the error and the source, and no view', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [
        message('assistant', [call('g', 'mcp__axiboard__show_ui', { title: 'Broken', ui: GEN_UI })]),
        message('user', [result('g', 'Could not parse the UI: unexpected token', true)]),
      ],
      cursor: 2,
    });
    mount();
    const card = await screen.findByTestId('chat-genui');
    expect(within(card).getByRole('alert')).toHaveTextContent('Could not parse the UI: unexpected token');
    expect(card.querySelector('.chat-genui-source')).toHaveTextContent(GEN_UI);
    expect(within(card).queryByTestId('genui-view')).toBeNull();
  });

  test('an axiboard-ui link in a message opens the dialog, bare or as a markdown link', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [message('assistant', [text('See axiboard-ui://zZ9yY8xX7w and [the report](axiboard-ui://aB3dE6gH9j).')])],
      cursor: 1,
    });
    mount();
    fireEvent.click(await screen.findByRole('link', { name: 'axiboard-ui://zZ9yY8xX7w' }));
    expect(openGenUiDialog).toHaveBeenLastCalledWith({ id: 'zZ9yY8xX7w', sessionId: 's1' });
    fireEvent.click(screen.getByRole('link', { name: 'the report' }));
    expect(openGenUiDialog).toHaveBeenLastCalledWith({ id: 'aB3dE6gH9j', sessionId: 's1' });
  });
});

describe('links in a message', () => {
  test('a path in code opens in the editor, an address in the browser', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [message('assistant', [text('Edit `src/app.ts:12` and read [docs](https://example.com/x).')])],
      cursor: 1,
    });
    mount();
    fireEvent.click(await screen.findByText('src/app.ts:12'));
    await waitFor(() => expect(openFileInPanel).toHaveBeenCalledWith('s1', '/work/src/app.ts', { line: 12, column: undefined }));
    expect(api.resolveTerminalFiles).toHaveBeenCalledWith(['src/app.ts:12'], { cwd: '/work', projectRoot: null, folders: [] });
    fireEvent.click(screen.getByRole('link', { name: 'docs' }));
    expect(api.openExternal).toHaveBeenCalledWith('https://example.com/x');
  });

  test('a script in the markdown does not reach the page', async () => {
    api.readSessionTail.mockResolvedValue({
      entries: [message('assistant', [text('[x](javascript:alert(1)) <img src=x onerror=alert(1)>')])],
      cursor: 1,
    });
    mount();
    await screen.findByText(/x/);
    expect(document.querySelector('[onerror]')).toBeNull();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  });
});

describe('find (Ctrl+F)', () => {
  // The highlight registry and Highlight, which jsdom has not: what is marked is read back from them.
  class FakeHighlight {
    ranges: Range[];
    constructor(...ranges: Range[]) { this.ranges = ranges; }
    add(range: Range) { this.ranges.push(range); }
  }
  const highlights = new Map<string, FakeHighlight>();
  const marked = (name: string) => (highlights.get(name)?.ranges || []).map((r) => r.toString());
  const win = window as unknown as { CSS?: unknown; Highlight?: unknown };
  let savedCss: unknown;

  beforeEach(() => {
    highlights.clear();
    savedCss = win.CSS;
    Object.defineProperty(window, 'CSS', { value: { highlights }, configurable: true, writable: true });
    win.Highlight = FakeHighlight;
    // jsdom lays nothing out: the chat counts as on screen.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'CSS', { value: savedCss, configurable: true, writable: true });
    delete win.Highlight;
  });

  const bar = () => document.querySelector('.chat-find-bar') as HTMLElement;
  const field = () => within(bar()).getByRole('textbox', { name: 'Find in conversation' }) as HTMLInputElement;
  const count = () => bar().querySelector('.terminal-search-count')!.textContent;
  const openFind = (target: Element = document.body) => fireEvent.keyDown(target, { key: 'f', ctrlKey: true });
  const search = (value: string) => fireEvent.change(field(), { target: { value } });
  const option = (name: string) => within(bar()).getByRole('button', { name });

  test('Ctrl+F opens the bar, from the composer too; Escape closes it and takes the marks away', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    expect(bar().style.display).toBe('none');
    openFind(screen.getByRole('textbox', { name: /message/i }));
    expect(bar().style.display).toBe('flex');
    expect(document.activeElement).toBe(field());
    search('bug');
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(marked('chat-find-active')).toEqual(['bug']);
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(bar().style.display).toBe('none');
    expect(highlights.size).toBe(0);
  });

  test('Match Case, Match Whole Word and Use Regular Expression, each its own button', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    openFind();
    // "Fix the bug" and the summary's "We fixed things"
    search('fix');
    await waitFor(() => expect(count()).toBe('1 of 2'));
    fireEvent.click(option('Match Case'));
    expect(option('Match Case')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(marked('chat-find')).toEqual(['fix']);
    fireEvent.click(option('Match Case'));
    fireEvent.click(option('Match Whole Word'));
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(marked('chat-find')).toEqual(['Fix']);
    fireEvent.click(option('Match Whole Word'));
    fireEvent.click(option('Use Regular Expression'));
    search('fix(ed)? th');
    await waitFor(() => expect(marked('chat-find')).toEqual(['Fix th', 'fixed th']));
    expect(count()).toBe('1 of 2');
    search('fix(');
    await waitFor(() => expect(count()).toBe('Invalid'));
    expect(bar()).toHaveClass('is-invalid');
    expect(bar().querySelector('.terminal-search-count')!.getAttribute('title')).toMatch(/Unterminated group/);
  });

  test('a match in a folded tool inside a folded group is counted, and going to it opens both', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    const group = screen.getByRole('button', { name: /Read 1 file, edited 1 file, ran 1 command/i });
    expect(screen.queryByText('all green')).toBeNull();
    openFind();
    search('green');
    // Typing does not open blocks: the match is counted, none is current yet.
    await waitFor(() => expect(count()).toBe('1 found'));
    expect(group).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(field(), { key: 'Enter' });
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^Bash npm test/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('all green')).toBeInTheDocument();
    await waitFor(() => expect(marked('chat-find-active')).toEqual(['green']));
    // The thinking, folded too
    search('look');
    await waitFor(() => expect(count()).toBe('1 found'));
    fireEvent.click(within(bar()).getByRole('button', { name: 'Next Match' }));
    await waitFor(() => expect(screen.getByText('Let me look.')).toBeInTheDocument());
    await waitFor(() => expect(count()).toBe('1 of 1'));
    // A block the search opened closes with a click (the match stays the current one, folded),
    // and opens again when the search goes back to it.
    fireEvent.click(screen.getByRole('button', { name: 'Thinking' }));
    expect(screen.queryByText('Let me look.')).toBeNull();
    await waitFor(() => expect(marked('chat-find-active')).toEqual([]));
    expect(count()).toBe('1 of 1');
    fireEvent.keyDown(field(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByText('Let me look.')).toBeInTheDocument());
    await waitFor(() => expect(marked('chat-find-active')).toEqual(['look']));
  });

  test('a new message while the bar is open is searched, the current match stays', async () => {
    mount();
    await screen.findByText('Fix the bug in src/app.ts');
    openFind();
    search('bug');
    await waitFor(() => expect(count()).toBe('1 of 1'));
    api.readSessionEntries.mockResolvedValueOnce({ entries: [message('assistant', [text('Another bug found')])], cursor: 150 });
    emit('projects', 'sessions');
    await screen.findByText('Another bug found');
    await waitFor(() => expect(count()).toBe('1 of 2'));
    expect(marked('chat-find')).toEqual(['bug', 'bug']);
  });
});
