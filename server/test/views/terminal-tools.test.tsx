// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find, scrolling by keys and links in the live terminal of a session.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { ReactNode } from 'react';
import { EmbeddedTerminalRenderable, type Renderable } from '@opentui/core';
import { MouseButtons } from '@opentui/core/testing';
import { REFRESH_MS } from '../../src/views/terminal/find-line';
import { createOutputMarks } from '../../src/views/terminal/output-marks';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { useTerminalTools, type TerminalTools } from '../../src/views/terminal/terminal-tools';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const numbered = (from: number, count: number): string[] => Array.from({ length: count }, (_one, at) => `row ${from + at}`);
const HISTORY = ['first needle', ...numbered(0, 60), 'a needle here', ...numbered(60, 10), 'open https://a.example/docs and src/app.ts:3 now', 'last NEEDLE', 'prompt> '].join('\r\n');

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

function fake(output = HISTORY, resolve: unknown = (asked: string[]) => asked.map((one) => (one.startsWith('src/') ? { filePath: '/w/src/app.ts', line: 3 } : null))): FakeLink {
  const link: FakeLink = createFakeLink(
    {
      'fit-terminal': { cols: 100, rows: 24 },
      'attach-terminal': (id: unknown) => {
        link.emit('terminal-reset', id, output, 0, null);
        return { seq: 0 };
      },
      'terminal-input': true,
      // None of them waits for an answer.
      'get-session-states': [],
      'detach-terminal': true,
      'unfit-terminal': null,
      'set-viewing': true,
      'get-projects': [{ folder: '-w', projectPath: '/w', sessions: [{ sessionId: 's', projectPath: '/w' }] }],
      'get-project-tree': { projects: [] },
    },
    { computer: { 'resolve-terminal-files': resolve } },
  );
  return link;
}

interface Box extends Rendered {
  readonly link: FakeLink;
  readonly command: (id: string) => Promise<void>;
  /** What was sent to the program, without the reports of the focus and the mouse. */
  readonly sent: () => unknown[];
  readonly clickOn: (text: string, button?: 0 | 2) => Promise<void>;
}

async function box(link = fake()): Promise<Box> {
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(<SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} />, hosts, { width: 100, height: 24 });
  shown.add(screen);
  return {
    ...screen,
    link,
    command: (id) =>
      screen.run(() => {
        const found = hosts.stores.commands.offered
          .get()
          .flat()
          .find((one) => one.id === id);
        assert.ok(found, id);
        found.run();
      }),
    sent: () =>
      link
        .callsOf('terminal-input')
        .map(([, data]) => data)
        .filter((data) => typeof data === 'string' && !data.startsWith('\u001b[<') && data !== '\u001b[I' && data !== '\u001b[O'),
    clickOn: async (text, button = MouseButtons.LEFT) => {
      const rows = (await screen.frame()).split('\n');
      const y = rows.findIndex((row) => row.includes(text));
      assert.ok(y >= 0, text);
      await screen.run(() => screen.setup.mockMouse.click((rows[y] ?? '').indexOf(text) + 1, y, button));
    },
  };
}

test('find goes through the history with the words of the desktop', async () => {
  const screen = await box();
  await screen.command('terminal-find');
  assert.match(await screen.frame(), /Find in terminal/);
  // Nothing searched yet: there is no earlier search.
  await screen.press('up');
  await screen.type('needle');
  assert.match(await screen.frame(), /first needle[\s\S]*/);
  assert.match(await screen.frame(), /1 of 3/);
  await screen.press('return');
  assert.match(await screen.frame(), /2 of 3[\s\S]*a needle here/);
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /1 of 3/);
  await screen.press('alt+c');
  assert.match(await screen.frame(), /1 of 2[\s\S]*/);
  assert.match(await screen.frame(), /\[Aa\]/);
  await screen.click('[Aa]');
  await screen.press('alt+w', 'alt+w');
  await screen.press('pagedown', 'pageup');
  await screen.run(async () => {
    screen.link.emit('terminal-data', 'other', 'needle', 1);
    screen.link.emit('terminal-data', 's', '\r\none more needle', 1);
    await new Promise((resolve) => setTimeout(resolve, REFRESH_MS + 50));
  });
  assert.match(await screen.frame(), /1 of 4/);
  assert.deepEqual(screen.sent(), []);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /\d of \d/);
  // The search is remembered, and Up brings it back.
  await screen.command('terminal-find');
  await screen.press('down', 'up');
  assert.match(await screen.frame(), /needle/);
  await screen.press('down');
  assert.doesNotMatch(await screen.frame(), /\d of \d/);
  await screen.type('zzz');
  assert.match(await screen.frame(), /No results/);
  await screen.press('backspace', 'backspace', 'backspace', 'alt+r');
  await screen.type('(');
  assert.match(await screen.frame(), /Invalid/);
  await screen.press('escape');
});

