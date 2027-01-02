// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes in two keys: prepared, then given by Enter alone, and dropped once it is for nothing on screen.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { canBeRead, inSight } from '../../src/ui/guards';
import { useKeys } from '../../src/ui/hooks';
import { Prepared, usePrepared, yesClock, yesScreen, type Yes } from '../../src/ui/prepared';
import { ReadText, useReading } from '../../src/ui/read-text';
import { createStore, useStore, type Store } from '../../src/ui/store';
import { createFakeLink } from '../support/fake-link';
import { APART_MS, pass } from '../support/harness';
import { pressKey } from '../support/keys';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

interface Shown {
  readonly id: string;
  readonly focused: boolean;
}

interface Probe {
  readonly shown: Store<Shown>;
  readonly given: string[];
  yes: Yes | null;
}

function Request({ probe }: Readonly<{ probe: Probe }>): ReactNode {
  const { id, focused } = useStore(probe.shown);
  const yes = usePrepared(id, focused);
  probe.yes = yes;
  useKeys(focused, [{ key: 'y', label: 'allow', run: () => yes.prepare(`Allow ${id}?`, () => probe.given.push(id)) }]);
  return (
    <box flexDirection="column">
      <text>the request</text>
      <Prepared yes={yes} />
    </box>
  );
}

const WORDS = /Allow one\? Enter allows it, any other key goes back/;

async function open() {
  const probe: Probe = { shown: createStore<Shown>({ id: 'one', focused: true }), given: [], yes: null };
  const screen = await renderInShell(<Request probe={probe} />, createHosts(createFakeLink(), 'x.y', {}), { width: 80, height: 20 });
  const show = (part: Partial<Shown>): Promise<void> => screen.run(() => probe.shown.set((was) => ({ ...was, ...part })));
  return { screen, probe, show };
}

test('Enter gives what was prepared, and only that request', async () => {
  const { screen, probe } = await open();
  await screen.press('return');
  await screen.press('y');
  assert.match(await screen.frame(), WORDS);
  assert.deepEqual(probe.given, []);
  await screen.press('return');
  assert.deepEqual(probe.given, ['one']);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.destroy();
});

test('another request, or the keyboard gone elsewhere, drops it', async () => {
  const { screen, probe, show } = await open();
  await screen.press('y');
  await show({ id: 'two' });
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  await show({ id: 'one' });
  await screen.press('y');
  await show({ focused: false });
  await show({ focused: true });
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  await screen.destroy();
});

test('one asked while a dialog still has the keyboard, as from the list of keys, waits for Enter after it', async () => {
  const { screen, probe } = await open();
  await screen.run(() => {
    void screen.hosts.dialogs.dialogs.confirm({ title: 'Keys', text: 'Which?' });
  });
  await screen.run(() => probe.yes?.prepare('Allow one?', () => probe.given.push('one')));
  await screen.run(() => {
    const [asked] = screen.hosts.dialogs.asked.get();
    assert.ok(asked?.kind === 'confirm');
    asked.answer(false);
  });
  assert.match(await screen.frame(), WORDS);
  await screen.press('return');
  assert.deepEqual(probe.given, ['one']);
  await screen.destroy();
});

/** Keys with no time between them, as the letters of a word or the reports of a held key. */
async function typed(screen: Rendered, ...keys: string[]): Promise<void> {
  pass(APART_MS);
  for (const key of keys) await screen.run(() => pressKey(screen.setup.mockInput, key));
}

const notice = (screen: Rendered): string => screen.hosts.dialogs.notice.get()?.text ?? '';

test('a letter on the heels of another is not taken, and why is said each time', async () => {
  const { screen, probe, show } = await open();
  await typed(screen, 'w', 'h', 'y');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  assert.match(notice(screen), /not taken: another key was typed just before it\. Press y again in a moment\./);
  await typed(screen, 'space', 'y');
  assert.match(notice(screen), /Press y again in a moment/);
  await show({ id: 'two' });
  await typed(screen, 'h', 'y');
  assert.match(notice(screen), /not taken/);
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  // By itself it is taken.
  await screen.press('y');
  assert.match(await screen.frame(), /Allow two\? Enter allows it/);
  await screen.destroy();
});

/** The Enter key `ms` after what came before it: the time passes only as the test says. */
async function enterAfter(screen: Rendered, ms: number): Promise<void> {
  pass(ms);
  await screen.run(() => pressKey(screen.setup.mockInput, 'return'));
}

/** What a yes waits for, run only when the test says: `late` runs what was asked for even after it was called off. */
function waits(context: TestContext) {
  const pending = new Set<() => void>();
  const asked: { readonly ms: number; readonly run: () => void }[] = [];
  const real = yesClock.later;
  yesClock.later = (ms, run) => {
    asked.push({ ms, run });
    pending.add(run);
    return () => {
      pending.delete(run);
    };
  };
  context.after(() => {
    yesClock.later = real;
  });
  const end = (): void => {
    for (const run of pending) {
      pending.delete(run);
      run();
    }
  };
  return { pending, asked, end, late: () => asked.at(-1)?.run() };
}

