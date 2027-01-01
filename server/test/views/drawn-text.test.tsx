// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What draws a diff, a log or a file takes out what would change the screen, and hides no line or part of one: every
// caller gives its text as it is.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { CodeText } from '../../src/ui/code-text';
import { DiffView } from '../../src/ui/diff-view';
import { LogText } from '../../src/ui/log-text';
import { MarkdownText } from '../../src/ui/markdown-text';
import { editableText, plainText, sourceText } from '../../src/ui/plain-text';
import { Detail } from '../../src/views/agents/detail';
import { PlainDetail } from '../../src/views/agents/read-page';
import { AllDiffs, type DiffFile } from '../../src/views/forges/all-diffs';
import { Conversation } from '../../src/views/forges/conversation';
import { ConflictText, type ConflictRow } from '../../src/views/forges/conflict-text';
import { LineRows } from '../../src/views/git/line-rows';
import { Body } from '../../src/views/sessions/chat-messages';
import { OverView } from '../../src/views/sessions/chat-over';
import { createFakeLink } from '../support/fake-link';
import { assertInOrder } from '../support/in-order';
import { createHosts, renderInShell } from '../support/render-view';

// A window's name opened on one line and ended three lines later, and a carriage return inside a line.
const LINES = ['first \u001b]0;', 'second run()', 'third \u0007 end', 'fourth()\r covered'];
const TEXT = `${LINES.join('\n')}\n`;

async function draw(t: TestContext, node: ReactNode): Promise<string> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 100, height: 30 });
  t.after(() => screen.destroy());
  const frame = await screen.frame();
  assert.ok(!frame.includes('\u001b') && !frame.includes('\u0007') && !frame.includes('\r'));
  return frame;
}

const everyLine = (frame: string): void => assertInOrder(frame, 'first', 'second run()', 'third', 'end', 'fourth()', 'covered');

test('a sequence takes out no line but its own, whatever reads the text', () => {
  assert.equal(plainText(LINES.slice(0, 3).join('\n')).split('\n').length, 3);
  assert.match(plainText(TEXT), /second run\(\)/);
  assert.equal(plainText('a\u001b]8;;http://x.example.test\nhidden\u001b\\b').split('\n').length, 2);
  assert.equal(sourceText('one\r\ntwo()\r three\u001b[31m!\u001b[0m'), 'one\ntwo() three!');
});

test('a joined emoji is drawn as its parts, and goes back to the computer joined', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  assert.equal(plainText(`a ${family} title`), 'a \u{1F468}\u{1F469}\u{1F467} title');
  assert.equal(sourceText(family), '\u{1F468}\u{1F469}\u{1F467}');
  assert.equal(editableText(`a ${family}\u0007 title`), `a ${family} title`);
  // A joiner that joins letters, as some scripts have it, stays.
  assert.equal(plainText('\u0915\u094D\u200D\u0937'), '\u0915\u094D\u200D\u0937');
});

test('a diff shows every line of the file', async (t) => {
  const added = LINES.map((line) => `+${line}`).join('\n');
  everyLine(await draw(t, <DiffView diff={`--- a/x.unknown\n+++ b/x.unknown\n@@ -0,0 +1,4 @@\n${added}\n`} focused />));
});

test('a name with a new line or an escape in it, as git quotes it, is drawn on its one line', async (t) => {
  const name = '"b/one\\012two\\033[31m.unknown"';
  assert.match(await draw(t, <DiffView diff={`--- ${name.replace('b/', 'a/')}\n+++ ${name}\n@@ -1 +1 @@\n-a\n+b\n`} focused />), /one two\.unknown/);
});

test('the name over a diff hides no part of itself behind a carriage return', async (t) => {
  assert.match(await draw(t, <DiffView diff={'--- "a/one\\rtwo.unknown"\n+++ "b/one\\rtwo.unknown"\n@@ -1 +1 @@\n-a\n+b\n'} focused />), /onetwo\.unknown/);
  const file: DiffFile = { path: 'one\r\ntwo.unknown', oldPath: 'one\r\ntwo.unknown', patch: '', insertions: 1, deletions: 0, note: 'Binary file', read: null };
  assert.match(await draw(t, <AllDiffs files={[file]} focused onText={() => undefined} />), /one two\.unknown {2}\+1/);
});

test('a Markdown document draws no sequence, whoever gives it', async (t) => {
  const frame = await draw(t, <MarkdownText content={TEXT} focused />);
  everyLine(frame);
  assert.doesNotMatch(frame, /\]0;/);
});

test('the lines of a diff under a review comment hide nothing', async (t) => {
  const body = '```diff\n+run()\r covered\n```';
  const frame = await draw(t, <Conversation entries={[{ key: 'a', row: { title: 'A comment' }, body }]} focused onOpen={() => undefined} />);
  assertInOrder(frame, '+run()', 'covered');
});

test('every difference of a request, on one page, shows every line', async (t) => {
  const added = LINES.map((line) => `+${line}`).join('\n');
  const patch = `@@ -0,0 +1,4 @@\n${added}\n`;
  const file: DiffFile = { path: 'x.unknown', oldPath: 'x.unknown', patch, insertions: 4, deletions: 0, note: '', read: null };
  everyLine(await draw(t, <AllDiffs files={[file]} focused onText={() => undefined} />));
});

test('a file shows every line', async (t) => {
  everyLine(await draw(t, <CodeText content={TEXT} focused />));
});

test('a log keeps every line, and a carriage return writes over its own', async (t) => {
  const frame = await draw(t, <LogText text={TEXT} focused />);
  assertInOrder(frame, 'first', 'second run()', 'end', 'covered');
  assert.doesNotMatch(frame, /fourth/);
});

test('the lines to pick for staging hide nothing', async (t) => {
  const rows = LINES.map((line, at) => ({ kind: 'line' as const, key: `k${at}`, hunk: 0, index: at, lineKind: 'add' as const, text: `+${line}` }));
  const none = (): void => undefined;
  everyLine(await draw(t, <LineRows rows={rows} picked={new Set()} focused selected={null} onSelect={none} mouse={{ press: none, over: none, release: none, menu: none }} />));
});

test('the sides of a conflict hide nothing', async (t) => {
  const block = { line: 1, before: [], ours: [...LINES], base: null, theirs: [], after: [] };
  const row: ConflictRow = { key: 'a', file: { path: 'a', messages: [], blocks: [block], resolve: 'blocks', editable: true }, blocks: [block] };
  everyLine(await draw(t, <ConflictText row={row} base="main" focused />));
});

test('the conversation and what is opened from it hide nothing', async (t) => {
  const none = (): void => undefined;
  const block = { key: 'b', tone: 'muted' as const, text: TEXT };
  everyLine(await draw(t, <Body block={block} selected={false} select={none} menu={none} picture={none} />));
  everyLine(await draw(t, <Body block={{ ...block, changes: true }} selected={false} select={none} menu={none} picture={none} />));
  everyLine(await draw(t, <OverView over={{ kind: 'text', title: 'A plan', text: TEXT }} sessionId="s1" focused show={none} />));
});

test('a text to read before a decision hides nothing', async (t) => {
  everyLine(await draw(t, <PlainDetail title="A file" text={TEXT} focused close={() => undefined} />));
  assertInOrder(await draw(t, <Detail title="Instructions" text={'run()\r covered'} focused />), 'run()', 'covered');
});
