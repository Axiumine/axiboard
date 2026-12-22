// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small parts of the Chat one by one: the markdown's links, the generative UI card, the earlier-messages row, the
// plan card, the message rows, the image tiles and viewer, and the composer's keys and height.
// Run: npx vitest run src/renderer/views/chat/chat-parts.coverage.test.tsx
import { must, callsOf } from '../../../../testing/must';
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// The message viewer's text path: the test hands over the HTML it wants drawn.
vi.mock('../transcript/text', () => ({ renderJsonlText: (text: string) => text }));
const openGenUiDialog = vi.fn<(...args: unknown[]) => void>();
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: (...args: unknown[]) => openGenUiDialog(...args) }));
const openFileRef = vi.fn<(...args: unknown[]) => void>();
vi.mock('./open-file', () => ({ openFileRef: (...args: unknown[]) => openFileRef(...args) }));
vi.mock('../../genui/GenUiView', () => ({
  GenUiView: ({ source, onSend }: { source: string; onSend?: (text: string) => void }) => (
    <div data-testid="genui-view"><pre>{source}</pre>{onSend ? <button type="button" onClick={() => onSend('Approve it')}>approve</button> : <span>read only</span>}</div>
  ),
}));

import type { ChatImage, ChatItem } from '../../../../shared/src/chat/transcript';
import type { ToolItem } from '../../../../shared/src/chat/chat-groups';
import type { GenUiRef } from '../../../../shared/src/chat/genui';
import { ChatComposer } from './ChatComposer';
import { ChatMarkdown, chatHtml, onMarkdownClick } from './ChatMarkdown';
import { GenUiCard } from './GenUiCard';
import { ImageTiles, ImageViewer, ImageViewerContext, ResultImage } from './ImageTiles';
import { LoadEarlier } from './LoadEarlier';
import { AssistantMessage, CommandChip, CompactSummary, NoticeLine, TimeSeparator, UserBubble, summaryBody } from './MessageRows';
import { CopyButton } from './CopyButton';
import { PlanCard } from './PlanCard';
import { partly, unchecked } from '../../../../testing/stand-in';

type Api = Record<'openExternal' | 'writeClipboard' | 'sendInput' | 'getSetting' | 'onGlobalSettingsChanged', ReturnType<typeof vi.fn>>;
let api: Api;