test('an Enter that comes before the words could be read gives nothing, and the yes stays', async (context) => {
  const later = waits(context);
  const { screen, probe } = await open();
  await screen.press('y');
  const again = /Allow one\? Press Enter again to allow it, any other key goes back/;
  await enterAfter(screen, 0);
  assert.match(await screen.frame(), again);
  await enterAfter(screen, 299);
  assert.deepEqual([probe.given, later.pending.size], [[], 0]);
  // After one too soon, the yes is given once no other Enter has followed this one.
  await enterAfter(screen, 121);
  assert.deepEqual([probe.given, later.pending.size, later.asked.at(-1)?.ms], [[], 1, 120]);
  await screen.run(later.end);
  assert.deepEqual(probe.given, ['one']);
  assert.doesNotMatch(await screen.frame(), /Enter allows it|Press Enter again/);
  await screen.destroy();
});

test('an Enter held since before the words could be read gives nothing, whenever its repeats begin', async (context) => {
  const later = waits(context);
  const { screen, probe } = await open();
  await screen.press('y');
  await enterAfter(screen, 50);
  // The first repeat comes after the terminal's delay, as a second press would; the next ones at once.
  await enterAfter(screen, 500);
  for (let repeat = 0; repeat < 3; repeat += 1) await enterAfter(screen, 33);
  assert.deepEqual([probe.given, later.pending.size], [[], 0]);
  await enterAfter(screen, 200);
  await screen.run(later.end);
  assert.deepEqual(probe.given, ['one']);
  await screen.destroy();
});

test('an Enter on the heels of another is the same press, counted from the last one', async () => {
  const { screen, probe } = await open();
  await enterAfter(screen, APART_MS);
  await screen.run(() => probe.yes?.prepare('Allow one?', () => probe.given.push('one')));
  // The last of these comes long after the words, and still gives nothing.
  for (let repeat = 0; repeat < 4; repeat += 1) await enterAfter(screen, 119);
  assert.deepEqual(probe.given, []);
  await enterAfter(screen, 120);
  assert.deepEqual(probe.given, ['one']);
  await screen.destroy();
});

test('a yes that waits is called off by another key, and by the keyboard gone elsewhere', async (context) => {
  const later = waits(context);
  const { screen, probe, show } = await open();
  await screen.press('y');
  await enterAfter(screen, 0);
  await enterAfter(screen, 400);
  await screen.press('x');
  assert.equal(later.pending.size, 0);
  await screen.press('y');
  await enterAfter(screen, 0);
  await enterAfter(screen, 400);
  assert.equal(later.pending.size, 1);
  await show({ focused: false });
  assert.equal(later.pending.size, 0);
  // Even one that ran as the request left the screen gives nothing.
  await screen.run(later.late);
  assert.deepEqual(probe.given, []);
  await screen.destroy();
});

test('a wait of a yes runs, unless it was called off', async () => {
  let ran = 0;
  yesClock.later(0, () => {
    ran += 1;
  });
  yesClock.later(0, () => {
    ran += 10;
  })();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(ran, 1);
});

test('an Enter held down gives nothing, however long', async () => {
  const { screen, probe } = await open();
  await screen.press('y');
  pass(APART_MS);
  // The report of a key that repeats, as the kitty protocol writes it.
  await screen.run(() => screen.setup.renderer.stdin.emit('data', Buffer.from('\u001b[13;1:2u')));
  assert.match(await screen.frame(), /Press Enter again/);
  assert.deepEqual(probe.given, []);
  await screen.press('return');
  assert.deepEqual(probe.given, ['one']);
  await screen.destroy();
});

test('a press of the mouse anywhere drops it; a move and the wheel do not', async () => {
  const { screen, probe } = await open();
  await screen.press('y');
  await screen.run(() => screen.setup.mockMouse.scroll(1, 1, 'down'));
  await screen.run(() => screen.setup.mockMouse.moveTo(3, 3));
  assert.match(await screen.frame(), WORDS);
  await screen.click('the request');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  await screen.destroy();
});

test('what a click runs was not typed, whatever was typed before it', async () => {
  const { screen, probe } = await open();
  await typed(screen, 'w', 'y');
  await screen.click('the request');
  await screen.run(() => probe.yes?.prepare('Allow one?', () => probe.given.push('one')));
  assert.match(await screen.frame(), WORDS);
  await screen.destroy();
});

test('a letter that took a prepared yes back counts too: the "y" typed after it is part of the word', async () => {
  const { screen, probe } = await open();
  await screen.press('y');
  assert.match(await screen.frame(), WORDS);
  await typed(screen, 'm', 'y');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  await screen.destroy();
});

/** Whether a "y" typed `ms` after what came before prepared the yes; it is taken back again. */
async function prepares(screen: Rendered, ms: number): Promise<boolean> {
  pass(ms);
  await screen.run(() => pressKey(screen.setup.mockInput, 'y'));
  const did = /Enter allows it/.test(await screen.frame());
  if (did) await screen.run(() => pressKey(screen.setup.mockInput, 'escape'));
  return did;
}

