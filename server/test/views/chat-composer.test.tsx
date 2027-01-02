// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message box of the chat: writing and sending, what was sent before, completions, stop and Improve.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rowsFor } from '../../src/views/sessions/chat-composer';
import { typedFile } from '../../src/views/sessions/chat-suggestions';
import { answer, notice, titleOfDialog } from './screen';
import { improver, chatEngine, draft, folder, said, sent, showChat, typed } from './support/chat';
import { wait } from './support/pick';

const asked = [said('user', 'first\nask'), said('assistant', [{ type: 'text', text: 'ok' }], 1), said('user', 'second ask', 2)];

test('a message of several lines is written and sent, and what was sent comes back with up', async (t) => {
  const link = chatEngine(folder(t), { entries: asked });
  const screen = await showChat(link);
  assert.match(await screen.frame(), /\(i writes\)/);
  await screen.press('i', 'return');
  assert.deepEqual(typed(link), []);
  await screen.type('one');
  await screen.press('shift+return');
  await screen.type('two');
  assert.equal(draft(screen), 'one\ntwo');
  await screen.press('return');
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~one\ntwo\u001b[201~', '\r']);
  assert.equal(draft(screen), '');
  // The box stays open after a send: its keys are on the line, and none of the chat's.
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  assert.ok(!screen.hints().some((hint) => hint.label === 'write'));
  await screen.press('return', 'up');
  assert.equal(draft(screen), 'second ask');
  await screen.press('up');
  // As it was written, on its own lines.
  assert.equal(draft(screen), 'first\nask');
  await screen.press('up');
  assert.equal(draft(screen), 'first\nask');
  await screen.press('down');
  assert.equal(draft(screen), 'second ask');
  await screen.press('down');
  assert.equal(draft(screen), '');
  await screen.press('escape');
  assert.equal(link.callsOf('terminal-input').length, 2);
  // A click on the box writes in it.
  await screen.click('(i writes)');
  await screen.type('x');
  assert.equal(draft(screen), 'x');
});

test('what is written while a message is on its way stays in the box', async (t) => {
  const first = Promise.withResolvers<null>();
  let writes = 0;
  const link = chatEngine(folder(t), { answers: { 'terminal-input': () => (writes++ ? null : first.promise) } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('one');
  await screen.press('return');
  await screen.type(' two');
  await screen.run(() => first.resolve(null));
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~one\u001b[201~', '\r']);
  assert.equal(draft(screen), ' two');
});

test('what is typed at once after a send is the next message, and no key of the chat, until Escape', async (t) => {
  const link = chatEngine(folder(t));
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('first');
  await screen.press('return');
  await sent(screen);
  await screen.type('tafdu q2');
  assert.equal(draft(screen), 'tafdu q2');
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.press('return');
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~first\u001b[201~', '\r', '\u001b[200~tafdu q2\u001b[201~', '\r']);
  await screen.press('escape', 't');
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('commands, agents and files complete what is written', async (t) => {
  const at = folder(t);
  const link = chatEngine(at);
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('/c');
  assert.match(await screen.frame(), /› \/compact/);
  await screen.press('down');
  assert.match(await screen.frame(), /› \/clear/);
  await screen.press('up', 'down', 'return');
  assert.equal(draft(screen), '/clear ');
  await screen.run(() => screen.hosts.stores.drafts.keep('chat:s1', ''));
  await screen.type('/co');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Does \/compact/);
  await screen.run(() => screen.hosts.stores.drafts.keep('chat:s1', ''));
  await screen.type('/');
  await screen.click('Does /compact.');
  assert.equal(draft(screen), '/compact ');
  await screen.run(() => screen.hosts.stores.drafts.keep('chat:s1', ''));
  await screen.type('@a.t');
  assert.match(await screen.frame(), /› @a\.ts/);
  await screen.press('tab');
  assert.equal(draft(screen), '@a.ts ');
  await screen.type('@b.t');
  await screen.press('return');
  assert.equal(draft(screen), `@a.ts @${at.root}/more/b.ts `);
  await screen.run(() => screen.hosts.stores.drafts.keep('chat:s1', ''));
  await screen.type('ask @rev');
  await screen.press('tab');
  assert.equal(draft(screen), 'ask @reviewer ');
  await screen.press('return');
  await sent(screen);
  assert.match(String(typed(link)[0]), /ask @reviewer\n\(Axiboard agent "reviewer"/);
});

test('with Command suggestions off nothing is listed', async (t) => {
  const link = chatEngine(folder(t), { settings: { commandSuggestions: false } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('/c');
  assert.doesNotMatch(await screen.frame(), /Does \/compact/);
  assert.equal(link.callsOf('get-command-catalog').length, 0);
});

test('a working session says for how long, and can be stopped', async (t) => {
  const link = chatEngine(folder(t), { state: { busy: true } });
  const screen = await showChat(link);
  assert.match(await screen.frame(), /Claude is working · x stops/);
  await screen.run(() => {
    link.emit('cli-busy-state', 's1', false);
    link.emit('cli-busy-state', 's1', true);
  });
  assert.match(await screen.frame(), /Claude is working · \ds · x stops/);
  await screen.press('x');
  await screen.run(() => wait(100));
  await screen.click('is working');
  await screen.run(() => wait(100));
  await screen.press('i');
  assert.match(await screen.frame(), /· ctrl\+x stops/);
  await screen.press('ctrl+x');
  await screen.run(() => wait(100));
  assert.deepEqual(typed(link), ['\u001b', '\u001b', '\u001b']);
});

test('Improve rewrites what is written, and ctrl+z takes it back', async (t) => {
  const link = chatEngine(folder(t), { answers: { 'improve-prompt': { ok: true, text: 'Better words' } } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('fix it');
  await screen.press('ctrl+r');
  await screen.run(() => wait(50));
  assert.match(await screen.frame(), /Rewritten\. ctrl\+z puts your text back\./);
  assert.equal(draft(screen), 'Better words');
  await screen.press('ctrl+z');
  assert.equal(draft(screen), 'fix it');
  assert.deepEqual(link.callsOf('improve-prompt'), [['s1', 'fix it', { runtime: 'claude' }]]);
});

test('Improve asks first where the settings say so, and asks again before it takes the place of a text that changed', async (t) => {
  const run = Promise.withResolvers<unknown>();
  const asks = { ...improver, settings: { ...improver.settings, confirm: true } };
  const link = chatEngine(folder(t), { answers: { 'improve-prompt': () => run.promise, 'get-prompt-improver-settings': asks } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('fix it');
  await screen.press('ctrl+r');
  assert.equal(titleOfDialog(screen), 'Improve this prompt?');
  await answer(screen, false);
  assert.equal(link.callsOf('improve-prompt').length, 0);
  await screen.press('ctrl+r');
  await answer(screen, true);
  await screen.type(' now');
  await screen.run(() => run.resolve({ ok: true, text: 'Better words' }));
  assert.equal(titleOfDialog(screen), 'Replace your text?');
  await answer(screen, false);
  assert.equal(draft(screen), 'fix it now');
  assert.doesNotMatch(await screen.frame(), /Rewritten|Improving/);
});

test('a run of Improve that brings no rewrite says why', async (t) => {
  let turn = 0;
  const failing = (): unknown => (turn++ ? { ok: false } : { ok: false, error: 'CLI not found' });
  const screen = await showChat(chatEngine(folder(t), { answers: { 'improve-prompt': failing } }));
  await screen.press('i');
  await screen.type('fix it');
  for (const why of ['CLI not found', 'The prompt could not be improved']) {
    await screen.press('ctrl+r');
    await screen.run(() => wait(50));
    assert.equal(notice(screen), why);
  }
  assert.equal(draft(screen), 'fix it');
});

test('a run of Improve says so, and is stopped with ctrl+x', async (t) => {
  const run = Promise.withResolvers<unknown>();
  const link = chatEngine(folder(t), { answers: { 'improve-prompt': () => run.promise, 'cancel-prompt-improvement': {}, 'get-prompt-improver-settings': improver } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('fix it');
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /Improving with Claude/);
  await screen.press('ctrl+x');
  assert.equal(link.callsOf('cancel-prompt-improvement').length, 1);
  await screen.run(() => run.resolve({ ok: false, cancelled: true }));
  assert.doesNotMatch(await screen.frame(), /Improving/);
});

test('a session the lists do not have still completes the agents it names, on an engine with no settings', async (t) => {
  const link = chatEngine(folder(t), { answers: { 'get-projects': [] }, options: { missing: ['get-global-settings'] } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('@rev');
  assert.match(await screen.frame(), /› @reviewer/);
  await screen.press('tab');
  await screen.type('x@y');
  assert.equal(draft(screen), '@reviewer x@y');
  assert.equal(link.callsOf('get-global-settings').length, 0);
});

test('a plain terminal has no message box: a message would run as a command', async (t) => {
  const at = folder(t);
  const projects = [{ folder: 'f', projectPath: at.root, sessions: [{ sessionId: 's1', projectPath: at.root, type: 'terminal', name: 'Shell' }] }];
  const link = chatEngine(at, { answers: { 'get-projects': projects } });
  const screen = await showChat(link);
  await screen.press('i', 'return', 'u');
  assert.doesNotMatch(await screen.frame(), /i writes/);
  await screen.press('t');
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('an "@" begins a file only at the start of a word', () => {
  assert.equal(typedFile('see @src/a'), 'src/a');
  assert.equal(typedFile('x@y'), null);
  assert.equal(typedFile('@'), null);
  assert.equal(typedFile('@a b'), null);
  assert.equal(typedFile('none'), null);
});

test('a text takes as many rows as it needs, six at most', () => {
  assert.equal(rowsFor('', 10), 1);
  assert.equal(rowsFor('abcdefghij k', 10), 2);
  assert.equal(rowsFor('a\n'.repeat(20), 10), 6);
  assert.equal(rowsFor('ab', 0), 2);
});
