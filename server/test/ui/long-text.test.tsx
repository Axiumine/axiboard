// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text others make long: only its rows on screen are drawn, as a <text> would draw them, its end is still what a yes
// waits to see, and what cannot be drawn whole says so.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState, type ReactNode } from 'react';
import { CodeText } from '../../src/ui/code-text';
import { isLong, LongWords, PlainWords } from '../../src/ui/long-text';
import { MarkdownText, tooMuchForMarkdown } from '../../src/ui/markdown-text';
import { SetInText } from '../../src/ui/read-text';
import { Scroll } from '../../src/ui/scroll';
import { Difference } from '../../src/views/agents/difference';
import { AllDiffs, type DiffFile } from '../../src/views/forges/all-diffs';
import { MarkdownPreview } from '../../src/views/files/preview/markdown-view';
import { linksIn } from '../../src/views/files/preview/markdown-links';
import { MessageText } from '../../src/views/git/message-text';
import { Body } from '../../src/views/sessions/chat-messages';
import { createFakeLink } from '../support/fake-link';
import { APART_MS, pass } from '../support/harness';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { wait } from '../views/support/pick';

const SIZE = { width: 60, height: 20 };

async function draw(t: TestContext, node: ReactNode): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), SIZE);
  t.after(() => screen.destroy());
  return screen;
}

const numbered = (count: number, word = 'line'): string => Array.from({ length: count }, (_, index) => `${word} ${index}`).join('\n');

/** Long lines of words, wide and joined characters, tabs, and empty ones, some set in. */
const MIXED = Array.from({ length: 1200 }, (_, index) => {
  const mark = ['', '  ', '+ ', '- '][index % 4] ?? '';
  const words = ['漢字', 'é', '\u{1F468}\u{1F469}', 'x'.repeat(index % 90), '\t', 'word-with-dashes'];
  return index % 13 === 0 ? '' : `${mark}${index} ${words.slice(index % 6).join(' ')} ${'more words '.repeat(index % 9)}`;
}).join('\n');

const inScroll = (node: ReactNode): ReactNode => (
  <Scroll focused wrap>
    {node}
  </Scroll>
);

/** What each place of a scroll shows. */
async function places(screen: Rendered): Promise<string[]> {
  const frames = [await screen.frame()];
  for (const key of ['pagedown', 'down', 'pagedown', 'end', 'up', 'pageup', 'home']) {
    await screen.press(key);
    frames.push(await screen.frame());
  }
  return frames;
}

/** A short set-in text draws a box for each line: the long one is to look the same. */
const lineByLine = (text: string): ReactNode => (
  <box flexDirection="column" flexShrink={0}>
    {text.split('\n').map((line, at) => {
      const indent = /^[ +-] /.test(line) ? line.slice(0, 2) : '';
      return (
        <box key={at} flexDirection="row" flexShrink={0}>
          <text flexShrink={0}>{indent}</text>
          <text flexGrow={1} flexShrink={1} flexBasis={0} wrapMode="word">
            {line.slice(indent.length) || ' '}
          </text>
        </box>
      );
    })}
  </box>
);

test('a long text is one of many lines or of many characters', () => {
  assert.equal(isLong(numbered(999)), false);
  assert.equal(isLong(numbered(1000)), true);
  assert.equal(isLong('x'.repeat(40_001)), true);
});

for (const wrap of ['word', 'char'] as const) {
  test(`a long text shows at every place what a <text> shows there, wrapped by ${wrap}`, async (t) => {
    const whole = await draw(
      t,
      inScroll(
        <text flexShrink={0} fg="#ffffff" wrapMode={wrap}>
          {MIXED}
        </text>,
      ),
    );
    const expected = await places(whole);
    const windowed = await draw(t, inScroll(<PlainWords text={MIXED} color="#ffffff" wrap={wrap} />));
    assert.deepEqual(await places(windowed), expected);
  });
}

