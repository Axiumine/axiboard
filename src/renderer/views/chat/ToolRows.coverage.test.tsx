// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tool rows, the thinking row, the tool group, the fold hook and the state strip, each on its own (the Chat's own
// test drives them through a transcript): every kind of tool, every way a row folds, the search opening a block.
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ToolItem } from '../../../../shared/src/chat/chat-groups';
import type { ChatItem } from '../../../../shared/src/chat/transcript';

const { openFileRef } = vi.hoisted(() => ({ openFileRef: vi.fn<(...args: unknown[]) => void>() }));
vi.mock('./open-file', () => ({ openFileRef }));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { ChatFindContext, foldAttributes, useFold } from './fold';
import { elapsedLabel, StateStrip } from './StateStrip';
import { ThinkingRow, ToolGroup, ToolRow, toolDetailsText, toolName } from './ToolRows';
import { partly } from '../../../../testing/stand-in';

afterEach(() => {
  cleanup();
  openFileRef.mockReset();
});

const tool = (extra: Partial<ToolItem> & { name: string }): ToolItem => ({ kind: 'tool', id: 't1', summary: 'summary', ...extra });

describe('toolName', () => {
  test('shortens an MCP tool and keeps any other name', () => {
    expect(toolName('mcp__browser__screenshot')).toBe('screenshot');
    expect(toolName('mcp__a__b__c')).toBe('b__c');
    expect(toolName('mcp__alone')).toBe('mcp__alone');
    expect(toolName('Read')).toBe('Read');
  });
});

describe('toolDetailsText', () => {
  test('a command reads as a shell line, then its output', () => {
    expect(toolDetailsText(tool({ name: 'Bash', input: { command: 'ls' }, result: 'a\nb' }))).toBe('$ ls\na\nb');
  });

  test('an edit lists the changed lines and says how many more there are', () => {
    const many = Array.from({ length: 70 }, (_, i) => `line ${i}`).join('\n');
    const text = toolDetailsText(tool({ name: 'Write', input: { file_path: '/x', content: many }, result: 'ok' }));
    expect(text.split('\n')[0]).toBe('+  line 0');
    expect(text).toContain('10 more lines');
    expect(text).not.toContain('\nok');
  });

  test('a failed edit shows its error after the changed lines', () => {
    const text = toolDetailsText(tool({ name: 'Edit', input: { file_path: '/x', old_string: 'a', new_string: 'b' }, result: 'No match', error: true }));
    expect(text).toBe('-  a\n+  b\nNo match');
  });

  test('a read says how many lines it read, one line in the singular', () => {
    expect(toolDetailsText(tool({ name: 'Read', lines: 1, result: 'x' }))).toBe('Read 1 line');
    expect(toolDetailsText(tool({ name: 'Read', lines: 5, result: 'x' }))).toBe('Read 5 lines');
    expect(toolDetailsText(tool({ name: 'Read', lines: 5, result: 'boom', error: true }))).toBe('boom');
  });

  test('a tool without a result falls back to its summary, then to "No details"; images need no text', () => {
    expect(toolDetailsText(tool({ name: 'Task', summary: 'did it' }))).toBe('did it');
    expect(toolDetailsText(tool({ name: 'Task', summary: '' }))).toBe('No details');
    expect(toolDetailsText(tool({ name: 'Task', summary: 'shot', images: [{ uri: 'data:image/png;base64,AA==', mediaType: 'image/png' }] }))).toBe('');
    expect(toolDetailsText(tool({ name: 'Task', result: 'plain' }))).toBe('plain');
  });
});

