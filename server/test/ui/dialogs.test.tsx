// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the contract: yes or no, a text, one of a list, and the notices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { createDialogHost, NOTICE_MS } from '../../src/ui/dialog-store';
import { useKeys } from '../../src/ui/hooks';
import { createFakeLink } from '../support/fake-link';
import { APART_MS, pass } from '../support/harness';
import { pressKey } from '../support/keys';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { wait } from '../views/support/pick';

async function open(): Promise<Rendered> {
  return renderInShell(<text>behind</text>, createHosts(createFakeLink(), 'x.y', {}), { width: 80, height: 24 });
}

/** Asks on screen, answers with `keys`, and gives what was answered. */
async function answered<T>(screen: Rendered, ask: () => Promise<T>, keys: string[], shows?: RegExp): Promise<T> {
  const state: { answer?: Promise<T> } = {};
  await screen.run(() => {
    state.answer = ask();
  });
  if (shows) assert.match(await screen.frame(), shows);
  await screen.press(...keys);
  assert.ok(state.answer);
  return state.answer;
}

test('yes or no: y, n, escape, the arrows and a click; what cannot be undone starts on No', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const plain = () => dialogs.confirm({ title: 'Go on', text: 'Shall it go on?' });
  const danger = () => dialogs.confirm({ title: 'Delete', text: 'It cannot be undone.', yes: 'Delete', danger: true });
  assert.equal(await answered(screen, plain, ['return'], /Shall it go on\?[\s\S]*\[› Yes ‹]/), true);
  assert.equal(await answered(screen, danger, ['return'], /\[› No ‹]/), false);
  assert.equal(await answered(screen, danger, ['left', 'return']), true);
  assert.equal(await answered(screen, plain, ['right', 'tab', 'return']), true);
  assert.equal(await answered(screen, plain, ['y']), true);
  assert.equal(await answered(screen, plain, ['n']), false);
  assert.equal(await answered(screen, plain, ['escape']), false);
  for (const [text, yes] of [
    ['Yes', true],
    ['  No  ', false],
  ] as const) {
    const state: { answer?: Promise<boolean> } = {};
    await screen.run(() => {
      state.answer = plain();
    });
    await screen.click(text);
    assert.equal(await state.answer, yes);
  }
  assert.doesNotMatch(await screen.frame(), /Shall it go on/);
  await screen.destroy();
});

test('a yes that runs something is never one letter: "y" moves to it, Enter gives it, any other key goes back', async () => {
  const screen = await renderInShell(<text>behind</text>, createHosts(createFakeLink(), 'x.y', {}), { width: 120, height: 24 });
  const { dialogs } = screen.hosts.dialogs;
  const allows = () => dialogs.confirm({ title: 'Run', text: 'npm test', yes: 'Run it', allows: true });
  const state: { answer?: Promise<boolean> } = {};
  const ask = (): Promise<void> =>
    screen.run(() => {
      state.answer = allows();
    });
  assert.equal(await answered(screen, allows, ['return'], /\[› No ‹]/), false);
  await ask();
  await screen.press('y');
  assert.match(await screen.frame(), /Run it\? Enter allows it, any other key goes back/);
  assert.match(await screen.frame(), /\[› Run it ‹]/);
  // "n" after "y" is the next letter of a word: back to No, and the dialog stays.
  await screen.press('n');
  assert.match(await screen.frame(), /npm test[\s\S]*\[› No ‹]/);
  await screen.press('y', 'return');
  assert.equal(await state.answer, true);
  // The Enter typed with the letter gives nothing.
  await ask();
  pass(APART_MS);
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'y');
    pressKey(screen.setup.mockInput, 'return');
  });
  assert.match(await screen.frame(), /npm test/);
  await screen.press('escape');
  assert.equal(await state.answer, false);
  // Moving to Yes with tab or an arrow says the same, and what is typed next goes back.
  await ask();
  await screen.press('tab');
  assert.match(await screen.frame(), /Run it\? Enter allows it, any other key goes back/);
  await screen.press('x', 'return');
  assert.equal(await state.answer, false);
  await ask();
  await screen.press('left', 'return');
  assert.equal(await state.answer, true);
  await screen.destroy();
});

