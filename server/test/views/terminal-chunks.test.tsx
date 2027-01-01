// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The single changes of a proposed diff: told apart, kept or dropped, and answered.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ChunkPicker } from '../../src/views/terminal/chunk-picker';
import { chunksOf, composed } from '../../src/views/terminal/chunks';
import { createFakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';

const diffOf = (oldContent: string, newContent: string) => ({ sessionId: 's', diffId: 'd1', oldFilePath: '/w/a.ts', oldContent, newContent, tabName: 'a.ts' });
const DIFF = diffOf('one\ntwo\nthree\nfour\nfive\n', 'ONE\ntwo\nfour\nfive\nsix\n');
const taken = (oldContent: string, newContent: string, ...dropped: number[]): string => {
  const diff = diffOf(oldContent, newContent);
  return composed(diff, chunksOf(diff), new Set(dropped));
};

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

test('each run of changed lines is a change of its own, and the file is made of those taken', () => {
  assert.deepEqual(chunksOf(DIFF), [
    { at: 0, count: 1, removed: ['one'], added: ['ONE'] },
    { at: 2, count: 1, removed: ['three'], added: [] },
    { at: 5, count: 0, removed: [], added: ['six'] },
  ]);
  assert.equal(taken(DIFF.oldContent, DIFF.newContent), DIFF.newContent);
  assert.equal(taken(DIFF.oldContent, DIFF.newContent, 0), 'one\ntwo\nfour\nfive\nsix\n');
  assert.equal(taken(DIFF.oldContent, DIFF.newContent, 1, 2), 'ONE\ntwo\nthree\nfour\nfive\n');
  assert.equal(taken(DIFF.oldContent, DIFF.newContent, 0, 1, 2), DIFF.oldContent);
});

test('the newline at the end is that of the file the last line comes from', () => {
  assert.equal(taken('b\n', 'a\nb\n'), 'a\nb\n');
  assert.equal(taken('a\nb', 'a\nB\n'), 'a\nB\n');
  assert.equal(taken('a\nb', 'a\nB\n', 0), 'a\nb');
  assert.equal(taken('x\n', ''), '');
  assert.deepEqual(chunksOf(diffOf('same\n', 'same\n')), []);
});

test('a new file had nothing before: all of it is proposed, or none', () => {
  assert.equal(taken('', 'a\nb\n'), 'a\nb\n');
  assert.equal(taken('', 'a\nb\n', 0), '');
});

async function picker(diff = DIFF) {
  const link = createFakeLink({ 'mcp-diff-response': { ok: true }, 'mcp-diff-accept-edited': { ok: true } });
  const closed: string[] = [];
  const screen = await renderInShell(<ChunkPicker diff={diff} text={diff.newContent} focused close={() => closed.push('closed')} />, createHosts(link, 'terminal.live', { sessionId: 's' }), { width: 80, height: 24 });
  shown.add(screen);
  return { ...screen, link, closed };
}

test('the changes are kept or dropped with space, and Enter answers with the ones kept', async () => {
  const screen = await picker();
  assert.match(await screen.frame(), /Line 1: −1 \+1[\s\S]*Line 3: −1 \+0[\s\S]*Line 6: −0 \+1[\s\S]*- one[\s\S]*\+ ONE/);
  await screen.press('space');
  assert.match(await screen.frame(), /✗ Line 1/);
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('mcp-diff-accept-edited'), [['s', 'd1', 'one\ntwo\nfour\nfive\nsix\n']]);
  await screen.press('space', 'return');
  await screen.press('space', 'down', 'space');
  assert.match(await screen.frame(), /- three/);
  await screen.press('down', 'space');
  assert.match(await screen.frame(), /\+ six/);
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), [
    ['s', 'd1', 'accept'],
    ['s', 'd1', 'reject'],
  ]);
  await screen.press('escape');
  assert.equal(screen.closed.length, 4);
});

test('an answer that came too late or that fails says so', async () => {
  const screen = await picker();
  screen.link.answer('mcp-diff-response', { ok: false });
  await screen.press('return');
  assert.match(await screen.frame(), /Someone answered this change first\./);
  screen.link.answer('mcp-diff-response', () => {
    throw new Error('not answering');
  });
  await screen.press('return');
  assert.match(await screen.frame(), /not answering/);
});

test('with changes that cannot be told apart, nothing is answered here', async () => {
  const screen = await picker(diffOf('same\n', 'same\n'));
  assert.match(await screen.frame(), /The changes cannot be told apart here\./);
  await screen.press('space', 'return');
  assert.deepEqual(screen.link.calls, []);
});
