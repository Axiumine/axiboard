// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// In a box whose long lines go sideways, the words keep to the window's width.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { MarkdownText } from '../../src/ui/markdown-text';
import { Scroll } from '../../src/ui/scroll';
import { Prose } from '../../src/ui/sideways';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height: 24 });

const WORDS = 'Learn the intent before you judge: read the task and the plan, as a review without it can only check consistency END-WORDS.';
const CODE = `const line = '${'x'.repeat(100)}'; // CODE-END`;
const TABLE = '| first column heading | second column heading | third-END |\n|---|---|---|\n| a | b | c |';
const DOCUMENT = `- ${WORDS}\n\n${TABLE}\n\n\`\`\`\n${CODE}\n\`\`\`\n`;

/** The text with its line breaks and margins taken away: a sentence that wraps within the window reads whole. */
async function read(screen: Rendered): Promise<string> {
  // The width is measured after a layout, and what wraps is laid out again with it.
  await screen.settle();
  return (await screen.frame()).replaceAll(/\s+/g, ' ');
}

test('the words of a document wrap at the window, and its table and code go sideways', async () => {
  const screen = await draw(<MarkdownText content={DOCUMENT} focused />);
  assert.ok((await read(screen)).includes(WORDS));
  assert.doesNotMatch(await screen.frame(), /third-END|CODE-END/);
  await screen.press('right', 'right', 'right');
  assert.match(await screen.frame(), /third-END/);
  // A change of height keeps the place sideways.
  await screen.resize(40, 22);
  assert.doesNotMatch(await read(screen), /- Learn/);
  // At a new width it stands at the left edge again, and the words take the new width.
  await screen.resize(60, 22);
  const wider = await screen.frame();
  assert.match(wider, /^- Learn the intent/m);
  assert.ok((await read(screen)).includes(WORDS));
  await screen.resize(30, 22);
  assert.ok((await read(screen)).includes(WORDS));
  await screen.destroy();
});

test('beside a long line of code, a document within the box and plain words keep to the window too', async () => {
  const screen = await draw(
    <Scroll focused>
      <box flexDirection="column" flexShrink={0} paddingLeft={3}>
        <MarkdownText content={DOCUMENT} focused={false} inline />
        <Prose fg="#ffffff">{WORDS}</Prose>
      </box>
    </Scroll>,
  );
  assert.equal((await read(screen)).split(WORDS).length, 3);
  await screen.destroy();
});

test('where long lines wrap, or with no box around, words are drawn as they are', async () => {
  const wrapped = await draw(
    <Scroll focused wrap>
      <Prose fg="#ffffff">{WORDS}</Prose>
    </Scroll>,
  );
  assert.ok((await read(wrapped)).includes(WORDS));
  await wrapped.destroy();
  const bare = await draw(<Prose fg="#ffffff">{WORDS}</Prose>);
  assert.ok((await read(bare)).includes(WORDS));
  await bare.destroy();
});
