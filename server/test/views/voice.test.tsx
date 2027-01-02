// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The view of the voice: its field, what was said with what came of it, the numbered list, what was done, and what each
// part takes of the keys. What is typed goes to the engine alone, and no key of the field approves or starts anything.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import type { VoiceCard } from '../../../src/common/ipc/voice-api';
import { createStore, useStore } from '../../src/ui/store';
import { examplesFor } from '../../src/views/voice/turns';
import { VoiceView } from '../../src/views/voice/view';
import { createHosts, renderInShell } from '../support/render-view';
import { board, choice, openVoice, turn, voiceLink, wait } from './voice-fixtures';

const change = (id: number, more: Record<string, unknown> = {}) => ({ id, at: 1, what: `renamed ${id}`, before: [], after: [], canUndo: true, undoneAt: null, ...more });

test('Enter sends what was typed with the time of its first character, and empties the field at once', async () => {
  // The engine answers when the command is done, or never: the field does not wait.
  const link = voiceLink({ 'say-to-voice': () => new Promise(() => undefined) });
  const screen = await openVoice(link);
  assert.match(await screen.frame(), /Tell Axiboard what to do/);
  assert.match(await screen.frame(), /Try:/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('say-to-voice'), []);
  const before = Date.now();
  await screen.type('go');
  const first = Date.now();
  await wait(screen, 30);
  await screen.type(' to the plan');
  await screen.press('return');
  const [sent] = link.callsOf('say-to-voice');
  assert.equal(sent?.[0], 'go to the plan');
  assert.ok(Number(sent[1]) >= before && Number(sent[1]) <= first, 'the time of the first character');
  assert.match(await screen.frame(), /Tell Axiboard what to do/);
  const example = String(examplesFor()[2]);
  await screen.click(example);
  assert.equal(link.callsOf('say-to-voice')[1]?.[0], example);
  await screen.destroy();
});

test('no key typed in the field picks, approves, stops or starts anything', async () => {
  const link = voiceLink({ 'get-voice-turns': [choice(1)], 'get-voice-board': board() });
  const screen = await openVoice(link);
  await wait(screen, 1100);
  await screen.type('y1ns');
  await screen.press('y', 'm', 'z', 'u', 'i', '2');
  const changed = link.calls.map((one) => one.method).filter((method) => ['pick-for-voice', 'approve-voice-plan', 'act-on-voice-plan', 'stop-voice-thinking', 'undo-session-change', 'say-to-voice'].includes(method));
  assert.deepEqual(changed, []);
  await screen.press('return');
  assert.equal(link.callsOf('say-to-voice')[0]?.[0], 'y1nsymzui2');
  await screen.destroy();
});

test('a digit picks a line once the list has stood a moment, and the engine is told while all of it is in sight', async () => {
  const link = voiceLink({ 'get-voice-turns': [turn(1), choice(2)] });
  const screen = await openVoice(link);
  assert.match(await screen.frame(), /1\. Open Refactor A/);
  assert.match(await screen.frame(), /2\. Open Refactor B · orders/);
  await screen.press('tab', '2');
  assert.deepEqual(link.callsOf('pick-for-voice'), []);
  await wait(screen, 1100);
  assert.deepEqual(link.callsOf('voice-list-in-sight').at(-1), [2, true]);
  await screen.press('2');
  await screen.press('return');
  await screen.press('down', 'return', 'up', 'j', 'k', 'return');
  assert.deepEqual(link.callsOf('pick-for-voice'), [
    [2, 2],
    [2, 1],
    [2, 2],
    [2, 1],
  ]);
  link.answer('get-voice-turns', [turn(3)]);
  await screen.run(() => link.emit('voice-turns-changed'));
  await wait(screen, 300);
  assert.deepEqual(link.callsOf('voice-list-in-sight').at(-1), [2, false]);
  await screen.destroy();
});

test('a list under a later phrase stays, and a list with a dialog over it is not in sight', async () => {
  const link = voiceLink({ 'get-voice-turns': [choice(1), turn(2, { said: 'and again', state: 'unknown' })] });
  const screen = await openVoice(link);
  await wait(screen, 300);
  const frame = await screen.frame();
  assert.match(frame, /open the refactor · Which one\?/);
  assert.match(frame, /and again/);
  await screen.run(() => void screen.hosts.dialogs.dialogs.confirm({ title: 'Something else', text: 'Sure?' }));
  await wait(screen, 300);
  assert.deepEqual(link.callsOf('voice-list-in-sight').at(-1), [1, false]);
  await screen.destroy();
});

