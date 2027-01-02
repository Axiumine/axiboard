// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A second window that asks to be let in: it shows over any page and takes no key, and the box opened by hand starts on
// Refuse and takes a yes only after a moment.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState } from 'react';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition } from '../../src/ui/contract';
import { useKeys } from '../../src/ui/hooks';
import { TextField } from '../../src/ui/text-field';
import { askInto } from '../../src/ui/window-ask';
import { createDemoLink } from '../support/demo-data';
import { APART_MS, draw, pass } from '../support/harness';
import { pressKey } from '../support/keys';
import { wait } from '../views/support/pick';

const ran: string[] = [];

function Page() {
  useKeys(
    true,
    ['y', 'n', 'return'].map((key) => ({ key, run: () => ran.push(key) })),
  );
  return <text>the page</text>;
}

const OPEN = /Let a second window in\?/;

/** The shell on a page that takes the keys a yes would be typed with, and a window that asks. */
async function shell(context: TestContext) {
  ran.length = 0;
  const views: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: Page }];
  const app = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={app} quit={() => undefined} />, { width: 120, height: 30 });
  context.after(() => screen.destroy());
  await screen.press('tab');
  const answers: boolean[] = [];
  let withdraw = (): void => assert.fail('nothing asks');
  const ask = (code: string) =>
    screen.run(() => {
      withdraw = askInto(app.windows)({ code, answer: (yes) => answers.push(yes) });
    });
  return {
    app,
    screen,
    answers,
    ask,
    gone: () => screen.run(() => withdraw()),
    open: () => screen.press('ctrl+]', ';'),
    settle: () => screen.run(() => wait(1100)),
  };
}

test('it shows over the page and takes no key: its command opens it, on Refuse', async (context) => {
  const { screen, answers, ask, open } = await shell(context);
  await ask('K7QF');
  const shown = await screen.frame();
  assert.match(shown, /A window asks to come in/);
  assert.match(shown, /Its code: K7QF/);
  assert.match(shown, /ctrl\+\] ; \(or a click\) to answer/);
  await screen.press('y', 'n', 'return');
  assert.deepEqual([ran, answers], [['y', 'n', 'return'], []]);
  await open();
  assert.match(await screen.frame(), OPEN);
  assert.match(await screen.frame(), /with the code K7QF/);
  // A yes is not taken at once, by a key or by a click.
  await screen.press('y');
  await screen.click('[  Let it in  ]');
  assert.deepEqual(answers, []);
  await screen.press('return');
  assert.deepEqual([answers, ran], [[false], ['y', 'n', 'return']]);
  assert.doesNotMatch(await screen.frame(), OPEN);
});

test('after a moment a yes is taken, by its key, by its button or by moving to it', async (context) => {
  const { screen, answers, ask, open, settle } = await shell(context);
  await ask('K7QF');
  const answered = async (...keys: string[]): Promise<void> => {
    await open();
    await settle();
    await screen.press(...keys);
  };
  await answered('y', 'return');
  await answered('tab', 'return');
  // Any other key goes back to Refuse.
  await answered('left', 'right', 'return');
  await answered('n');
  await answered('escape');
  await screen.click('Its code');
  await settle();
  await screen.click('[  Let it in  ]');
  await screen.click('Its code');
  await screen.click('[› Refuse ‹]');
  assert.deepEqual(answers, [true, true, false, false, false, true, false]);
});

test('a yes typed with its Enter, or with a paste after it, lets nobody in', async (context) => {
  const { screen, answers, ask, open, settle } = await shell(context);
  await ask('K7QF');
  await open();
  await settle();
  pass(APART_MS);
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'y');
    pressKey(screen.setup.mockInput, 'return');
  });
  assert.deepEqual(answers, []);
  await screen.press('y');
  assert.match(await screen.frame(), /Let it in\? Enter allows it, any other key goes back/);
  await screen.paste('yes');
  assert.deepEqual(answers, []);
  await screen.press('return');
  assert.deepEqual(answers, [false]);
});

test('a question nobody can answer any more goes, its box too', async (context) => {
  const { screen, answers, ask, gone, open } = await shell(context);
  await ask('K7QF');
  await open();
  await gone();
  const after = await screen.frame();
  assert.doesNotMatch(after, OPEN);
  assert.doesNotMatch(after, /asks to come in/);
  assert.deepEqual(answers, []);
});