test('the lines of a long text that are set in go on set in, as those of a short one', async (t) => {
  const expected = await places(await draw(t, inScroll(lineByLine(MIXED))));
  const windowed = await draw(t, inScroll(<SetInText text={MIXED} color="#ffffff" />));
  assert.deepEqual(await places(windowed), expected);
});

test('another width counts the rows again, and another text is drawn in place of the one before', async (t) => {
  let change: (text: string) => void = assert.fail;
  function Shown(): ReactNode {
    const [text, set] = useState(numbered(1500, 'first words that wrap when the window is narrow'));
    change = set;
    return inScroll(<PlainWords text={text} color="#ffffff" />);
  }
  const screen = await draw(t, <Shown />);
  await screen.resize(30, 20);
  await screen.press('end');
  assert.match(await screen.frame(), /1499/);
  await screen.run(() => change(numbered(2000, 'second')));
  await screen.press('end');
  assert.match(await screen.frame(), /second 1999/);
});

test('a long text that changes while it is read keeps its place, also once the window grew', async (t) => {
  let change: (text: string) => void = assert.fail;
  let again: () => void = () => undefined;
  function Shown(): ReactNode {
    const [text, set] = useState(numbered(1500));
    const [, draws] = useState(0);
    change = set;
    again = () => draws((count) => count + 1);
    return inScroll(<PlainWords text={text} color="#ffffff" />);
  }
  const screen = await draw(t, <Shown />);
  const top = async (): Promise<string | undefined> => /(?:line|anew) \d+/.exec(await screen.frame())?.[0];
  await screen.press('pagedown', 'pagedown');
  const place = await top();
  assert.match(place ?? '', /^line [1-9]\d/);
  await screen.run(() => change(`${numbered(1500)}\nmore`));
  assert.equal(await top(), place);
  // As many rows, other words: drawn anew.
  await screen.run(() => change(numbered(1501, 'anew')));
  const anew = place?.replace('line', 'anew');
  assert.equal(await top(), anew);
  await screen.resize(60, 30);
  await screen.run(() => again());
  assert.equal(await top(), anew);
});

test('only the first pictures of a document are drawn, and the others say so', async (t) => {
  const source = Array.from({ length: 22 }, (_, index) => `![p${index}](a.png)`).join('\n\n');
  const screen = await draw(t, <MarkdownPreview source={source} path="/w/a.md" about={{}} focused />);
  await screen.press('end');
  assert.match(await screen.frame(), /p21 \(not drawn: only the first 20/);
});

test('a long text under the window is not drawn until it is scrolled to', async (t) => {
  const screen = await draw(
    t,
    inScroll(
      <box flexDirection="column" flexShrink={0}>
        <text>{numbered(60, 'above')}</text>
        <LongWords text={numbered(1200, 'below')} color="#ffffff" bold />
      </box>,
    ),
  );
  assert.doesNotMatch(await screen.frame(), /below/);
  await screen.press('end');
  assert.match(await screen.frame(), /below 1199/);
});

test('a yes to a very long text is taken only once its end was on screen', async (t) => {
  const screen = await draw(t, <box />);
  const state: { answer?: Promise<boolean> } = {};
  await screen.run(() => {
    state.answer = screen.hosts.dialogs.dialogs.confirm({ title: 'Allow this?', text: numbered(150_000, 'echo'), yes: 'Allow', danger: true, allows: true });
  });
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /echo 0\b[\s\S]*There is more below/);
  await screen.press('y');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Read to the end first/);
  // It says what to do next, and is no error; the next key takes it away, as it stands over the end of the text.
  assert.equal(screen.hosts.dialogs.notice.get()?.kind, 'hint');
  await screen.press('end');
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /echo 149999/);
  await screen.press('y');
  pass(APART_MS);
  await screen.press('return');
  assert.equal(await state.answer, true);
});

