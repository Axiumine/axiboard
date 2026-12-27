// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find (Ctrl+F) in the Chat panel, against a mocked window.api.
import { marked } from 'marked';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Session = { cli: string; isShell: boolean; running: boolean; cwd?: string; activity: 'busy' | 'attention' | 'idle' };
let session: Session;
vi.mock('./session-source', () => ({
  useChatSession: () => session,
  sessionRuntime: () => 'claude',
  fileContextOf: () => ({ cwd: '/work', projectRoot: null, folders: [] }),
}));
// The message viewer's text path with the real marked and sanitizer (the page's registry is the window's here).
vi.mock('../transcript/text', async () => {
  const { sanitizeMarkdownHtml } = await import('../../ui/markdown-html');
  return { renderJsonlText: (text: string) => sanitizeMarkdownHtml(marked.parse(text, { async: false })) };
});
vi.mock('../../genui/GenUiView', () => ({
  GenUiView: ({ source, onSend }: { source: string; onSend?: (text: string) => void }) => (
    <div data-testid="genui-view">
      <pre>{source}</pre>
      <button type="button" onClick={() => onSend?.('Approve it')}>
        approve
      </button>
    </div>
  ),
}));
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: vi.fn() }));
vi.mock('../files/file-panel', () => ({ openFileInPanel: vi.fn() }));

import { ChatPanel } from './ChatPanel';
import { chatEventHub } from './chat-test-events';
import { instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { fakeApi, ids, message, text } from './chat-panel.scenarios';
import type { Api } from './chat-panel.scenarios';

let api: Api;

const hub = chatEventHub();
const { on, emit } = hub;

beforeEach(() => {
  ids.last = 0;
  hub.reset();
  session = { cli: 'Claude', isShell: false, running: true, cwd: '/work', activity: 'idle' };
  api = fakeApi(on);
  Object.assign(window, { api: api });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

const mount = () => render(<ChatPanel sessionId="s1" onOpenTerminal={vi.fn()} />);

describe('find (Ctrl+F)', () => {
  // The highlight registry and Highlight, which jsdom has not: what is marked is read back from them.
  class FakeHighlight {
    ranges: Range[];
    constructor(...ranges: Range[]) {
      this.ranges = ranges;
    }
    add(range: Range) {
      this.ranges.push(range);
    }
  }
  const highlights = new Map<string, FakeHighlight>();
  const marked = (name: string) => (highlights.get(name)?.ranges || []).map((r) => r.toString());
  const savedCss: unknown = Reflect.get(window, 'CSS');

  beforeEach(() => {
    highlights.clear();
    Object.defineProperty(window, 'CSS', { value: { highlights }, configurable: true, writable: true });
    Reflect.set(window, 'Highlight', FakeHighlight);
    // jsdom lays nothing out: the chat counts as on screen.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(partly<DOMRectList>({ length: 1 }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'CSS', { value: savedCss, configurable: true, writable: true });
    Reflect.deleteProperty(window, 'Highlight');
  });

  const bar = () => must(document.querySelector<HTMLElement>('.chat-find-bar'));
  const field = () => instance(within(bar()).getByRole('textbox', { name: 'Find in conversation' }), HTMLInputElement);
  const count = () => must(bar().querySelector('.terminal-search-count')).textContent;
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
    expect(must(bar().querySelector('.terminal-search-count')).getAttribute('title')).toMatch(/Unterminated group/);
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