test('with a second yes there are three buttons: the letters, the arrows and a click choose, and no key alone allows', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  let taken = 0;
  const other = {
    label: 'Send only mine',
    take: () => {
      taken += 1;
    },
  };
  const ask = (allows: boolean) => () => dialogs.confirm({ title: 'Send too?', text: 'the review', yes: 'Send both', no: 'Not now', other, danger: true, allows });
  /** The answer, and how often the second yes was taken for it. */
  const chosen = async (keys: string[], allows = true): Promise<[boolean, number]> => {
    const before = taken;
    const answer = await answered(screen, ask(allows), keys);
    return [answer, taken - before];
  };
  assert.equal(await answered(screen, ask(true), ['return'], /\[ {2}Send both {2}] +\[ {2}Send only mine {2}] +\[› Not now ‹]/), false);
  assert.deepEqual(await chosen(['escape']), [false, 0]);
  assert.deepEqual(await chosen(['n']), [false, 0]);
  assert.deepEqual(await chosen(['y', 'return']), [true, 0]);
  assert.deepEqual(await chosen(['o', 'return']), [false, 1]);
  // From "Not now": right goes round to the first button, left to the second; Enter prepares it, and Enter gives it.
  assert.deepEqual(await chosen(['right', 'return', 'return']), [true, 0]);
  assert.deepEqual(await chosen(['left', 'return', 'return']), [false, 1]);
  assert.deepEqual(await chosen(['tab', 'tab', 'return', 'return']), [false, 1]);
  // Where the yes allows nothing, its letter and Enter on its button give it at once.
  assert.deepEqual(await chosen(['o'], false), [false, 1]);
  assert.deepEqual(await chosen(['left', 'return'], false), [false, 1]);
  assert.deepEqual(await chosen(['right', 'return'], false), [true, 0]);
  for (const allows of [true, false]) {
    const state: { answer?: Promise<boolean> } = {};
    await screen.run(() => {
      state.answer = ask(allows)();
    });
    const before = taken;
    await screen.click('Send only mine');
    assert.deepEqual([await state.answer, taken - before], [false, 1]);
  }
  await screen.run(() => {
    void ask(true)();
  });
  await screen.press('o');
  assert.match(await screen.frame(), /Send only mine\? Enter allows it, any other key goes back/);
  assert.match(await screen.frame(), /\[› Send only mine ‹]/);
  await screen.press('x', 'escape');
  // In a narrow window the buttons go on to a second row, and all three are there.
  await screen.resize(44, 24);
  await screen.run(() => {
    void ask(true)();
  });
  const narrow = await screen.frame();
  for (const label of ['Send both', 'Send only mine', 'Not now']) assert.ok(narrow.includes(label), label);
  await screen.press('escape');
  await screen.destroy();
});

test('a text: one line goes with enter, many with ctrl+s, a secret stays dots, escape leaves', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const line = () => dialogs.prompt({ title: 'Name', label: 'Call it', verb: 'create', initial: 'ab' });
  // The keys say the act of this dialog, under the field and on the status line.
  assert.equal(await answered(screen, line, ['c', 'return'], /Call it[\s\S]*ab[\s\S]*enter creates/), 'abc');
  assert.equal(await answered(screen, () => dialogs.prompt({ title: 'Name', verb: 'rename' }), ['escape'], /enter renames/), null);
  assert.equal(await answered(screen, () => dialogs.prompt({ title: 'A file', verb: 'attach' }), ['escape'], /enter attaches ·/), null);
  const many = () => dialogs.prompt({ title: 'Message', verb: 'send', multiline: true });
  assert.equal(await answered(screen, many, ['a', 'return', 'b', 'ctrl+s'], /ctrl\+s sends/), 'a\nb');
  const secret = () => dialogs.prompt({ title: 'Token', verb: 'save', secret: true });
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- two letters the test types, not a secret
  assert.equal(await answered(screen, secret, ['x', 'y', 'return'], /Token/), 'xy');
  await screen.destroy();
});

