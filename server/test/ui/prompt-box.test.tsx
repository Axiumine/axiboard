// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLI's input box read from a real embedded terminal on screen, with its faint text and its cursor.
import type { BoxRenderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useEffect, useRef, useState } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { idNow, readPrompt, rekeyPrompt, useReadableTerminal } from '../../src/ui/prompt-box';
import { TerminalBox, terminalIn, type TerminalHandle } from '../../src/ui/terminal-box';
import { screenOf } from '../../src/ui/terminal-screen';
import { themeOf } from '../../src/ui/theme';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const RULE = '─'.repeat(40);
const boxed = (line: string): string => `\x1b[2J\x1b[H${RULE}\r\n${line}\r\n${RULE}`;
const nothing = (): void => undefined;

function Shown({ written, boxes, onBox }: Readonly<{ written: string; boxes: (box: BoxRenderable | null) => void; onBox: boolean }>) {
  const frame = useRef<BoxRenderable>(null);
  const handle = useRef<TerminalHandle>(null);
  useReadableTerminal('s1', () => terminalIn(frame.current));
  useEffect(() => {
    boxes(frame.current);
    handle.current?.write(written);
  }, [written, boxes]);
  return (
    <box ref={frame} flexDirection="column" height={onBox ? 8 : 7}>
      <TerminalBox handle={handle} focused={false} onInput={nothing} onResize={nothing} />
    </box>
  );
}

test('what is in the box is read, without its faint text, from the terminal of the session on screen', async () => {
  const link = createFakeLink();
  const theme = themeOf('axiboard');
  const held: { box: BoxRenderable | null } = { box: null };
  const keep = (box: BoxRenderable | null): void => {
    held.box = box;
  };
  function Boxes() {
    const [written, setWritten] = useState(boxed('❯ fix the \x1b[38;5;240mmap\x1b[0m\x1b[2m and a ghost\x1b[0m'));
    const [shown, setShown] = useState(2);
    useKeys(true, [
      { key: 'c', run: () => setWritten(boxed('❯ \x1b[7mT\x1b[0m\x1b[2mry "fix lint"\x1b[0m')) },
      { key: 'h', run: () => setWritten(`${'line\r\n'.repeat(20)}${RULE}\r\n❯ \x1b[1mbold\x1b[0m\r\n${RULE}`) },
      { key: 'x', run: () => setShown(shown - 1) },
    ]);
    return (
      <>
        {shown > 1 ? <Shown written={written} boxes={keep} onBox /> : null}
        {shown > 0 ? <Shown written={written} boxes={keep} onBox={false} /> : null}
      </>
    );
  }
  const screen = await renderInShell(<Boxes />, createHosts(link, 'x.y', {}), { width: 60, height: 20 });
  const read = (sessionId = 's1') => readPrompt(link, { sessionId, cli: 'claude' }, { renderer: screen.setup.renderer, colors: theme.terminal });
  await screen.settle();
  assert.deepEqual(read(), { text: 'fix the map', confident: true, reason: null, seen: true });
  assert.deepEqual(read('s2'), { text: '', confident: false, reason: 'The terminal is not open.', seen: false });
  // The cursor on the first letter of a grey text is not the user's.
  await screen.press('c');
  assert.equal(read().text, '');
  // Scrolled into its history, the live screen is still what is read, and stays scrolled.
  await screen.press('h');
  const terminal = terminalIn(held.box) ?? assert.fail('no terminal');
  const history = screenOf(terminal) ?? assert.fail('no history');
  history.scrollBy(-5);
  assert.equal(read().text, 'bold');
  assert.equal(history.position().offset, 5);
  // A terminal that keeps its native side another way cannot be read.
  const lib: unknown = Reflect.get(terminal, 'lib');
  Reflect.set(terminal, 'lib', null);
  assert.equal(read().reason, 'The terminal could not be read.');
  Reflect.set(terminal, 'lib', lib);
  // The first box leaves: the one that took the session keeps it. Then none is there.
  await screen.press('x');
  assert.equal(read().seen, true);
  await screen.press('x');
  assert.equal(read().seen, false);
  await screen.destroy();
});

test('a session that takes another id is found by what held the old one', () => {
  const link = createFakeLink();
  assert.equal(idNow(link, 'a'), 'a');
  rekeyPrompt(link, 'a', 'b');
  rekeyPrompt(link, 'b', 'c');
  assert.equal(idNow(link, 'a'), 'c');
  assert.equal(idNow(link, 'z'), 'z');
  // Back to an id it had, as when its CLI resumes it.
  rekeyPrompt(link, 'c', 'a');
  assert.deepEqual([idNow(link, 'a'), idNow(link, 'b'), idNow(link, 'c')], ['a', 'a', 'a']);
  rekeyPrompt(link, 'z', 'z');
  assert.equal(idNow(link, 'z'), 'z');
});