test('a document with too much to draw as Markdown is shown as it is written, all of it', async (t) => {
  assert.equal(tooMuchForMarkdown(numbered(2000)), false);
  assert.equal(tooMuchForMarkdown(numbered(2001)), true);
  assert.equal(tooMuchForMarkdown('|a'.repeat(2001)), true);
  assert.equal(tooMuchForMarkdown('a'.repeat(100_001)), true);
  const items = `${'- item\n'.repeat(3000)}- last`;
  const screen = await draw(t, <MarkdownText content={items} focused />);
  assert.match(await screen.frame(), /Too long to draw as Markdown[\s\S]*- item/);
  await screen.press('end');
  assert.match(await screen.frame(), /- last/);
  const preview = await draw(t, <MarkdownPreview source={`# Top\n${items}`} path="/w/a.md" about={{}} focused />);
  assert.match(await preview.frame(), /Too long to draw as Markdown[\s\S]*# Top/);
});

test('a link is looked for a few labels deep, however many are nested', () => {
  const nested = (depth: number): string => (depth === 0 ? 'x' : `[${nested(depth - 1)}](u${depth})`);
  assert.deepEqual(
    linksIn(nested(8), new Map<string, string>()).map((link) => link.href),
    ['u8', 'u7', 'u6', 'u5'],
  );
});

test('a file of very many lines is shown as plain text, and a very long message or block is drawn', async (t) => {
  const code = await draw(t, <CodeText content={numbered(20_000, 'const')} path="a.ts" focused />);
  assert.match(await code.frame(), /20000 lines or more: shown as plain text[\s\S]*const 0/);
  const message = await draw(t, <MessageText text={numbered(1200, 'said')} markdown />);
  assert.match(await message.frame(), /said 0/);
  const block = { key: 'b', tone: 'text', text: numbered(1200, 'pasted') } as const;
  const chat = await draw(t, <Body block={block} selected={false} select={() => undefined} menu={() => undefined} picture={() => undefined} />);
  assert.match(await chat.frame(), /pasted 0/);
});

test('a difference that cannot be shown line by line shows both texts whole', async (t) => {
  const screen = await draw(t, <Difference path="a.md" before={numbered(2000, 'old')} after={numbered(2000, 'new')} focused onDiff={() => undefined} />);
  assert.match(await screen.frame(), /Too long to compare line by line[\s\S]*new 0/);
  await screen.press('end');
  assert.match(await screen.frame(), /old 1999/);
  const added = await draw(t, <Difference path="a.md" before="" after={numbered(6000, 'added')} focused onDiff={() => undefined} />);
  await added.press('end');
  assert.match(await added.frame(), /As it is now:/);
});

test('a very long file of a request is cut where its differences are shown on one page', async (t) => {
  const patch = `@@ -0,0 +1,6000 @@\n${numbered(6000, '+added')}\n`;
  const file: DiffFile = { path: 'x.unknown', oldPath: 'x.unknown', patch: '', insertions: 6000, deletions: 0, note: '', read: () => Promise.resolve({ patch, note: '' }) };
  const screen = await draw(t, <AllDiffs files={[file]} focused onText={() => undefined} />);
  await screen.press('return');
  await screen.run(() => wait(50));
  await screen.press('end');
  assert.match(await screen.frame(), /only its first 5000 lines are shown/);
});

test('a short text is bold where asked, and a set-in line with nothing after its mark keeps its row', async (t) => {
  const short = await draw(t, <PlainWords text="a few words" color="#ffffff" bold />);
  assert.match(await short.frame(), /a few words/);
  const bare = `${numbered(1100)}\n+ \nlast`;
  const long = await draw(t, inScroll(<LongWords text={bare} color="#ffffff" setIn />));
  await long.press('end');
  const rows = (await long.frame()).split('\n').map((row) => row.trim());
  const at = rows.findIndex((row) => row.startsWith('last'));
  assert.ok(at > 0, rows.join('\n'));
  assert.ok(rows[at - 1]?.startsWith('+'), rows.join('\n'));
});