test('one of a list: the filter takes the letters, enter picks, a disabled one cannot be', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const choices = [
    { id: 'a', title: 'Apple', detail: 'red' },
    { id: 'b', title: 'Banana' },
    { id: 'c', title: 'Cherry', disabled: true },
    { id: 'd', title: 'Date', detail: 'brown', disabled: true },
  ];
  const pick = () => dialogs.pick({ title: 'Fruit', choices, initial: 'b' });
  assert.equal(await answered(screen, pick, ['return'], /› Banana[\s\S]*Cherry.*\(unavailable\)/), 'b');
  assert.equal(await answered(screen, pick, ['up', 'return']), 'a');
  assert.equal(await answered(screen, pick, ['down', 'return', 'escape']), null);
  const state: { answer?: Promise<string | null> } = {};
  await screen.run(() => {
    state.answer = pick();
  });
  await screen.type('app');
  assert.match(await screen.frame(), /› Apple/);
  await screen.click('Apple');
  assert.equal(await state.answer, 'a');
  await screen.destroy();
});

test('a text written in the filter can be a choice of its own, shown first', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const state: { answer?: Promise<string | null> } = {};
  const ask = () =>
    dialogs.pick({
      title: 'Folder',
      choices: [{ id: '/home', title: '/home' }],
      typed: (text) => (text.startsWith('/') ? { id: text, title: `Use ${text}` } : null),
    });
  await screen.run(() => {
    state.answer = ask();
  });
  await screen.type('/tmp/repo');
  assert.match(await screen.frame(), /› Use \/tmp\/repo/);
  await screen.press('return');
  assert.equal(await state.answer, '/tmp/repo');
  await screen.run(() => {
    state.answer = ask();
  });
  await screen.type('ho');
  assert.match(await screen.frame(), /› \/home/);
  await screen.press('return');
  assert.equal(await state.answer, '/home');
  await screen.run(() => {
    state.answer = ask();
  });
  await screen.type('/home');
  await screen.press('return');
  assert.equal(await state.answer, '/home');
  await screen.destroy();
});

test('dialogs wait their turn', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const state: { first?: Promise<boolean>; second?: Promise<string | null> } = {};
  await screen.run(() => {
    state.first = dialogs.confirm({ title: 'First', text: 'one' });
    state.second = dialogs.prompt({ title: 'Second', verb: 'set' });
  });
  assert.match(await screen.frame(), /First/);
  assert.doesNotMatch(await screen.frame(), /Second/);
  await screen.press('y');
  assert.match(await screen.frame(), /Second/);
  await screen.press('escape');
  assert.deepEqual([await state.first, await state.second], [true, null]);
  await screen.destroy();
});

test('a notice goes by itself, an error stays until a key or a click', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const host = createDialogHost();
  host.dialogs.notice('Saved');
  assert.deepEqual(host.notice.get(), { text: 'Saved', kind: 'info' });
  host.dismiss();
  assert.equal(host.notice.get()?.text, 'Saved');
  context.mock.timers.tick(NOTICE_MS);
  assert.equal(host.notice.get(), null);
  host.dismiss();
  // One taken away by a click leaves nothing for its timer to do.
  host.dialogs.notice('clicked');
  host.notice.set(() => null);
  context.mock.timers.tick(NOTICE_MS);
  assert.equal(host.notice.get(), null);
  host.dialogs.notice('one');
  host.dialogs.notice('Broke', 'error');
  context.mock.timers.tick(NOTICE_MS);
  assert.equal(host.notice.get()?.kind, 'error');
  host.dismiss();
  assert.equal(host.notice.get(), null);
  // A hint goes by itself, and by the next key too.
  for (const take of [() => context.mock.timers.tick(NOTICE_MS), () => host.dismiss()]) {
    host.dialogs.notice('Read on', 'hint');
    assert.equal(host.notice.get()?.kind, 'hint');
    take();
    assert.equal(host.notice.get(), null);
  }
});