test('whatever writes counts before a "y", whatever its length: an emoji, one joined, an accent, a composed text', async () => {
  const { screen } = await open();
  for (const text of ['\u{1F600}', '\u{1F468}\u200D\u{1F469}', '\u{1F1EE}', 'e\u0301', 'é', '日本', '\u00a0']) {
    pass(APART_MS);
    await screen.type(text);
    assert.equal(await prepares(screen, 100), false, text);
  }
  // AltGr, as a terminal says it: Control and Alt with the character.
  pass(APART_MS);
  await screen.run(() => screen.setup.renderer.stdin.emit('data', Buffer.from('\u001b[27;7;64~')));
  assert.equal(await prepares(screen, 100), false);
  await screen.destroy();
});

test('after a character, a "y" is taken only three seconds later; arrows, tab and page keys do not count', async () => {
  const { screen } = await open();
  await typed(screen, 'w', 'h');
  assert.equal(await prepares(screen, 1500), false);
  assert.match(notice(screen), /Press y again in a moment/);
  // The refused one counts too.
  assert.equal(await prepares(screen, 2999), false);
  assert.equal(await prepares(screen, 3000), true);
  pass(APART_MS);
  for (const key of ['up', 'down', 'tab', 'pageup', 'pagedown', 'escape']) await screen.run(() => pressKey(screen.setup.mockInput, key));
  assert.equal(await prepares(screen, 0), true);
  pass(APART_MS);
  await screen.paste('a pasted word');
  assert.equal(await prepares(screen, 100), false);
  await screen.destroy();
});

test('another size of the window drops it: what it allows may be out of sight', async () => {
  const { screen, probe } = await open();
  await screen.press('y');
  assert.match(await screen.frame(), WORDS);
  await screen.resize(60, 20);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  await screen.destroy();
});

interface Sight {
  /** Whether what the yes allows is in sight. */
  seen: boolean;
  /** The rows of the box the words are drawn in. */
  rows: number;
  yes: Yes | null;
  readonly given: string[];
}

function Seen({ sight }: Readonly<{ sight: Sight }>): ReactNode {
  const yes = usePrepared('one', true, () => sight.seen);
  sight.yes = yes;
  useKeys(true, [{ key: 'y', label: 'allow', run: () => yes.prepare('Allow one?', () => sight.given.push('one')) }]);
  return (
    <box flexDirection="column" height={sight.rows} flexShrink={0}>
      <text flexShrink={0}>the request</text>
      <Prepared yes={yes} />
    </box>
  );
}

async function sighted(sight: Partial<Sight>) {
  const held: Sight = { seen: true, rows: 5, yes: null, given: [], ...sight };
  const screen = await renderInShell(<Seen sight={held} />, createHosts(createFakeLink(), 'x.y', {}), { width: 120, height: 20 });
  return { screen, sight: held };
}

const SMALL = /the window is too small to show what it allows/;

test('no yes is taken for what cannot be seen, when it is asked and when it is given', async () => {
  const { screen, sight } = await sighted({ seen: false });
  await screen.press('y');
  assert.match(notice(screen), SMALL);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  sight.seen = true;
  await screen.press('y');
  assert.match(await screen.frame(), WORDS);
  sight.seen = false;
  await screen.press('return');
  assert.match(notice(screen), SMALL);
  assert.deepEqual(sight.given, []);
  await screen.destroy();
});

test('nor when the words that say what Enter allows do not fit their box', async () => {
  const { screen, sight } = await sighted({ rows: 1 });
  await screen.press('y');
  assert.match(notice(screen), SMALL);
  assert.equal(sight.yes?.asks, null);
  await screen.press('return');
  assert.deepEqual(sight.given, []);
  await screen.destroy();
});

test('what is not drawn yet is not in sight', () => {
  assert.deepEqual([inSight(null), canBeRead(null)], [false, false]);
});

/** A text read before a yes, in a box too low for it: the line over it takes the only row. */
function Cut({ run }: Readonly<{ run: () => void }>): ReactNode {
  const reading = useReading('a');
  useKeys(true, [{ key: 'y', label: 'allow', run: () => reading.whenRead(run) }]);
  return (
    <box flexDirection="column" height={1} flexShrink={0}>
      <text flexShrink={0}>the command</text>
      <ReadText text="rm -rf build" reading={reading} focused={false} rows={1} />
    </box>
  );
}

test('a text that is cut away is not read, and says that the window is too small', async () => {
  let ran = 0;
  const screen = await renderInShell(<Cut run={() => (ran += 1)} />, createHosts(createFakeLink(), 'x.y', {}), { width: 120, height: 20 });
  await screen.press('y');
  assert.match(notice(screen), SMALL);
  assert.equal(ran, 0);
  await screen.destroy();
});

test('a size the system says before the renderer does takes the yes back at the Enter', async (context) => {
  let size = [80, 20];
  const real = yesScreen.stream;
  yesScreen.stream = { getWindowSize: () => size };
  context.after(() => {
    yesScreen.stream = real;
  });
  const { screen, probe } = await open();
  await screen.press('y');
  size = [40, 10];
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  await screen.press('y', 'return');
  assert.deepEqual(probe.given, ['one']);
  await screen.destroy();
});