describe('ToolRow', () => {
  test('folded by default: name, summary, chevron; a click opens the details', () => {
    render(<ToolRow tool={tool({ name: 'mcp__a__shot', summary: 'the page', result: 'fine' })} sessionId="s1" />);
    const row = screen.getByRole('button', { name: 'shot the page' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(row).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByText('▸')).toBeInTheDocument();
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('fine')).toBeInTheDocument();
    expect(screen.getByText('▾')).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.queryByText('fine')).toBeNull();
  });

  test('a running row spins and a failed one says so; both are named for the screen reader', () => {
    const { rerender } = render(<ToolRow tool={tool({ name: 'Bash', summary: 'npm test' })} running sessionId={null} inset />);
    expect(screen.getByRole('progressbar', { name: 'Running' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bash npm test, running' })).toHaveAttribute('aria-busy', 'true');
    expect(document.querySelector('.chat-tool')).toHaveClass('chat-inset');
    rerender(<ToolRow tool={tool({ name: 'Bash', summary: 'npm test', error: true })} sessionId={null} />);
    const row = screen.getByRole('button', { name: 'Bash npm test, failed' });
    expect(row).toHaveClass('chat-kind-error');
    expect(document.querySelector('.chat-tool')).not.toHaveClass('chat-inset');
  });

  test('a command shows its line and its output, an error output is marked', () => {
    render(<ToolRow tool={tool({ name: 'Bash', input: { command: 'npm test' }, result: 'FAIL', error: true })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('$ npm test')).toBeInTheDocument();
    expect(screen.getByText('FAIL')).toHaveClass('chat-error');
  });

  test('an edit shows added and removed lines, and how many more were cut', () => {
    const content = Array.from({ length: 62 }, (_, i) => `row ${i}`).join('\n');
    render(<ToolRow tool={tool({ name: 'Write', input: { file_path: '/p/x.ts', content } })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('+ row 0')).toHaveClass('chat-added');
    expect(screen.getByText('2 more lines')).toBeInTheDocument();
  });

  test('a removed line is marked as removed', () => {
    render(<ToolRow tool={tool({ name: 'Edit', input: { file_path: '/p/x.ts', old_string: 'old', new_string: 'new' }, result: 'edited' })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('- old')).toHaveClass('chat-removed');
    expect(screen.queryByText('edited')).toBeNull();
  });

  test('a read shows how many lines it read', () => {
    render(<ToolRow tool={tool({ name: 'Read', lines: 1, result: 'x' })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('Read 1 line')).toBeInTheDocument();
  });

  test('a read of several lines says "lines"; a failed read shows its error instead', () => {
    const { unmount } = render(<ToolRow tool={tool({ name: 'Read', lines: 12, result: 'x' })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('Read 12 lines')).toBeInTheDocument();
    unmount();
    render(<ToolRow tool={tool({ name: 'Read', lines: 12, result: 'No such file', error: true })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('No such file')).toHaveClass('chat-error');
    expect(screen.queryByText('Read 12 lines')).toBeNull();
  });

  test('screenshots in the result are tiles; with nothing else there is no "No details" line', () => {
    render(
      <ToolRow
        tool={tool({
          name: 'mcp__b__shot',
          images: [
            { uri: 'data:image/png;base64,AA==', mediaType: 'image/png' },
            { uri: 'data:image/png;base64,AB==', mediaType: 'image/png' },
          ],
        })}
        sessionId={null}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /shot/ }));
    expect(screen.getAllByRole('button', { name: 'Screenshot, opens full screen' })).toHaveLength(2);
    expect(screen.queryByText('No details')).toBeNull();
  });

  test('without a result the details say the summary or "No details"', () => {
    const { unmount } = render(<ToolRow tool={tool({ name: 'Task', summary: 'asked an agent' })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(document.querySelector('.chat-tool-details .chat-faint')).toHaveTextContent('asked an agent');
    unmount();
    render(<ToolRow tool={tool({ name: 'Task', summary: '' })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('No details')).toBeInTheDocument();
  });

  test('a file a tool names has an open button that asks for it where the click was', () => {
    render(<ToolRow tool={tool({ name: 'Read', input: { file_path: '/p/src/a.ts' }, result: 'x' })} sessionId="s1" />);
    fireEvent.click(screen.getByRole('button', { name: /Read/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Open a.ts' }), { clientX: 12, clientY: 34 });
    expect(openFileRef).toHaveBeenCalledWith('s1', '/p/src/a.ts', { x: 12, y: 34 });
  });

  test('no open button without a session, for a folder, or for a tool with no file', () => {
    const { unmount } = render(<ToolRow tool={tool({ name: 'Read', input: { file_path: '/p/src/a.ts' }, result: 'x' })} sessionId={null} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
    unmount();
    const folder = render(<ToolRow tool={tool({ name: 'Read', input: { file_path: '/p/src/' }, result: 'x' })} sessionId="s1" />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
    folder.unmount();
    render(<ToolRow tool={tool({ name: 'Bash', input: { command: 'ls' }, result: 'x' })} sessionId="s1" />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
  });
});

describe('ThinkingRow', () => {
  test('one faint line; the text shows when opened', () => {
    render(<ThinkingRow id="th1" text="Let me think" inset />);
    expect(document.querySelector('.chat-thinking')).toHaveClass('chat-inset');
    expect(screen.queryByText('Let me think')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Thinking/ }));
    expect(screen.getByText('Let me think')).toBeInTheDocument();
  });

  test('a row without an id carries no search attributes and is not inset', () => {
    render(<ThinkingRow text="x" />);
    expect(document.querySelector('.chat-thinking')).not.toHaveClass('chat-inset');
    expect(document.querySelector('[data-find-block]')).toBeNull();
  });
});

describe('ToolGroup', () => {
  const items: ChatItem[] = [
    { kind: 'thinking', id: 'th', text: 'hm' },
    { kind: 'tool', id: 'a', name: 'Read', summary: 'one' },
    { kind: 'tool', id: 'b', name: 'Bash', summary: 'two' },
  ];

  test('folded: the summary, and a spinner while the running group works', () => {
    render(<ToolGroup id="g" items={items} summary="Read 1 file" running active={false} busy sessionId="s1" />);
    expect(screen.getByText('Read 1 file')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Running' })).toBeInTheDocument();
    expect(screen.queryByText('one')).toBeNull();
  });

  test('a running group opens by itself while the session is active; only its last tool spins', () => {
    render(<ToolGroup id="g" items={items} summary="Ran" running active busy sessionId="s1" />);
    expect(screen.getByText('one')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Thinking/ })).toBeInTheDocument();
    const spinning = screen.getAllByRole('progressbar');
    expect(spinning).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Bash two, running' })).toContainElement(must(spinning[0]));
  });

  test('an item that is neither a tool nor thinking leaves an empty slot', () => {
    const other = [partly<ChatItem>({ kind: 'user', id: 'm', text: 'ignored' })];
    render(<ToolGroup id="g" items={other} summary="Odd" running={false} active busy sessionId="s1" />);
    fireEvent.click(screen.getByRole('button', { name: /Odd/ }));
    expect(document.querySelector('.chat-group-item')).toBeEmptyDOMElement();
  });

  test('a finished group stays folded; a click opens it and shows the thinking row', () => {
    render(<ToolGroup items={items} summary="Done" running={false} active busy={false} sessionId={null} />);
    fireEvent.click(screen.getByRole('button', { name: /Done/ }));
    expect(screen.getByRole('button', { name: /Thinking/ })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(document.querySelector('.chat-group')).not.toHaveAttribute('data-find-block');
  });
});

describe('useFold and foldAttributes', () => {
  test('the user toggles; the search opening a block (a later token) wins over the old choice', () => {
    let opened = new Map<string, number>();
    const wrapper = ({ children }: { children: React.ReactNode }) => <ChatFindContext.Provider value={opened}>{children}</ChatFindContext.Provider>;
    const { result, rerender } = renderHook(() => useFold('x'), { wrapper });
    expect(result.current[0]).toBe(false);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
    opened = new Map([['x', 1]]);
    rerender();
    expect(result.current[0]).toBe(true);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
    opened = new Map([['x', 2]]);
    rerender();
    expect(result.current[0]).toBe(true);
  });

  test('no id: the fallback decides, and a toggle still works', () => {
    const { result } = renderHook(() => useFold(undefined, true));
    expect(result.current[0]).toBe(true);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
  });

  test('the attributes of a block the search reads', () => {
    expect(foldAttributes('b1', true)).toEqual({ 'data-find-block': 'b1', 'data-find-open': 'true' });
    expect(foldAttributes(undefined, false)).toEqual({});
  });
});

describe('StateStrip', () => {
  test('elapsedLabel: seconds, minutes, hours, never negative', () => {
    expect(elapsedLabel(44_900)).toBe('44s');
    expect(elapsedLabel(-5)).toBe('0s');
    expect(elapsedLabel(185_000)).toBe('3m 5s');
    expect(elapsedLabel(3_900_000)).toBe('1h 5m');
  });

  test('waiting for an answer: the way to the terminal', () => {
    const onOpenTerminal = vi.fn();
    render(<StateStrip sessionId="s1" activity="attention" cli="Codex" stopShown={false} onStop={vi.fn()} onOpenTerminal={onOpenTerminal} />);
    expect(screen.getByText('Codex is waiting for your answer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(onOpenTerminal).toHaveBeenCalledOnce();
  });

  test('working: how long, and a Stop button unless the composer shows one', () => {
    const onStop = vi.fn();
    const { rerender } = render(<StateStrip sessionId="s1" activity="busy" cli="Claude" working="3m 5s" stopShown={false} onStop={onStop} onOpenTerminal={vi.fn()} />);
    expect(screen.getByText('Claude is working · 3m 5s')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();
    rerender(<StateStrip sessionId="s1" activity="busy" cli="Claude" stopShown onStop={onStop} onOpenTerminal={vi.fn()} />);
    expect(screen.getByText('Claude is working')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  test('idle: nothing', () => {
    const { container } = render(<StateStrip sessionId="s1" activity="idle" cli="Claude" stopShown={false} onStop={vi.fn()} onOpenTerminal={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