test('it waits behind a dialog', async (context) => {
  const { app, screen, ask } = await shell(context);
  await screen.run(() => {
    void app.dialogs.dialogs.confirm({ title: 'First', text: 'this' });
  });
  await ask('K7QF');
  assert.doesNotMatch(await screen.frame(), /asks to come in/);
  await screen.press('n');
  assert.match(await screen.frame(), /asks to come in/);
});

test('a box a dialog covered never comes back with the window that asked since', async (context) => {
  const { app, screen, answers, ask, gone, open } = await shell(context);
  await ask('K7QF');
  await open();
  await screen.run(() => {
    void app.dialogs.dialogs.confirm({ title: 'First', text: 'this' });
  });
  await gone();
  await ask('M3XW');
  await screen.press('n');
  const after = await screen.frame();
  assert.doesNotMatch(after, OPEN);
  assert.match(after, /Its code: M3XW/);
  // Nobody opened a box for this one: the keys are still the page's.
  await screen.press('y');
  assert.deepEqual([ran.at(-1), answers], ['y', []]);
});

test('it stands under the page, off what is typed and the palette', async (context) => {
  // Views enough for a palette that is as tall as it can be.
  const more = Array.from({ length: 16 }, (_, at): ViewDefinition => ({ id: `extra.${at}`, title: `Extra ${at}`, scope: 'app', component: Page }));
  const views: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: Page }, ...more];
  const app = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={app} quit={() => undefined} />, { width: 80, height: 24 });
  context.after(() => screen.destroy());
  await screen.run(() => {
    askInto(app.windows)({ code: 'K7QF', answer: () => undefined });
  });
  await screen.press('ctrl+]', 'space');
  await screen.type('zoom');
  assert.match(await screen.frame(), /Go to or run[\s\S]*zoom[\s\S]*A window asks to come in[\s\S]*Its code: K7QF/);
  // The last row the list shows is where a page down lands: Enter must not run a row that is covered.
  for (let typed = 0; typed < 4; typed += 1) await screen.press('backspace');
  await screen.press('pagedown');
  const lines = (await screen.frame()).split('\n');
  // The cursor of the palette, which starts at column 16: the side bar's is left of it.
  const cursor = lines.findIndex((line) => line.slice(16, 24).includes('› '));
  assert.ok(cursor >= 0 && cursor < lines.findIndex((line) => line.includes('A window asks to come in')), lines.join('\n'));
});

/** As a terminal or an editor at its end: what is typed stands on the last line of the page. */
function Typing() {
  const [value, setValue] = useState('');
  return (
    <box flexDirection="column" flexGrow={1}>
      <box flexGrow={1} />
      <TextField value={value} onChange={setValue} focused />
    </box>
  );
}

test('it has lines of its own: on a short screen neither what is typed nor the row Enter would run is covered', async (context) => {
  const more = Array.from({ length: 16 }, (_, at): ViewDefinition => ({ id: `extra.${at}`, title: `Extra ${at}`, scope: 'app', component: Page }));
  const views: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: Typing }, ...more];
  const app = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={app} quit={() => undefined} />, { width: 80, height: 15 });
  context.after(() => screen.destroy());
  await screen.press('tab');
  await screen.run(() => {
    askInto(app.windows)({ code: 'K7QF', answer: () => undefined });
  });
  await screen.type('ls tides');
  const lines = async (): Promise<string[]> => (await screen.frame()).split('\n');
  const noticeAt = (shown: readonly string[]): number => shown.findIndex((line) => line.includes('A window asks to come in'));
  const typed = await lines();
  const at = typed.findIndex((line) => line.includes('ls tides'));
  assert.ok(at >= 0 && at < noticeAt(typed), typed.join('\n'));
  await screen.press('ctrl+]', 'space');
  await screen.press('pagedown');
  const palette = await lines();
  const cursor = palette.findIndex((line) => line.slice(16, 24).includes('› '));
  assert.ok(cursor >= 0 && cursor < noticeAt(palette), palette.join('\n'));
});