beforeEach(() => {
  api = {
    openExternal: vi.fn(() => Promise.resolve()),
    writeClipboard: vi.fn(() => Promise.resolve()),
    sendInput: vi.fn(),
    // The composer reads the Attachments switch.
    getSetting: vi.fn(() => Promise.resolve(null)),
    onGlobalSettingsChanged: vi.fn(),
  };
  Object.assign(window, { api: api });
  openGenUiDialog.mockClear();
  openFileRef.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('ChatMarkdown', () => {
  test('chatHtml marks a code span that names a file, and leaves code blocks, other code and linked ids alone', () => {
    const html = chatHtml('<p><code>src/app.ts</code> <code>hello</code></p><pre><code>src/in-block.ts</code></pre><p>See axiboard-ui://aB3dE6gH9j</p><p><a href="axiboard-ui://aB3dE6gH9j">axiboard-ui://aB3dE6gH9j</a></p>');
    expect(html).toContain('<code class="chat-path" data-path="src/app.ts">src/app.ts</code>');
    expect(html).toContain('<code>hello</code>');
    expect(html).toContain('<pre><code>src/in-block.ts</code></pre></div>');
    expect(html).toContain('<p>See <a href="axiboard-ui://aB3dE6gH9j">axiboard-ui://aB3dE6gH9j</a></p>');
    // The link that was already one is not wrapped twice.
    expect(html).toContain('<p><a href="axiboard-ui://aB3dE6gH9j">axiboard-ui://aB3dE6gH9j</a></p>');
    expect(html.match(/<a /g)).toHaveLength(2);
  });

  test('a click on a generative UI link opens it, and one with no valid id does nothing', () => {
    render(<ChatMarkdown text={'<a href="axiboard-ui://aB3dE6gH9j">ui</a> <a href="axiboard-ui://short">bad</a>'} sessionId="s1" />);
    fireEvent.click(screen.getByText('ui'));
    expect(openGenUiDialog).toHaveBeenCalledWith({ id: 'aB3dE6gH9j', sessionId: 's1' });
    fireEvent.click(screen.getByText('bad'));
    expect(openGenUiDialog).toHaveBeenCalledTimes(1);
  });

  test('a web or mail link goes to the browser, a local one to the editor, a section and a link with no address to nothing', () => {
    render(<ChatMarkdown small text={'<a href="https://example.com/x">web</a><a href="mailto:a@b.c">mail</a><a href="src/a.ts:3">file</a><a href="#section">section</a><a>bare</a>'} sessionId="s1" />);
    expect(document.querySelector('.chat-markdown-small')).not.toBeNull();
    fireEvent.click(screen.getByText('web'), { clientX: 4, clientY: 5 });
    fireEvent.click(screen.getByText('mail'));
    expect(api.openExternal).toHaveBeenNthCalledWith(1, 'https://example.com/x');
    expect(api.openExternal).toHaveBeenNthCalledWith(2, 'mailto:a@b.c');
    fireEvent.click(screen.getByText('file'), { clientX: 7, clientY: 9 });
    expect(openFileRef).toHaveBeenCalledWith('s1', 'src/a.ts', { x: 7, y: 9 });
    openFileRef.mockClear();
    fireEvent.click(screen.getByText('section'));
    fireEvent.click(screen.getByText('bare'));
    expect(openFileRef).not.toHaveBeenCalled();
  });

  test('a local link with no session opens nothing', () => {
    render(<ChatMarkdown text={'<a href="src/a.ts">file</a>'} sessionId={null} />);
    fireEvent.click(screen.getByText('file'));
    expect(openFileRef).not.toHaveBeenCalled();
  });

  test('a click on a file code span opens the file, but not without a session or on other code', () => {
    const { unmount } = render(<ChatMarkdown text={'<code class="chat-path" data-path="src/a.ts">src/a.ts</code> <code>plain</code> text'} sessionId="s1" />);
    fireEvent.click(screen.getByText('src/a.ts'), { clientX: 1, clientY: 2 });
    expect(openFileRef).toHaveBeenCalledWith('s1', 'src/a.ts', { x: 1, y: 2 });
    openFileRef.mockClear();
    fireEvent.click(screen.getByText('plain'));
    fireEvent.click(screen.getByText(/text/));
    expect(openFileRef).not.toHaveBeenCalled();
    unmount();
    render(<ChatMarkdown text={'<code class="chat-path" data-path="src/a.ts">src/a.ts</code>'} sessionId={null} />);
    fireEvent.click(screen.getByText('src/a.ts'));
    expect(openFileRef).not.toHaveBeenCalled();
  });

  test('onMarkdownClick copes with an event that has no element target', () => {
    const preventDefault = vi.fn();
    onMarkdownClick(partly<React.MouseEvent<HTMLElement>>({ target: unchecked<EventTarget>(null), preventDefault, clientX: 0, clientY: 0 }), 's1');
    onMarkdownClick(partly<React.MouseEvent<HTMLElement>>({ target: unchecked<EventTarget>({}), preventDefault, clientX: 0, clientY: 0 }), 's1');
    expect(preventDefault).not.toHaveBeenCalled();
    expect(openFileRef).not.toHaveBeenCalled();
  });
});

describe('GenUiCard', () => {
  const ui = (extra: Partial<GenUiRef> = {}): GenUiRef => ({ title: 'Plan', source: 'root = Card()', id: 'aB3dE6gH9j', error: null, running: false, ...extra });

  test('draws the interface, opens it in a window and shows its source', () => {
    render(<GenUiCard ui={ui()} sessionId="s1" />);
    expect(screen.getByTestId('genui-view')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open in window' }));
    expect(openGenUiDialog).toHaveBeenCalledWith({ id: 'aB3dE6gH9j', title: 'Plan', source: 'root = Card()', sessionId: 's1' });
    const source = screen.getByRole('button', { name: 'Source' });
    expect(source).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(source);
    expect(source).toHaveAttribute('aria-expanded', 'true');
    expect(document.querySelector('.chat-genui-source')?.textContent).toBe('root = Card()');
  });

  test('an interface with no id opens by its source, and one with no session cannot send', () => {
    render(<GenUiCard ui={ui({ id: null })} sessionId={null} />);
    expect(screen.getByText('read only')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open in window' }));
    expect(openGenUiDialog).toHaveBeenCalledWith({ id: undefined, title: 'Plan', source: 'root = Card()', sessionId: null });
  });

  test('sends what the interface answers into the session', () => {
    vi.useFakeTimers();
    render(<GenUiCard ui={ui()} sessionId="s1" />);
    fireEvent.click(screen.getByText('approve'));
    act(() => { vi.advanceTimersByTime(100); });
    expect(callsOf(api.sendInput)).toEqual([['s1', 'Approve it'], ['s1', '\r']]);
  });

  test('a failed call shows its error and its source, and cannot be opened', () => {
    render(<GenUiCard ui={ui({ error: 'Parse error', id: null })} sessionId="s1" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Parse error');
    expect(screen.queryByTestId('genui-view')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open in window' })).toBeDisabled();
    expect(document.querySelector('.chat-genui-failed')).not.toBeNull();
    expect(document.querySelector('.chat-genui-source')).not.toBeNull();
  });

  test('a call still running says the interface is being prepared', () => {
    render(<GenUiCard ui={ui({ running: true, id: null })} sessionId="s1" />);
    expect(screen.getByText('Preparing the interface…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open in window' })).toBeDisabled();
  });
});

describe('LoadEarlier', () => {
  test('says it is loading', () => {
    render(<LoadEarlier earlier={30} loading onLoad={vi.fn()} />);
    expect(screen.getByText('Loading earlier messages…')).toBeInTheDocument();
  });

  test('is empty with nothing earlier', () => {
    const { container } = render(<LoadEarlier earlier={0} loading={false} onLoad={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  test('offers the first choice and the largest, and says how many are left', () => {
    const onLoad = vi.fn();
    render(<LoadEarlier earlier={35} loading={false} onLoad={onLoad} />);
    expect(screen.getByText('35 earlier messages are not shown here.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load 10 earlier messages' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load 35 earlier messages' }));
    expect(callsOf(onLoad)).toEqual([[10], [35]]);
  });

  test('offers one button when there is one choice, and the singular for one message', () => {
    render(<LoadEarlier earlier={1} loading={false} onLoad={vi.fn()} />);
    expect(screen.getByText('1 earlier message is not shown here.')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Load 1 earlier message' })).toBeInTheDocument();
  });
});

describe('PlanCard', () => {
  const tool = (extra: Partial<ToolItem> = {}): ToolItem => ({ kind: 'tool', id: 'p1', name: 'ExitPlanMode', summary: '', ...extra });
  const plan = { text: '# Ship it\n\nStep one', file: '/Users/someone/.claude/plans/ship.md', title: 'Ship it' };

  test('waits for approval, reads the plan here and opens its file', () => {
    render(<PlanCard tool={tool()} plan={plan} waiting sessionId="s1" />);
    expect(screen.getByText('Waiting for your approval')).toHaveClass('chat-plan-waiting');
    expect(screen.getByText('~/.claude/plans/ship.md')).toBeInTheDocument();
    expect(document.querySelector('.chat-plan-body')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Read here' }));
    expect(document.querySelector('.chat-plan-body')?.textContent).toContain('Step one');
    expect(screen.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Open plan' }), { clientX: 3, clientY: 4 });
    expect(openFileRef).toHaveBeenCalledWith('s1', '/Users/someone/.claude/plans/ship.md', { x: 3, y: 4 });
    expect(screen.getByRole('button', { name: 'Copy text' })).toBeInTheDocument();
  });

  test('a plan that was refused says so, and an approved one says that', () => {
    const { unmount } = render(<PlanCard tool={tool({ result: 'no', error: true })} plan={plan} waiting={false} sessionId="s1" />);
    expect(screen.getByText('Not approved')).toHaveClass('chat-plan-rejected');
    unmount();
    render(<PlanCard tool={tool({ result: 'ok' })} plan={plan} waiting={false} sessionId="s1" />);
    expect(screen.getByText('Approved')).toHaveClass('chat-plan-approved');
  });

  test('with no answer and no wait there is no status', () => {
    render(<PlanCard tool={tool()} plan={plan} waiting={false} sessionId="s1" />);
    expect(document.querySelector('.chat-plan-status')).toBeNull();
  });

  test('a plan with no text has no reading or copy button, and one with no file has no path or Open plan', () => {
    const { unmount } = render(<PlanCard tool={tool()} plan={{ text: '', file: '/home/me/plans/a.md', title: 'a' }} waiting={false} sessionId="s1" />);
    expect(screen.queryByRole('button', { name: 'Read here' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy text' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open plan' })).toBeInTheDocument();
    expect(document.querySelector('[data-find-block]')).toBeNull();
    unmount();
    render(<PlanCard tool={tool()} plan={{ text: 'Only text', file: null, title: 'Only text' }} waiting={false} sessionId="s1" />);
    expect(document.querySelector('.chat-plan-file')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open plan' })).toBeNull();
    expect(document.querySelector('[data-find-block]')).toHaveAttribute('data-find-block', 'p1');
  });

  test('a session that is not known cannot open the file', () => {
    render(<PlanCard tool={tool()} plan={plan} waiting={false} sessionId={null} />);
    expect(screen.queryByRole('button', { name: 'Open plan' })).toBeNull();
  });
});

describe('message rows', () => {
  const images: ChatImage[] = [{ uri: 'data:image/png;base64,AA', mediaType: 'image/png' }];

  test('the copy button says Copied for a moment, and a failed copy changes nothing', async () => {
    vi.useFakeTimers();
    render(<CopyButton text="hello" />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy text' })); await Promise.resolve(); });
    expect(api.writeClipboard).toHaveBeenCalledWith('hello');
    expect(screen.getByRole('button', { name: 'Copied' })).toHaveTextContent('Copied');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.getByRole('button', { name: 'Copy text' })).toHaveTextContent('Copy');
    api.writeClipboard.mockRejectedValue(new Error('no clipboard'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy text' })); await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'Copy text' })).toBeInTheDocument();
  });

  test('the copy button stops its timer when it leaves', async () => {
    vi.useFakeTimers();
    const { unmount } = render(<CopyButton text="hello" />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy text' })); await Promise.resolve(); });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('a user bubble with images and no text has no text and no copy button', () => {
    const item = { kind: 'user', id: 'u1', text: '', images } as Extract<ChatItem, { kind: 'user' }>;
    const { container } = render(<UserBubble item={item} />);
    expect(container.querySelector('.chat-tile')).not.toBeNull();
    expect(container.querySelector('.chat-user-text')).toBeNull();
    expect(container.querySelector('.chat-copy')).toBeNull();
  });

  test('a user bubble with text and no images has the text and a copy button', () => {
    const { container } = render(<UserBubble item={{ kind: 'user', id: 'u1', text: 'Hi there' }} />);
    expect(container.querySelector('.chat-tile')).toBeNull();
    expect(container.querySelector('.chat-user-text')?.textContent).toBe('Hi there');
    expect(container.querySelector('.chat-copy')).not.toBeNull();
  });

  test('an assistant message with images only, and one with text only', () => {
    const { container, unmount } = render(<AssistantMessage item={{ kind: 'assistant', id: 'a1', text: '', images }} sessionId="s1" />);
    expect(container.querySelector('.chat-tile')).not.toBeNull();
    expect(container.querySelector('.chat-markdown')).toBeNull();
    expect(container.querySelector('.chat-copy')).toBeNull();
    unmount();
    const text = render(<AssistantMessage item={{ kind: 'assistant', id: 'a1', text: '<p>Done</p>' }} sessionId="s1" />);
    expect(text.container.querySelector('.chat-tile')).toBeNull();
    expect(text.container.querySelector('.chat-markdown')?.textContent).toBe('Done');
    expect(text.container.querySelector('.chat-copy')).not.toBeNull();
  });

  test('a command chip shows its output when there is one', () => {
    const { container, unmount } = render(<CommandChip item={{ kind: 'command', id: 'c1', text: '/compact', output: 'Compacted' }} />);
    expect(container.querySelector('.chat-command-output')?.textContent).toBe('Compacted');
    unmount();
    const bare = render(<CommandChip item={{ kind: 'command', id: 'c1', text: '/clear' }} />);
    expect(bare.container.querySelector('.chat-command-output')).toBeNull();
  });

  test('summaryBody drops the preamble, and keeps the text when nothing else is left', () => {
    expect(summaryBody('This session is being continued from a previous conversation that ran out.\nSummary:\nWe did it.')).toBe('We did it.');
    const preambleOnly = 'This session is being continued from a previous conversation.\n\n';
    expect(summaryBody(preambleOnly)).toBe(preambleOnly);
  });

  test('a compaction summary opens to markdown and folds back', () => {
    render(<CompactSummary item={{ kind: 'compact', id: 'k1', text: 'Summary:\n<p>All good</p>' }} sessionId="s1" />);
    expect(document.querySelector('.chat-summary-text')?.textContent).toBe('<p>All good</p>');
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(document.querySelector('.chat-markdown-small')?.textContent).toBe('All good');
    fireEvent.click(screen.getByRole('button', { name: 'Less' }));
    expect(document.querySelector('.chat-summary-text')).not.toBeNull();
  });

  test('a notice is one line, or opens to its detail', () => {
    const { container, unmount } = render(<NoticeLine item={{ kind: 'notice', id: 'n1', text: 'Task ended' }} sessionId="s1" />);
    expect(container.querySelector('button.chat-notice-line')).toBeNull();
    expect(container.querySelector('span.chat-notice-line')?.textContent).toBe('Task ended');
    unmount();
    render(<NoticeLine item={{ kind: 'notice', id: 'n2', text: 'Task ended', detail: '<p>Report</p>' }} sessionId="s1" />);
    const line = screen.getByRole('button', { name: 'Task ended' });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('.chat-notice-detail')).toBeNull();
    fireEvent.click(line);
    expect(document.querySelector('.chat-notice-detail [data-find-content], .chat-notice-detail')?.textContent).toContain('Report');
    expect(line).toHaveAttribute('aria-expanded', 'true');
  });

  test('a time separator is a separator', () => {
    render(<TimeSeparator label="Today, 09:12" />);
    expect(screen.getByRole('separator')).toHaveTextContent('Today, 09:12');
  });
});

describe('images', () => {
  const pics = (n: number): ChatImage[] => Array.from({ length: n }, (_, i) => ({ uri: `data:image/png;base64,${i}`, mediaType: 'image/png' }));

  test('no images draw nothing', () => {
    const { container } = render(<ImageTiles images={[]} />);
    expect(container.firstChild).toBeNull();
  });

  test('one picture is a single tile, and a click with no viewer around does nothing', () => {
    const { container } = render(<ImageTiles images={pics(1)} />);
    expect(container.querySelector('.chat-tiles-single')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Image 1 of 1, opens full screen' }));
  });

  test('six pictures show four tiles with the rest on the fourth, and a tile opens the viewer at its picture', () => {
    const open = vi.fn();
    const images = pics(6);
    render(<ImageViewerContext.Provider value={open}><ImageTiles images={images} /></ImageViewerContext.Provider>);
    expect(screen.getAllByRole('button')).toHaveLength(4);
    expect(screen.getByRole('button', { name: '3 more images' })).toHaveTextContent('+3');
    fireEvent.click(screen.getByRole('button', { name: 'Image 2 of 6, opens full screen' }));
    expect(open).toHaveBeenCalledWith(images, 1);
  });

  test('four pictures have no "more" on the fourth', () => {
    render(<ImageTiles images={pics(4)} />);
    expect(screen.getByRole('button', { name: 'Image 4 of 4, opens full screen' })).toBeInTheDocument();
    expect(document.querySelector('.chat-tile-more')).toBeNull();
  });

  test('a result image opens the viewer, or nothing without one', () => {
    const open = vi.fn();
    const images = pics(2);
    const { unmount } = render(<ImageViewerContext.Provider value={open}><ResultImage images={images} index={1} /></ImageViewerContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Screenshot, opens full screen' }));
    expect(open).toHaveBeenCalledWith(images, 1);
    unmount();
    render(<ResultImage images={images} index={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Screenshot, opens full screen' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  test('the viewer takes the focus, steps with the arrows around the ends, and closes on Escape or a click outside the picture', () => {
    const onIndex = vi.fn();
    const onClose = vi.fn();
    render(<ImageViewer images={pics(3)} index={0} onIndex={onIndex} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Image' });
    expect(dialog).toHaveFocus();
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    fireEvent.keyDown(dialog, { key: 'a' });
    expect(callsOf(onIndex)).toEqual([[1], [2]]);
    fireEvent.click(must(dialog.querySelector<HTMLElement>('img')));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('a viewer of one picture has no count and no arrows, and a missing picture draws nothing', () => {
    const onIndex = vi.fn();
    const { container, rerender } = render(<ImageViewer images={pics(1)} index={0} onIndex={onIndex} onClose={vi.fn()} />);
    expect(container.querySelector('.chat-viewer-count')).toBeNull();
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(onIndex).not.toHaveBeenCalled();
    rerender(<ImageViewer images={pics(1)} index={4} onIndex={onIndex} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('ChatComposer', () => {
  const composer = (extra: Partial<React.ComponentProps<typeof ChatComposer>> = {}) => render(
    <ChatComposer sessionId="s1" cli="Claude" running activity="idle" onOpenTerminal={vi.fn()} {...extra} />,
  );
  const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Claude' });

  test('Enter sends the text and its Enter, Shift+Enter and an input method composing do not', () => {
    vi.useFakeTimers();
    composer();
    fireEvent.change(field(), { target: { value: 'hello  \n' } });
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(field(), { key: 'a' });
    expect(api.sendInput).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: 'Enter' });
    act(() => { vi.advanceTimersByTime(100); });
    expect(callsOf(api.sendInput)).toEqual([['s1', 'hello'], ['s1', '\r']]);
    expect(field().value).toBe('');
  });

  test('Enter on an empty field, or one that is not running, sends nothing', () => {
    const { unmount } = composer();
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    unmount();
    composer({ running: false });
    expect(field()).toBeDisabled();
    expect(field()).toHaveAttribute('placeholder', 'Claude is not running');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(api.sendInput).not.toHaveBeenCalled();
  });

  test('the Send button sends what is written', () => {
    vi.useFakeTimers();
    composer();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.change(field(), { target: { value: 'go' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    act(() => { vi.advanceTimersByTime(100); });
    expect(must(callsOf(api.sendInput)[0])).toEqual(['s1', 'go']);
  });

  test('while it works and nothing is written Send is Stop, and Stop presses Escape', () => {
    composer({ activity: 'busy', working: '5s' });
    expect(screen.getByText('Claude is working · 5s')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(api.sendInput).toHaveBeenCalledWith('s1', '\u001b');
    fireEvent.change(field(), { target: { value: 'wait' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    // With text written the strip has its own Stop.
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(api.sendInput).toHaveBeenCalledTimes(2);
  });

  test('a session that waits for an answer points to the terminal', () => {
    const onOpenTerminal = vi.fn();
    composer({ activity: 'attention', onOpenTerminal });
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
  });

  test('a session that is not running shows no activity', () => {
    composer({ running: false, activity: 'busy' });
    expect(document.querySelector('.chat-strip')).toBeNull();
  });

  test('the field grows with its text up to a height, and scrolls beyond it', () => {
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get');
    try {
      scrollHeight.mockReturnValue(80);
      composer();
      fireEvent.change(field(), { target: { value: 'two\nlines' } });
      expect(field().style.height).toBe('80px');
      expect(field().style.overflowY).toBe('hidden');
      scrollHeight.mockReturnValue(500);
      fireEvent.change(field(), { target: { value: 'many\nmany\nlines' } });
      expect(field().style.height).toBe('200px');
      expect(field().style.overflowY).toBe('auto');
    } finally {
      scrollHeight.mockRestore();
    }
  });
});