test('a list is not in sight under something drawn over it, nor while the terminal has no focus', async () => {
  const link = voiceLink({ 'get-voice-turns': [choice(1)] });
  const cover = createStore(false);
  function Covered(): ReactNode {
    const isCovered = useStore(cover);
    return (
      <>
        <VoiceView target={{}} focused />
        {isCovered ? <box position="absolute" top={0} left={0} width="100%" height="100%" zIndex={50} backgroundColor="#000000" /> : null}
      </>
    );
  }
  const screen = await renderInShell(<Covered />, createHosts(link, 'voice.main', {}), { width: 100, height: 30 });
  const last = async (): Promise<unknown> => {
    await wait(screen, 300);
    return link.callsOf('voice-list-in-sight').at(-1);
  };
  assert.deepEqual(await last(), [1, true]);
  await screen.run(() => cover.set(() => true));
  assert.deepEqual(await last(), [1, false]);
  await screen.run(() => cover.set(() => false));
  assert.deepEqual(await last(), [1, true]);
  await screen.run(() => screen.setup.renderer.emit('blur'));
  assert.deepEqual(await last(), [1, false]);
  await screen.run(() => screen.setup.renderer.emit('focus'));
  assert.deepEqual(await last(), [1, true]);
  await screen.run(() => screen.setup.renderer.emit('blur'));
  // A key says somebody is there, on a terminal that says nothing of its focus.
  await screen.press('tab');
  assert.deepEqual(await last(), [1, true]);
  await screen.destroy();
});

test('a line of a card opens its file, or copies its address', async () => {
  const card: VoiceCard = { title: 'Found', isChoice: false, rows: [{ text: 'File', name: 'orders.ts', opens: { path: '/work/orders.ts' } }, { text: 'Page', at: 5, opens: { url: 'https://example.test/x' } }, { text: 'Nothing to open' }] };
  const link = voiceLink({ 'get-voice-turns': [turn(1, { action: 'Find', name: 'orders', card })] });
  const screen = await openVoice(link);
  const copied: string[] = [];
  screen.setup.renderer.copyToClipboardOSC52 = (text: string) => {
    copied.push(text);
    return true;
  };
  await screen.press('tab', 'down', 'return');
  assert.deepEqual(copied, ['https://example.test/x']);
  await screen.press('down', 'return', 'home');
  assert.equal(screen.place().viewId, 'voice.main');
  await screen.click('Nothing to open');
  assert.deepEqual([screen.place().viewId, copied.length], ['voice.main', 1]);
  await screen.press('up', 'up', 'return');
  assert.deepEqual([screen.place().viewId, screen.place().target.focusOn], ['files.listed-editor', { filePath: '/work/orders.ts', panel: '1' }]);
  await screen.destroy();
});

test('what was done by voice is undone after a yes, from any part but the field', async () => {
  const link = voiceLink({}, [change(1), change(2, { undoneAt: 5, canUndo: false })]);
  const screen = await openVoice(link);
  assert.match(await screen.frame(), /Done by voice/);
  assert.match(await screen.frame(), /renamed 2 · Undone/);
  await screen.press('tab', 'u');
  assert.match(await screen.frame(), /Undo this change\?/);
  await screen.press('escape');
  assert.deepEqual(link.callsOf('undo-session-change'), []);
  await screen.press('u', 'y');
  assert.deepEqual(link.callsOf('undo-session-change'), [['user:voice', 1]]);
  await screen.press('down', 'u', 'j', 'k', 'up', 'i');
  await screen.type('u');
  assert.equal(link.callsOf('undo-session-change').length, 1);
  await screen.destroy();
});

