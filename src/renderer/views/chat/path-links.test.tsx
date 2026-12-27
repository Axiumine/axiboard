// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files a message's running text names (path-links.ts): which become links, and how often the computer is asked.
// Run: npx vitest run src/renderer/views/chat/path-links.test.tsx
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../transcript/text', () => ({ renderJsonlText: (text: string) => text }));
vi.mock('./session-source', () => ({ fileContextOf: (id: string) => ({ cwd: `/work/${id}`, projectRoot: null, folders: [] }) }));
const openFileRef = vi.hoisted(() => vi.fn());
vi.mock('./open-file', () => ({ openFileRef }));

import { ChatMarkdown } from './ChatMarkdown';
import { findPaths, linkPaths, textPaths } from './path-links';

const resolve = vi.fn((refs: string[]) => Promise.resolve(refs.map((ref) => (ref === 'Node.js' ? null : { filePath: `/work/${ref}` }))));

beforeEach(() => {
  Object.assign(window, { api: { resolveTerminalFiles: resolve } });
  resolve.mockClear();
  openFileRef.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('the paths of a text', () => {
  const html = '<p title="a > b.ts">See src/a.ts:3, &quot;b.md&quot; and <a href="x.ts">c.ts</a> <code>d.ts</code></p><pre><code>e.ts</code></pre>';

  test('are those of its running text: not of a tag, a link or code', () => {
    expect(textPaths(html)).toEqual(['src/a.ts:3', 'b.md']);
  });

  test('only the found ones become links, and the rest of the HTML stays', () => {
    expect(linkPaths(html, new Set())).toBe(html);
    const linked = linkPaths(html, new Set(['b.md']));
    expect(linked).toBe(html.replace('&quot;b.md&quot;', '&quot;<span class="chat-path" data-path="b.md">b.md</span>&quot;'));
  });
});

test('the computer is asked without the line, 32 at a time, once a minute, and a failed call finds nothing', async () => {
  vi.useFakeTimers();
  const context = { cwd: '/w', projectRoot: null, folders: [] };
  const many = Array.from({ length: 33 }, (_, i) => `f${i}.ts:1`);
  await findPaths(many, context);
  expect(resolve.mock.calls.map(([refs]) => refs.length)).toEqual([32, 1]);
  expect(resolve.mock.calls[1]?.[0]).toEqual(['f32.ts']);
  await findPaths(many, context);
  expect(resolve).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(60_000);
  resolve.mockImplementationOnce(() => Promise.reject(new Error('gone')));
  await findPaths(['f0.ts'], context);
  expect(resolve).toHaveBeenCalledTimes(3);
});

test('only the last answers are kept: a path asked about before many others is asked about again', async () => {
  const context = { cwd: '/many', projectRoot: null, folders: [] };
  await findPaths(
    Array.from({ length: 501 }, (_, i) => `g${i}.ts`),
    context,
  );
  resolve.mockClear();
  await findPaths(['g500.ts'], context);
  expect(resolve).not.toHaveBeenCalled();
  await findPaths(['g0.ts'], context);
  expect(resolve).toHaveBeenCalledTimes(1);
});

test('a path the computer finds is a link that opens it; a name that is no file stays text', async () => {
  render(<ChatMarkdown text={'<p>Open src/app.ts:12 with Node.js</p>'} sessionId="s1" />);
  const link = await waitFor(() => screen.getByText('src/app.ts:12'));
  await waitFor(() => expect(document.querySelectorAll('.chat-path')).toHaveLength(1));
  fireEvent.click(document.querySelector('.chat-path') ?? link, { clientX: 2, clientY: 3 });
  expect(openFileRef).toHaveBeenCalledWith('s1', 'src/app.ts:12', { x: 2, y: 3 });
});

test('drawn again, a chat asks nothing and has its links at once; without a session it asks nothing', async () => {
  render(<ChatMarkdown text={'<p>again.ts</p>'} sessionId="s2" />);
  await waitFor(() => expect(document.querySelector('.chat-path')).not.toBeNull());
  cleanup();
  resolve.mockClear();
  render(<ChatMarkdown text={'<p>again.ts</p>'} sessionId="s2" />);
  expect(document.querySelector('.chat-path')).not.toBeNull();
  cleanup();
  render(<ChatMarkdown text={'<p>other.ts</p>'} sessionId={null} />);
  expect(document.querySelector('.chat-path')).toBeNull();
  expect(resolve).not.toHaveBeenCalled();
});
