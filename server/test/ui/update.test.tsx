// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell offers of an update: the chip of the status line, the command of the palette and what a press does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { restartToUpdate, useUpdate, type Update, type UpdateState } from '../../src/ui/update';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const SETTINGS = { options: { terminalEngine: { engine: 'herdr-core' } } };

/** An engine whose update is what `state` says now. */
function engine(state: UpdateState, answers: Answers = {}): FakeLink {
  return createFakeLink({
    'updater-state': state,
    'updater-check': null,
    'updater-download': null,
    'updater-install': null,
    'get-app-version': '1.0.0',
    'get-global-settings': SETTINGS,
    ...answers,
  });
}

/** The hook in a shell, with its dialogs drawn over it. */
async function shellWith(link: FakeLink) {
  const seen: { update: Update | null; chips: string[] } = { update: null, chips: [] };
  function Chip(): ReactNode {
    seen.update = useUpdate();
    return <text>{seen.update ? `[${seen.update.news}] ${seen.update.label}` : 'no updates'}</text>;
  }
  const hosts = createHosts(link, 'test.view', {});
  const notices: string[] = [];
  const texts: string[] = [];
  hosts.dialogs.asked.subscribe(() => {
    const [asked] = hosts.dialogs.asked.get();
    if (asked?.kind === 'confirm') texts.push(asked.text);
  });
  hosts.dialogs.notice.subscribe(() => {
    const notice = hosts.dialogs.notice.get();
    if (notice) notices.push(notice.text);
  });
  const screen = await renderInShell(<Chip />, hosts, { width: 100, height: 30 });
  const press = async (): Promise<string> => {
    await screen.run(() => seen.update?.show());
    return screen.frame();
  };
  return { screen, seen, notices, texts, press };
}

test('a copy that does not update offers nothing', async (t) => {
  for (const link of [engine({ mode: 'off', phase: 'idle' }), createFakeLink({}, { missing: ['updater-state'] })]) {
    const shell = await shellWith(link);
    t.after(shell.screen.destroy);
    assert.match(await shell.screen.frame(), /no updates/);
  }
});

test('with nothing new there is no chip and no command of its own', async (t) => {
  const shell = await shellWith(engine({ mode: 'auto', phase: 'current' }));
  t.after(shell.screen.destroy);
  assert.match(await shell.screen.frame(), /no updates/);
});

test('a version out is downloaded only after a yes', async (t) => {
  const link = engine({ mode: 'auto', phase: 'available', version: '2.0.0' });
  const shell = await shellWith(link);
  t.after(shell.screen.destroy);
  assert.match(await shell.screen.frame(), /\[↑ 2\.0\.0 is out\] Download Axiboard Server 2\.0\.0/);
  assert.match(await shell.press(), /Axiboard Server 2\.0\.0 is out/);
  assert.match(shell.texts.at(-1) ?? '', /Nothing is installed until you say so/);
  await shell.screen.press('n');
  assert.deepEqual(link.callsOf('updater-download'), []);
  await shell.press();
  await shell.screen.press('return');
  assert.equal(link.callsOf('updater-download').length, 1);
  // Another one came out while the question waited: the one it named is not downloaded.
  await shell.press();
  link.answer('updater-state', { mode: 'auto', phase: 'available', version: '3.0.0' });
  await shell.screen.press('return');
  assert.equal(link.callsOf('updater-download').length, 1);
  assert.equal(shell.notices.at(-1), '2.0.0 is no longer the one offered: nothing was downloaded');
});

test('a check that finds the same version again says nothing new', async (t) => {
  const link = engine({ mode: 'auto', phase: 'available', version: '2.0.0' });
  const shell = await shellWith(link);
  t.after(shell.screen.destroy);
  const becomes = async (state: UpdateState): Promise<void> => {
    link.answer('updater-state', state);
    await shell.screen.run(() => link.emit('updater-event'));
    await shell.screen.frame();
  };
  await shell.screen.frame();
  await becomes({ mode: 'auto', phase: 'checking' });
  await becomes({ mode: 'auto', phase: 'available', version: '2.0.0' });
  assert.deepEqual(shell.notices, ['Axiboard Server 2.0.0 is out: the status line says how to have it']);
});

test('a copy that cannot install copies the command on yes', async (t) => {
  const link = engine({ mode: 'manual', phase: 'available', version: '2.0.0', details: 'sudo apt install ./it.deb' });
  const shell = await shellWith(link);
  t.after(shell.screen.destroy);
  const copied: string[] = [];
  shell.screen.setup.renderer.copyToClipboardOSC52 = (text) => copied.push(text) > 0;
  await shell.press();
  assert.equal(shell.texts.at(-1), 'To install it, run on this server:\n\nsudo apt install ./it.deb\n\nhttps://github.com/Axiumine/axiboard/releases/tag/v2.0.0');
  await shell.screen.press('return');
  assert.deepEqual(copied, ['sudo apt install ./it.deb']);
});