test('Tab goes round the parts, Escape leaves the field, i goes back to it', async () => {
  const link = voiceLink();
  const screen = await openVoice(link);
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await screen.press('escape');
  assert.ok(!screen.hints().some((hint) => hint.label === 'send'));
  await screen.press('i');
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await screen.press('tab', 'tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await screen.press('escape', 'z');
  assert.equal(link.callsOf('stop-voice-thinking').length, 1);
  assert.deepEqual(link.callsOf('act-on-voice-plan'), []);
  await screen.destroy();
});

test('z stops what thinks, the model of the turn and the thinking of the board, and nothing else', async () => {
  const thinking = { by: { provider: 'codex', label: 'Codex', model: '', effort: '' }, at: 'plan' as const, since: Date.now(), asks: false };
  const link = voiceLink({ 'get-voice-turns': [turn(1, { state: 'working', outcome: '', isThinking: true })], 'get-voice-board': board({ thinking }) });
  const screen = await openVoice(link);
  assert.match(await screen.frame(), /Working on it…/);
  assert.match(await screen.frame(), /The local model is at it/);
  await screen.press('escape', 'z');
  assert.equal(link.callsOf('stop-voice-thinking').length, 1);
  assert.deepEqual(link.callsOf('act-on-voice-plan'), [[{ act: 'cancel-thinking' }]]);
  await screen.destroy();
});

test('what came of a phrase, and the ones before it a line each', async () => {
  const link = voiceLink({ 'get-voice-turns': [turn(1, { action: 'Open', name: 'Notes' }), turn(2), turn(3, { state: 'failed', outcome: 'It did not work.' })] });
  const screen = await openVoice(link);
  const frame = await screen.frame();
  assert.match(frame, /It did not work\./);
  assert.match(frame, /phrase 2 · outcome 2/);
  assert.match(frame, /phrase 1 · Open Notes/);
  link.answer('get-voice-turns', [turn(4, { outcome: '' })]);
  await screen.run(() => link.emit('voice-turns-changed'));
  assert.match(await screen.frame(), /phrase 4/);
  assert.doesNotMatch(await screen.frame(), /Working on it/);
  await screen.destroy();
});

test('a part that goes away gives the keyboard to the field, and one that comes back does not take it', async () => {
  const link = voiceLink({ 'get-voice-turns': [choice(1)] });
  const screen = await openVoice(link);
  await screen.press('tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'pick by number'));
  const now = async (turns: unknown): Promise<void> => {
    link.answer('get-voice-turns', turns);
    await screen.run(() => link.emit('voice-turns-changed'));
  };
  await now([turn(2)]);
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await now([choice(3)]);
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await wait(screen, 1100);
  await screen.type('2 orders');
  await screen.press('return');
  assert.deepEqual(link.callsOf('pick-for-voice'), []);
  assert.equal(link.callsOf('say-to-voice')[0]?.[0], '2 orders');
  await screen.destroy();
});

test('a click on a part gives it the keyboard, and one on a line of the list picks it', async () => {
  const refused = () => {
    throw new Error('the list is gone');
  };
  const link = voiceLink({ 'get-voice-turns': [choice(1)], 'pick-for-voice': refused, 'voice-list-in-sight': refused }, [change(7)]);
  const screen = await openVoice(link);
  await wait(screen, 1100);
  await screen.click('Open Refactor B');
  assert.deepEqual(link.callsOf('pick-for-voice'), [[1, 2]]);
  assert.match(await screen.frame(), /the list is gone/);
  assert.ok(screen.hints().some((hint) => hint.label === 'pick by number'));
  await screen.click('Tell Axiboard');
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await screen.click('renamed 7');
  assert.ok(screen.hints().some((hint) => hint.label === 'undo'));
  assert.ok(!screen.hints().some((hint) => hint.label === 'send'));
  assert.ok(link.callsOf('voice-list-in-sight').length > 0);
  await screen.destroy();
});

test('what the engine refuses is said', async () => {
  const link = voiceLink({
    'say-to-voice': () => {
      throw new Error('the engine is gone');
    },
  });
  const screen = await openVoice(link);
  await screen.type('x');
  await screen.press('return');
  assert.match(await screen.frame(), /the engine is gone/);
  await screen.destroy();
});

test('what is typed to the voice is kept in no draft and no preference', async () => {
  const link = voiceLink();
  const hosts = createHosts(link, 'voice.main', {});
  const screen = await renderInShell(<VoiceView target={{}} focused />, hosts, { width: 100, height: 30 });
  await screen.type('sent words');
  await screen.press('return');
  await screen.type('not sent yet');
  assert.match(await screen.frame(), /not sent yet/);
  await screen.destroy();
  assert.equal(link.callsOf('say-to-voice')[0]?.[0], 'sent words');
  const { drafts, preferences } = hosts.stores;
  assert.doesNotMatch(JSON.stringify([drafts.kept.get(), preferences.kept.get()]), /sent words|not sent yet/);
});

test('the view tells the engine while it is there', async () => {
  const shown: boolean[] = [];
  const link = Object.assign(voiceLink(), { voiceShown: (isShown: boolean) => shown.push(isShown) });
  const screen = await openVoice(link);
  assert.deepEqual(shown, [true]);
  await screen.destroy();
  assert.deepEqual(shown, [true, false]);
});

test('a second window has no voice, and asks the engine nothing of it', async () => {
  const link = Object.assign(voiceLink(), { second: true });
  const screen = await openVoice(link);
  assert.match(await screen.frame(), /The voice is in the first window/);
  assert.deepEqual(link.calls, []);
  await screen.destroy();
});

test('the examples are in the language of the terminal', () => {
  assert.equal(examplesFor({ LANG: 'it_IT.UTF-8' })[0], 'Apri una nuova sessione');
  assert.equal(examplesFor({ LC_ALL: 'en_US.UTF-8', LANG: 'it_IT' })[0], 'Open a new session');
  assert.equal(examplesFor({})[1], 'Go to the plan');
  assert.equal(examplesFor({ LC_MESSAGES: 'IT' })[1], 'Vai al piano');
});