test('a notice shows above the rest', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  await screen.run(() => dialogs.notice('Broke', 'error'));
  assert.match(await screen.frame(), /Error: Broke/);
  await screen.press('x');
  assert.doesNotMatch(await screen.frame(), /Broke/);
  await screen.run(() => dialogs.notice('Done', 'error'));
  await screen.click('Done');
  assert.doesNotMatch(await screen.frame(), /Done/);
  await screen.run(() => dialogs.notice('Kept'));
  assert.match(await screen.frame(), /Kept/);
  await screen.destroy();
});

/** What is behind: says which of its keys it heard. */
function Behind({ heard }: Readonly<{ heard: string[] }>): ReactNode {
  useKeys(
    true,
    ['return', 'escape', 'pagedown', 'x'].map((key) => ({ key, run: () => heard.push(key) })),
  );
  return <text>behind</text>;
}

const FAILURE = ['Refused by the server.', ...Array.from({ length: 60 }, (_, at) => `detail ${at + 1} of what the program said`)].join('\n');

test('a long error is read from its first line in a box of its own, and the key that closes it does nothing else', async () => {
  const heard: string[] = [];
  const screen = await renderInShell(<Behind heard={heard} />, createHosts(createFakeLink(), 'x.y', {}), { width: 80, height: 24 });
  const { dialogs, notice, asked } = screen.hosts.dialogs;
  await screen.run(() => dialogs.notice('Saved'));
  await screen.run(() => dialogs.notice(FAILURE, 'error'));
  await screen.run(() => wait(100));
  assert.equal(notice.get(), null);
  assert.match(await screen.frame(), /Refused by the server\.[\s\S]*detail 5 of[\s\S]*There is more below[\s\S]*Close/);
  await screen.press('pagedown', 'pagedown', 'pagedown', 'pagedown', 'pagedown', 'x');
  assert.match(await screen.frame(), /detail 60 of/);
  // A second one takes its place: boxes do not pile up.
  await screen.run(() => dialogs.notice(`Again.\n${FAILURE}`, 'error'));
  assert.equal(asked.get().length, 1);
  await screen.press('home');
  assert.match(await screen.frame(), /Again\./);
  for (const key of ['return', 'escape']) {
    await screen.run(() => dialogs.notice(FAILURE, 'error'));
    await screen.press(key);
    assert.equal(asked.get().length, 0, key);
  }
  assert.deepEqual(heard, []);
  // A short one stays a line, which the next key takes away.
  await screen.run(() => dialogs.notice('Broke', 'error'));
  await screen.press('x');
  assert.deepEqual([notice.get(), heard], [null, ['x']]);
  await screen.destroy();
});

test('closing answers no to whatever waits', async () => {
  const host = createDialogHost();
  const yes = host.dialogs.confirm({ title: 'a', text: 'b' });
  const text = host.dialogs.prompt({ title: 'c', verb: 'set' });
  const one = host.dialogs.pick({ title: 'd', choices: [] });
  host.dialogs.notice('x'.repeat(400), 'error');
  host.close();
  assert.deepEqual([await yes, await text, await one], [false, null, null]);
  assert.deepEqual(host.asked.get(), []);
});

const SCRIPT = Array.from({ length: 40 }, (_, at) => `echo part-${at + 1}`).join('\n');
const notice = (screen: Rendered): string => screen.hosts.dialogs.notice.get()?.text ?? '';