test('what is under way says so and leads to Settings, and a failure is said once', async (t) => {
  const link = engine({ mode: 'auto', phase: 'downloading', version: '2.0.0' });
  const shell = await shellWith(link);
  t.after(shell.screen.destroy);
  assert.match(await shell.screen.frame(), /\[↓ 2\.0\.0 0%\] Updates…/);
  await shell.press();
  assert.equal(shell.screen.place().viewId, 'settings.settings');
  assert.deepEqual(shell.screen.place().target.focusOn, { tab: 'application', row: 'update-version' });
  const becomes = async (state: UpdateState): Promise<string> => {
    link.answer('updater-state', state);
    await shell.screen.run(() => link.emit('updater-event'));
    return shell.screen.frame();
  };
  assert.match(await becomes({ mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 41.6 }), /↓ 2\.0\.0 42%/);
  assert.match(await becomes({ mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 100, step: 'checking' }), /\[checking where 2\.0\.0 comes from\] Updates…/);
  assert.match(await becomes({ mode: 'auto', phase: 'installing', version: '2.0.0', step: 'asking' }), /\[2\.0\.0 waits for your answer\] Updates…/);
  assert.match(await becomes({ mode: 'auto', phase: 'installing', version: '2.0.0' }), /\[installing 2\.0\.0…\] Updates…/);
  await shell.press();
  await becomes({ mode: 'auto', phase: 'failed', version: '2.0.0', problem: 'The download is damaged: it was not installed.' });
  assert.deepEqual(shell.notices, ['Update failed. The download is damaged: it was not installed.']);
  // A check that fails by itself, with no version known, is not told.
  await becomes({ mode: 'auto', phase: 'failed', problem: 'GitHub did not answer.' });
  assert.equal(shell.notices.length, 1);
});

const READY: UpdateState = { mode: 'auto', phase: 'ready', version: '2.0.0', details: 'Checked.\n\nIf the new version does not start, this goes back:\nsh back --back' };

test('a ready version restarts only after a yes that names it and says what stops', async (t) => {
  const link = engine(READY);
  const shell = await shellWith(link);
  t.after(shell.screen.destroy);
  assert.deepEqual(shell.notices, ['Axiboard Server 2.0.0 is ready: restart to update, from the status line']);
  assert.match(await shell.press(), /Restart into Axiboard Server 2\.0\.0\?/);
  assert.match(shell.texts.at(-1) ?? '', /^Axiboard Server stops and starts again in this terminal\. Sessions go on running\. /);
  assert.match(shell.texts.at(-1) ?? '', /A second window closes: open it again\. Paired phones lose the connection[^\n]*\n\nChecked\./);
  assert.match(shell.texts.at(-1) ?? '', /\nsh back --back$/);
  await shell.screen.press('n');
  assert.deepEqual(link.callsOf('updater-install'), []);
  await shell.press();
  await shell.screen.press('y', 'return');
  assert.deepEqual(link.callsOf('updater-install'), [[true]]);
});

/** Dialogs that answer each question with the next reply, and do something first. */
function asking(replies: readonly boolean[], before: (asked: number) => void = () => undefined) {
  const texts: string[] = [];
  const notices: string[] = [];
  return {
    texts,
    notices,
    dialogs: {
      confirm: ({ text }: { text: string }) => {
        texts.push(text);
        before(texts.length);
        return Promise.resolve(replies[texts.length - 1] === true);
      },
      prompt: () => Promise.resolve(null),
      pick: () => Promise.resolve(null),
      notice: (message: string) => {
        notices.push(message);
      },
    },
  };
}

test('what the question named is read again after the yes', async () => {
  // Another version is ready by then: nothing is restarted.
  const link = engine(READY);
  const gone = asking([true], () => link.answer('updater-state', { ...READY, version: '3.0.0' }));
  assert.equal(await restartToUpdate({ link, dialogs: gone.dialogs }, READY), false);
  assert.deepEqual(gone.notices, ['2.0.0 is no longer ready: nothing was restarted']);

  // The sessions run inside the program by then: it is asked again, with that.
  const changing = engine(READY, { 'get-active-sessions': ['a', 'b'] });
  const again = asking([true, true], () => changing.answer('get-global-settings', { options: { terminalEngine: { engine: 'inside' } } }));
  assert.equal(await restartToUpdate({ link: changing, dialogs: again.dialogs }, READY), true);
  assert.match(again.texts[1] ?? '', /The 2 running sessions are stopped/);
  assert.deepEqual(changing.callsOf('updater-install'), [[true]]);
});

test('while the restart is asked about, asking again does nothing: a held key stacks no question', async () => {
  const link = engine(READY);
  const once = asking([true]);
  const first = restartToUpdate({ link, dialogs: once.dialogs }, READY);
  assert.equal(await restartToUpdate({ link, dialogs: once.dialogs }, READY), false);
  assert.equal(await first, true);
  assert.equal(once.texts.length, 1);
  assert.deepEqual(link.callsOf('updater-install'), [[true]]);
  // Once it is answered, it can be asked anew.
  const later = asking([false]);
  assert.equal(await restartToUpdate({ link, dialogs: later.dialogs }, READY), false);
  assert.equal(later.texts.length, 1);
});

test('a second window says whose terminal restarts, and what cannot be told is not promised', async () => {
  const link = Object.assign(engine(READY, { 'get-global-settings': () => Promise.reject(new Error('busy')) }), { second: true });
  const no = asking([false]);
  assert.equal(await restartToUpdate({ link, dialogs: no.dialogs }, { mode: 'auto', phase: 'ready', version: '2.0.0' }), false);
  assert.match(no.texts[0] ?? '', /starts again in its first window\. Running sessions may be stopped\. [^\n]*come back\.$/);
});