test('what is selected with the mouse starts the find', async () => {
  const screen = await box();
  const rows = (await screen.frame()).split('\n');
  const y = rows.findIndex((row) => row.includes('last NEEDLE'));
  await screen.run(() => screen.setup.mockMouse.drag(5, y, 10, y));
  await screen.command('terminal-find');
  assert.match(await screen.frame(), /NEEDL[^\n]*\d of 3/);
  await screen.press('escape');
  // More than a line starts no search of its own.
  await screen.run(() => screen.setup.mockMouse.drag(5, y - 1, 10, y));
  await screen.command('terminal-find');
  assert.match(await screen.frame(), /NEEDL[^\n]*\d of 3/);
});

test('the history is scrolled by keys, and typing brings the live screen back', async () => {
  const screen = await box();
  await screen.command('scroll-page-up');
  assert.match(await screen.frame(), /History · line \d+ of \d+/);
  await screen.press('up', 'down', 'pageup', 'pagedown', 'home');
  assert.match(await screen.frame(), /first needle/);
  assert.deepEqual(screen.sent(), []);
  await screen.press('end');
  assert.doesNotMatch(await screen.frame(), /History ·/);
  await screen.command('scroll-top');
  await screen.press('/');
  assert.match(await screen.frame(), /Find in terminal/);
  await screen.press('pageup', 'escape');
  await screen.command('scroll-line-up');
  await screen.command('scroll-line-down');
  await screen.command('scroll-page-down');
  await screen.command('scroll-bottom');
  await screen.command('scroll-line-up');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /History ·/);
  await screen.command('scroll-line-up');
  await screen.press('ctrl+f', 'escape');
  await screen.command('scroll-top');
  await screen.type('x');
  assert.match(await screen.frame(), /prompt>/);
  assert.doesNotMatch(await screen.frame(), /History ·/);
  assert.deepEqual(screen.sent(), ['x']);
});

test('the links in sight are listed and opened with the keyboard', async () => {
  const screen = await box();
  await screen.command('terminal-links');
  const listed = await screen.frame();
  assert.match(listed, /Links on screen/);
  assert.match(listed, /https:\/\/a\.example\/docs/);
  assert.match(listed, /\/w\/src\/app\.ts:3/);
  await screen.press('return');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  assert.doesNotMatch(await screen.frame(), /Links on screen/);
  await screen.command('terminal-links');
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'files.session-file', target: { sessionId: 's', focusOn: { filePath: '/w/src/app.ts', panel: '1', line: '3' } } });
  await screen.command('terminal-find');
  await screen.command('terminal-links');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Links on screen/);
});

test('a name that fits several files asks which one, and a shown interface opens on its screen', async () => {
  const link = fake('see src/app.ts and axiboard-ui://AbCdE12345 ', [
    {
      choices: [
        { filePath: '/w/a/app.ts', label: 'a/app.ts' },
        { filePath: '/w/b/app.ts', column: 2, line: 1 },
      ],
    },
  ]);
  const screen = await box(link);
  await screen.command('terminal-links');
  assert.match(await screen.frame(), /2 files fit[\s\S]*Shown interface/);
  await screen.press('return');
  assert.match(await screen.frame(), /Open which file\?/);
  await screen.press('escape');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.command('terminal-links');
  await screen.press('return');
  await screen.press('down', 'return');
  assert.deepEqual(screen.place().target.focusOn, { filePath: '/w/b/app.ts', panel: '1', line: '1', column: '2' });
  await screen.command('terminal-links');
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'sessions.interface', target: { sessionId: 's', focusOn: { id: 'AbCdE12345' } } });
});

