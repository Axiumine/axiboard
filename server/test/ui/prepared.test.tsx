// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes in two keys: prepared, then given by Enter alone, and dropped once it is for nothing on screen.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { Prepared, usePrepared, yesClock, type Yes } from '../../src/ui/prepared';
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

test('a letter on the heels of another is not taken, and why is said once for a request', async () => {
  const { screen, probe, show } = await open();
  await typed(screen, 'w', 'h', 'y');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  assert.match(notice(screen), /not taken: another key was typed just before it/);
  await typed(screen, 'space', 'y');
  assert.equal(notice(screen), '');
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