test('a long text of a dialog that allows scrolls, says that there is more, and is allowed only at its end', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const state: { answer?: Promise<boolean> } = {};
  await screen.run(() => {
    state.answer = dialogs.confirm({ title: 'Allow this?', text: SCRIPT, yes: 'Allow', danger: true, allows: true });
  });
  const first = await screen.frame();
  assert.match(first, /echo part-1\b/);
  assert.doesNotMatch(first, /echo part-40/);
  assert.match(first, /There is more below: scroll to the end\./);
  // Neither by its button nor by its key.
  await screen.click('[  Allow  ]');
  assert.match(notice(screen), /Read to the end first/);
  await screen.press('y');
  assert.match(notice(screen), /Read to the end first/);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('down', 'pagedown', 'j');
  assert.doesNotMatch(await screen.frame(), /echo part-1\b/);
  await screen.press('end');
  // Seen to its end: nothing more is said to be below.
  await screen.run(() => wait(200));
  const last = await screen.frame();
  assert.match(last, /echo part-40/);
  assert.doesNotMatch(last, /There is more below/);
  await screen.press('y', 'return');
  assert.equal(await state.answer, true);
  await screen.destroy();
});

test('one long word breaks anywhere, and the wheel scrolls to the end of a text', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const ask = (text: string): Promise<void> =>
    screen.run(() => {
      void dialogs.confirm({ title: 'Delete', text, yes: 'Delete', danger: true });
    });
  await ask(`rm ${'x'.repeat(100)}END`);
  assert.match(await screen.frame(), /END/);
  await screen.press('n');
  await ask(SCRIPT);
  for (let turn = 0; turn < 40; turn += 1) await screen.run(() => screen.setup.mockMouse.scroll(40, 10, 'down'));
  assert.match(await screen.frame(), /echo part-40/);
  // A yes that only deletes does not wait for the end.
  await screen.press('y');
  assert.doesNotMatch(await screen.frame(), /echo part-40/);
  await screen.destroy();
});

test('one long word breaks no other word: those around it wrap whole', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const words = ['abbreviation', 'accumulation', 'announcement', 'architecture', 'availability', 'cancellation', 'collaborator', 'compensation'];
  await screen.run(() => {
    void dialogs.confirm({ title: 'Restart', text: `${words.join(' ')}\n\n/made/up/${'x'.repeat(80)}END` });
  });
  const frame = await screen.frame();
  for (const word of words) assert.ok(frame.includes(word), word);
  assert.match(frame, /END/);
  await screen.press('n');
  await screen.destroy();
});

test('a "y" typed after another letter answers no dialog', async () => {
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  const state: { answer?: Promise<boolean> } = {};
  await screen.run(() => {
    state.answer = dialogs.confirm({ title: 'Delete', text: 'Gone for good.', yes: 'Delete', danger: true });
  });
  pass(APART_MS);
  await screen.run(() => pressKey(screen.setup.mockInput, 'd'));
  await screen.run(() => pressKey(screen.setup.mockInput, 'y'));
  assert.match(notice(screen), /not taken/);
  assert.match(await screen.frame(), /Gone for good/);
  await screen.press('y');
  assert.equal(await state.answer, true);
  await screen.destroy();
});

test('in a window too small to show what a yes would run, no "y" is taken', async () => {
  const screen = await open();
  const state: { answer?: Promise<boolean> } = {};
  await screen.run(() => {
    state.answer = screen.hosts.dialogs.dialogs.confirm({ title: 'Run', text: 'rm -rf build', yes: 'Run it', allows: true });
  });
  await screen.resize(80, 3);
  await screen.press('y');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /the window is too small to show what it allows/);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('escape');
  assert.equal(await state.answer, false);
  await screen.destroy();
});

test('a choice box is as wide as its longest title asks, and where no screen holds one it ends in "…"', async () => {
  const label = 'feature-new: Rebase current branch on Branch…';
  const screen = await open();
  const { dialogs } = screen.hosts.dialogs;
  await screen.run(() => {
    void dialogs.pick({ title: 'Lines', choices: [{ id: 'a', title: label }] });
  });
  assert.ok((await screen.frame()).includes(label));
  await screen.press('escape');
  await screen.run(() => {
    void dialogs.pick({ title: 'Lines', choices: [{ id: 'a', title: `${'long words '.repeat(12)}end` }] });
  });
  assert.match(await screen.frame(), /long words [a-z ]*…/);
  await screen.press('escape');
  await screen.destroy();
});