test('a click opens the link under the pointer, a selection or another button does not', async () => {
  const screen = await box();
  await screen.clickOn('row 69');
  await screen.clickOn('src/app.ts:3', MouseButtons.RIGHT);
  const rows = (await screen.frame()).split('\n');
  const y = rows.findIndex((row) => row.includes('https://a.example/docs'));
  await screen.run(() => screen.setup.mockMouse.drag(2, y, 30, y));
  assert.equal(screen.place().viewId, 'terminal.live');
  assert.doesNotMatch(await screen.frame(), /clipboard|cannot copy/);
  await screen.clickOn('https://a.example/docs');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  await screen.clickOn('src/app.ts:3');
  assert.equal(screen.place().viewId, 'files.session-file');
});

test('a file the computer does not find says so, as a computer that cannot be asked does', async () => {
  const link = fake('see src/gone.ts ', []);
  const screen = await box(link);
  await screen.clickOn('src/gone.ts');
  assert.match(await screen.frame(), /File unavailable: src\/gone\.ts/);
  link.answer('resolve-terminal-files', () => {
    throw new Error('not answering');
  });
  await screen.clickOn('src/gone.ts');
  assert.match(await screen.frame(), /not answering/);
});

test('with no terminal drawn yet there is nothing to search, scroll or open', async () => {
  let tools: TerminalTools | undefined;
  const marks = createOutputMarks();
  function Loose(): ReactNode {
    tools = useTerminalTools({ sessionId: 's', front: true, focused: true, terminal: () => null, marks, onCommand: () => {} });
    return <box flexDirection="column">{tools.bar}</box>;
  }
  const hosts = createHosts(fake(), 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(<Loose />, hosts);
  shown.add(screen);
  const run = (id: string) =>
    screen.run(() =>
      hosts.stores.commands.offered
        .get()
        .flat()
        .find((one) => one.id === id)
        ?.run(),
    );
  await run('scroll-line-up');
  await run('terminal-find');
  await screen.type('a');
  await screen.press('escape');
  await run('terminal-links');
  assert.match(await screen.frame(), /No link on screen\./);
  await screen.run(() => {
    tools?.taken();
    tools?.typed();
    tools?.press({ type: 'down', button: 0, x: 0, y: 0 });
    tools?.press({ type: 'up', button: 0, x: 0, y: 0 });
  });
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('the wheel back at the live screen gives the keys of the history back to the program', async () => {
  const screen = await box();
  await screen.command('scroll-page-up');
  const wheel = (direction: 'up' | 'down') => screen.run(() => screen.setup.mockMouse.scroll(10, 10, direction));
  await wheel('up');
  assert.match(await screen.frame(), /History · line \d+ of \d+/);
  for (let turn = 0; turn < 12; turn += 1) await wheel('down');
  assert.doesNotMatch(await screen.frame(), /History ·/);
  await screen.press('up');
  assert.deepEqual(screen.sent(), ['\u001b[A']);
});

test('a program that clears its history ends the keys of the history', async () => {
  const screen = await box();
  await screen.command('scroll-page-up');
  await screen.run(() => screen.link.emit('terminal-data', 's', '\u001b[3J\u001b[2J\u001b[Hanew', 1));
  assert.doesNotMatch(await screen.frame(), /History ·/);
  await screen.press('up');
  assert.deepEqual(screen.sent(), ['\u001b[A']);
});

test('a press in the terminal gives the program its keys: the find bar stays until it is pressed again', async () => {
  const screen = await box();
  await screen.command('terminal-find');
  await screen.type('needle');
  await screen.clickOn('row 10');
  await screen.type('x');
  await screen.press('return');
  assert.deepEqual(screen.sent(), ['x', '\r']);
  assert.match(await screen.frame(), /Find needle/);
  await screen.click('Find ');
  await screen.type('z');
  assert.match(await screen.frame(), /needlez/);
  assert.deepEqual(screen.sent(), ['x', '\r']);
});

test('a press in the terminal closes the list of links', async () => {
  const screen = await box();
  await screen.command('terminal-links');
  assert.match(await screen.frame(), /Links on screen/);
  await screen.clickOn('row 62');
  assert.doesNotMatch(await screen.frame(), /Links on screen/);
  await screen.press('return');
  assert.deepEqual(screen.sent(), ['\r']);
});

test('the buttons of the bar go to the next and the previous match and close it, as the desktop’s do', async () => {
  const screen = await box();
  await screen.command('terminal-find');
  await screen.type('needle');
  await screen.click('↓');
  assert.match(await screen.frame(), /2 of 3/);
  await screen.click('↑');
  assert.match(await screen.frame(), /1 of 3/);
  await screen.click('✕');
  assert.doesNotMatch(await screen.frame(), /\d of \d/);
});

test('while the history is on screen, [ and ] scroll a page, and the program gets neither', async () => {
  const screen = await box();
  await screen.command('scroll-page-up');
  const line = async (): Promise<number> => Number(/History · line (\d+)/.exec(await screen.frame())?.[1]);
  const first = await line();
  await screen.press('[');
  assert.ok((await line()) < first);
  await screen.press(']');
  assert.equal(await line(), first);
  assert.deepEqual(screen.sent(), []);
});

test('the find opens with the last search selected, so that typing replaces it', async () => {
  const screen = await box();
  await screen.command('terminal-find');
  await screen.type('needle');
  await screen.press('escape');
  await screen.command('terminal-find');
  await screen.type('row');
  assert.match(await screen.frame(), /Find row\s/);
  // Asked for again with the bar open, it is selected again.
  await screen.command('terminal-find');
  await screen.type('docs');
  assert.match(await screen.frame(), /Find docs\s/);
});

test('a match on the first row is in sight: the bar stands at the bottom meanwhile', async () => {
  const screen = await box();
  const rows = async (): Promise<string[]> => (await screen.frame()).split('\n');
  const barRow = async (): Promise<number> => (await rows()).findIndex((row) => row.includes(' Find '));
  await screen.command('terminal-find');
  assert.equal(await barRow(), 0);
  await screen.type('first');
  assert.match((await rows())[0] ?? '', /first needle/);
  assert.equal(await barRow(), 23);
  // Scrolled away from the first row, the bar is on top again.
  await screen.press('pagedown');
  assert.equal(await barRow(), 0);
});

const copyOf = (text: string): string => `\u001b]52;c;${Buffer.from(text).toString('base64')}\u0007`;

test('what a program copies goes to the clipboard, and it cannot read it', async (t) => {
  const screen = await box();
  const copied: string[] = [];
  t.mock.method(screen.setup.renderer, 'copyToClipboardOSC52', (text: string) => copied.push(text) > 0);
  await screen.run(() => screen.link.emit('terminal-data', 's', copyOf('h\u00e9llo'), 1));
  await screen.run(() => screen.link.emit('terminal-data', 's', '\u001b]52;c;?\u0007', 1));
  assert.deepEqual(copied, ['h\u00e9llo']);
  assert.deepEqual(screen.sent(), []);
});

test('a program that asks for modifyOtherKeys gets its capitals as capitals', async () => {
  const screen = await box();
  await screen.run(() => screen.link.emit('terminal-data', 's', '\u001b[>4;2m', 1));
  await screen.type('Hi!');
  await screen.press('shift+return');
  assert.deepEqual(screen.sent(), ['H', 'i', '!', '\u001b[27;2;13~']);
});

const terminalUnder = (root: Renderable): EmbeddedTerminalRenderable | undefined =>
  root instanceof EmbeddedTerminalRenderable
    ? root
    : root
        .getChildren()
        .map((child) => terminalUnder(child))
        .find(Boolean);

/** What the terminal marks, asked of its native side: OpenTUI tells only of what the mouse selected. */
function markedIn(screen: Box): string {
  const terminal = terminalUnder(screen.setup.renderer.root);
  assert.ok(terminal);
  const lib: unknown = Reflect.get(terminal, 'lib');
  const handle: unknown = Reflect.get(terminal, 'handle');
  assert.ok(typeof lib === 'object' && lib !== null && typeof handle === 'object' && handle !== null);
  const read: unknown = Reflect.get(lib, 'contextEmbeddedTerminalGetSelectedText');
  assert.ok(typeof read === 'function');
  const context: unknown = Reflect.get(handle, 'context');
  const bytes: unknown = Reflect.apply(read, lib, [context, handle]);
  assert.ok(bytes instanceof Uint8Array);
  return new TextDecoder().decode(bytes);
}

test('the find a word picked with the mouse starts keeps its match marked', async () => {
  const screen = await box();
  const rows = (await screen.frame()).split('\n');
  const y = rows.findIndex((row) => row.includes('last NEEDLE'));
  await screen.run(() => screen.setup.mockMouse.drag(5, y, 10, y));
  await screen.command('terminal-find');
  assert.match(markedIn(screen), /^needl/i);
});
