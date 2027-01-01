// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files and pictures that go with a message: picked, written, dropped or pasted on the chat, shown, taken off and sent.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createElement, type ReactNode } from 'react';
import { MAX_ATTACHMENT_BYTES } from '@axiboard/shared/attachment-paste';
import { useAttachments, type Attachments } from '../../src/views/sessions/chat-files';
import { useShell } from '../../src/ui/hooks';
import { png } from '../support/png';
import { createHosts, renderInShell } from '../support/render-view';
import { chatEngine, draft, folder, sent, showChat, typed } from './support/chat';
import { wait } from './support/pick';

const files = (screen: { hosts: { stores: { drafts: { read: (key: string) => string } } } }): string => screen.hosts.stores.drafts.read('chat-files:s1');

test('files are picked, shown with their size, taken off and sent with the message', async (t) => {
  const at = folder(t);
  const link = chatEngine(at);
  const screen = await showChat(link);
  await screen.press('u', 'return');
  assert.match(await screen.frame(), /⎘ a\.ts · 4 B ✕/);
  await screen.press('i', 'ctrl+o');
  await screen.type('shot');
  await screen.press('return');
  await screen.run(() => wait(100));
  assert.match(await screen.frame(), /⎘ shot\.png/);
  assert.deepEqual(JSON.parse(files(screen)), [at.code, at.shot]);
  await screen.press('ctrl+g', 'escape', 'ctrl+g', 'return');
  assert.deepEqual(JSON.parse(files(screen)), [at.shot]);
  await screen.press('ctrl+o', 'escape');
  await screen.click('✕');
  assert.equal(files(screen), '');
  assert.ok(!screen.hints().some((hint) => hint.label === 'remove file'));
  await screen.press('ctrl+o', 'return');
  await screen.type('look');
  await screen.press('ctrl+s');
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~look \u001b[201~', `\u001b[200~${at.code}\u001b[201~`, '\r']);
  assert.equal(files(screen), '');
});

test('a file that is not there is said', async (t) => {
  const at = folder(t);
  const link = chatEngine(at);
  const screen = await showChat(link);
  await screen.press('u');
  await screen.type('/nowhere/x');
  await screen.press('return');
  assert.match(await screen.frame(), /there is no such file/);
  assert.equal(files(screen), '');
});

test('a dropped file and a pasted picture go with the message, and other text is written', async (t) => {
  const at = folder(t);
  const link = chatEngine(at, { answers: { 'save-session-attachment': { ok: true, path: at.shot } } });
  const screen = await showChat(link);
  await screen.paste(`'${at.code}'`);
  assert.deepEqual(JSON.parse(files(screen)), [at.code]);
  await screen.paste(`data:image/png;base64,${png(2, 2)}`);
  await screen.run(() => wait(100));
  assert.deepEqual(JSON.parse(files(screen)), [at.code, at.shot]);
  assert.deepEqual(link.callsOf('save-session-attachment'), [['s1', 'pasted-image.png', png(2, 2)]]);
  await screen.press('i');
  await screen.paste('plain words');
  assert.equal(draft(screen), 'plain words');
  link.answer('save-session-attachment', { ok: true });
  await screen.paste(`data:image/png;base64,${png(2, 2)}`);
  await screen.run(() => wait(100));
  assert.match(await screen.frame(), /The computer did not save the file/);
});

test('a message waits for a pasted picture that is still being saved', async (t) => {
  const at = folder(t);
  const save = Promise.withResolvers<unknown>();
  const link = chatEngine(at, { answers: { 'save-session-attachment': () => save.promise } });
  const screen = await showChat(link);
  await screen.press('i');
  await screen.type('see');
  await screen.paste(`data:image/png;base64,${png(2, 2)}`);
  assert.match(await screen.frame(), /Saving the picture…/);
  await screen.press('return');
  await sent(screen);
  assert.deepEqual(typed(link), []);
  await screen.run(() => save.resolve({ ok: true, path: at.shot }));
  await screen.run(() => wait(50));
  assert.doesNotMatch(await screen.frame(), /Saving/);
  await screen.press('return');
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~see \u001b[201~', `\u001b[200~${at.shot}\u001b[201~`, '\r']);
});

test('on a low screen many files are named alone, a few of them and how many more', async (t) => {
  const at = folder(t);
  const screen = await showChat(chatEngine(at), { width: 80, height: 24 });
  const many = Array.from({ length: 8 }, (_, n) => join(at.root, `${n}.png`));
  for (const path of many) writeFileSync(path, Buffer.from(png(4, 4), 'base64'));
  await screen.run(() => screen.hosts.stores.drafts.keep('chat-files:s1', JSON.stringify(many)));
  const frame = await screen.frame();
  assert.match(frame, /⎘ 0\.png/);
  assert.match(frame, /\+2 more: ctrl\+g removes one/);
  assert.doesNotMatch(frame, /⎘ 7\.png/);
});

test('with Attachments off nothing goes with a message but its text', async (t) => {
  const at = folder(t);
  const link = chatEngine(at, { settings: { chatAttachments: false } });
  const screen = await showChat(link);
  await screen.run(() => screen.hosts.stores.drafts.keep('chat-files:s1', JSON.stringify([at.code])));
  assert.doesNotMatch(await screen.frame(), /⎘/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'attach'));
  await screen.paste(`'${at.code}'`);
  await screen.press('i');
  assert.ok(!screen.hints().some((hint) => hint.label === 'attach'));
  await screen.type('hi');
  await screen.press('return');
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~hi\u001b[201~', '\r']);
  // What was attached before is kept for when they are on again.
  assert.equal(files(screen), JSON.stringify([at.code]));
});

test('a file that is gone or too large has no picture, and a paste is not taken while the chat has no keyboard', async (t) => {
  const at = folder(t);
  const big = join(at.root, 'big.png');
  writeFileSync(big, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1));
  const link = chatEngine(at);
  const screen = await showChat(link, { focused: false });
  await screen.paste(`'${at.code}'`);
  assert.equal(files(screen), '');
  await screen.run(() => screen.hosts.stores.drafts.keep('chat-files:s1', JSON.stringify(['/nowhere/x', big])));
  const frame = await screen.frame();
  assert.match(frame, /⎘ x · gone/);
  assert.match(frame, /⎘ big\.png · 8\.0 MB/);
});

test('a picture too large to save is said', async (t) => {
  const at = folder(t);
  const link = chatEngine(at);
  const hosts = createHosts(link, 'sessions.chat', { sessionId: 's1' });
  let held: Attachments | undefined;
  function Probe(): ReactNode {
    const { dialogs } = useShell();
    held = useAttachments({ link, dialogs, sessionId: 's1' });
    return null;
  }
  const screen = await renderInShell(createElement(Probe), hosts);
  await screen.run(() => held?.save({ name: 'huge.png', bytes: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1) }));
  assert.match(await screen.frame(), /huge\.png: Too large/);
  assert.equal(link.callsOf('save-session-attachment').length, 0);
  await screen.run(() => held?.add([at.code, '/nowhere/x']));
  assert.deepEqual(held?.paths, [at.code]);
  await screen.run(() => held?.add(['/tmp/a\u0001b']));
  assert.match(await screen.frame(), /that file name cannot be sent/);
  await screen.destroy();
});
