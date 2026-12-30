// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What shows text: diffs, files, Markdown and logs, the embedded terminal, copying, and a view that fails.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useRef, useState, type ReactNode } from 'react';
import { useCopy } from '../../src/ui/clipboard';
import { CodeText } from '../../src/ui/code-text';
import { DiffView } from '../../src/ui/diff-view';
import * as kit from '../../src/ui/kit';
import { LOG_LINES, LogText } from '../../src/ui/log-text';
import { MarkdownText } from '../../src/ui/markdown-text';
import { TerminalBox, type TerminalHandle } from '../../src/ui/terminal-box';
import { ViewBoundary } from '../../src/ui/view-boundary';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode, height = 12): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 60, height });

const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\ndiff --git a/pic.png b/pic.png\nBinary files a/pic.png and b/pic.png differ\n';

test('the kit gives a view what it draws with', () => {
  for (const name of ['act', 'useCopy', 'CodeText', 'DiffView', 'Form', 'List', 'LogText', 'MarkdownText', 'plainText', 'Scroll', 'Split', 'Message', 'State', 'Table', 'Tabs', 'TerminalBox', 'TextField', 'useTheme', 'colorOf'] as const) {
    assert.equal(typeof kit[name], 'function', name);
  }
});

test('a diff shows each file, what has no lines as it is, and nothing as such', async () => {
  const screen = await draw(<DiffView diff={DIFF} focused />);
  const frame = await screen.frame();
  assert.match(frame, /a\.ts[\s\S]*- const a = 1;[\s\S]*\+ const a = 2;[\s\S]*pic\.png[\s\S]*Binary files/);
  await screen.destroy();
  const unnamed = await draw(<DiffView diff={'@@ -1 +1 @@\n-x\n+y\n'} path="notes.unknown" view="split" focused={false} />);
  assert.match(await unnamed.frame(), /notes\.unknown/);
  await unnamed.destroy();
  const bare = await draw(<DiffView diff={'Binary files differ\n'} focused={false} />);
  assert.match(await bare.frame(), /Binary files differ/);
  await bare.destroy();
  const none = await draw(<DiffView diff="" focused />);
  assert.match(await none.frame(), /No changes/);
  await none.destroy();
});

test('a file shows with its line numbers, or without, and scrolls with the keys', async () => {
  const content = Array.from({ length: 40 }, (_, at) => `const v${at} = ${at};`).join('\n');
  const screen = await draw(<CodeText content={content} path="a.ts" focused />);
  assert.match(await screen.frame(), / 1 const v0 = 0;/);
  await screen.press('down', 'j');
  assert.doesNotMatch(await screen.frame(), /const v0 = 0;/);
  await screen.press('up', 'k');
  assert.match(await screen.frame(), /const v0 = 0;/);
  await screen.press('end');
  assert.match(await screen.frame(), /const v39 = 39;/);
  await screen.press('home', 'pagedown');
  assert.doesNotMatch(await screen.frame(), /const v0 = 0;/);
  await screen.press('pageup', 'shift+g', 'g');
  assert.match(await screen.frame(), /const v0 = 0;/);
  await screen.destroy();
  const plain = await draw(<CodeText content="just words" focused={false} lineNumbers={false} />);
  assert.match(await plain.frame(), /^just words/);
  await plain.destroy();
});

test('Markdown is drawn, in a box that scrolls or as part of another', async () => {
  const screen = await draw(<MarkdownText content={'# Title\n\nsome **bold** words'} focused />);
  assert.match(await screen.frame(), /Title[\s\S]*some bold words/);
  await screen.destroy();
  const inline = await draw(<MarkdownText content="inside" focused={false} inline />);
  assert.match(await inline.frame(), /inside/);
  await inline.destroy();
  const coming = await draw(<MarkdownText content="still writ" focused streaming />);
  assert.match(await coming.frame(), /still writ/);
  await coming.destroy();
});

test('a log follows its end, keeps the last lines and says when there is nothing', async () => {
  const long = Array.from({ length: LOG_LINES + 3 }, (_, at) => `line ${at}`).join('\n');
  const screen = await draw(<LogText text={long} focused />);
  assert.ok((await screen.frame()).includes(`line ${LOG_LINES + 2}`));
  await screen.press('g');
  assert.match(await screen.frame(), /… 3 earlier lines/);
  await screen.destroy();
  const short = await draw(<LogText text="one line" focused={false} />);
  assert.match(await short.frame(), /one line/);
  await short.destroy();
  const none = await draw(<LogText text="" focused />);
  assert.match(await none.frame(), /No output yet/);
  await none.destroy();
});

test('the embedded terminal shows what a program writes and gives back what is typed', async () => {
  const sent: [string, string][] = [];
  const sizes: [number, number][] = [];
  const state: { handle?: TerminalHandle | null; gone?: () => void } = {};
  function Probe(): ReactNode {
    const handle = useRef<TerminalHandle>(null);
    const [shown, setShown] = useState(true);
    state.gone = () => setShown(false);
    return (
      <box flexDirection="column" width="100%" height="100%">
        {shown ? (
          <TerminalBox
            handle={(made) => {
              handle.current = made;
              if (made) state.handle = made;
            }}
            focused
            onInput={(data, source) => sent.push([source, data])}
            onResize={(cols, rows) => sizes.push([cols, rows])}
          />
        ) : (
          <text>gone</text>
        )}
      </box>
    );
  }
  const screen = await draw(<Probe />, 8);
  await screen.run(() => state.handle?.write('hello from the program\x1b[6n'));
  assert.match(await screen.frame(), /hello from the program/);
  assert.ok(sent.some(([source]) => source === 'response'));
  sent.length = 0;
  await screen.run(() => state.handle?.replay('again\x1b[6n'));
  assert.doesNotMatch(await screen.frame(), /hello from/);
  assert.deepEqual(
    sent.filter(([source]) => source === 'response'),
    [],
  );
  await screen.type('ls');
  assert.equal(
    sent
      .filter(([source]) => source === 'input')
      .map(([, data]) => data)
      .join('')
      .replaceAll('\x1b[I', ''),
    'ls',
  );
  await screen.resize(40, 6);
  assert.deepEqual(sizes.at(-1), [40, 6]);
  const kept = state.handle;
  await screen.run(() => state.gone?.());
  kept?.write('late');
  kept?.replay('late');
  assert.match(await screen.frame(), /gone/);
  await screen.destroy();
});

test('copying asks the terminal and says how it went', async () => {
  const state: { copy?: (text: string) => boolean } = {};
  function Probe(): ReactNode {
    state.copy = useCopy();
    return <text>copy</text>;
  }
  const screen = await draw(<Probe />);
  const { renderer } = screen.setup;
  renderer.copyToClipboardOSC52 = () => true;
  await screen.run(() => state.copy?.('text'));
  // The terminal does not answer: what is said does not promise that the text arrived.
  assert.match(await screen.frame(), /Sent to the clipboard of your terminal/);
  renderer.copyToClipboardOSC52 = () => false;
  await screen.run(() => state.copy?.('text'));
  assert.match(await screen.frame(), /This terminal cannot copy/);
  await screen.destroy();
});

test('a view that fails says so in its place and can be tried again', async () => {
  let broken = true;
  function Fragile(): ReactNode {
    if (broken) throw new Error('no such row');
    return <text>all good</text>;
  }
  const screen = await draw(
    <ViewBoundary focused>
      <Fragile />
    </ViewBoundary>,
  );
  assert.match(await screen.frame(), /This view failed: no such row/);
  broken = false;
  await screen.press('r');
  assert.match(await screen.frame(), /all good/);
  await screen.destroy();
});
