// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// While typing: the suggestions of the server and the words of the file, the signature of a call, and what a symbol is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useRef, type ReactNode } from 'react';
import type { TextareaRenderable } from '@opentui/core';
import { useCaret } from '../../../src/views/files/code-caret';
import { createFakeLink } from '../../support/fake-link';
import { pressKey } from '../../support/keys';
import { createHosts, renderInShell } from '../../support/render-view';
import { notice, pause } from '../screen';
import { editing, fakeServer, NEVER, SESSION, type Editing } from './code-fake';

const CONTENT = 'const alpha = 1;\n';

/** At the end of the text. */
const atEnd = async (screen: Editing): Promise<void> => {
  await screen.put(CONTENT, true);
};

const completion = (...labels: string[]) => ({ items: labels.map((label) => ({ label, detail: `d-${label}`, documentation: `About ${label}` })) });

test('typing suggests the server items and the words of the file; the keys move, take and close them', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': completion('alloc', 'also') } });
  const screen = await editing(t, server, { content: CONTENT });
  assert.match(await screen.frame(), /\{ \} TypeScript/);
  await atEnd(screen);
  await screen.type('al');
  const frame = await screen.frame();
  assert.match(frame, /› alloc {2}d-alloc[\s\S]*alpha[\s\S]*also/);
  assert.match(frame, /About alloc/);
  await screen.press('down', 'down', 'down', 'up');
  await screen.press('ctrl+n', 'ctrl+p', 'pagedown', 'pageup');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /› /);
  await screen.type('p');
  await screen.press('return');
  assert.equal(screen.text(), `${CONTENT}alpha`);
  await screen.type(' also');
  await screen.command('suggest');
  await screen.press('tab');
  assert.equal(screen.text(), `${CONTENT}alpha also`);
});

test("a server's trigger character asks at once, and a list of many scrolls", async (t) => {
  const labels = Array.from({ length: 12 }, (_, at) => `item${at + 10}`);
  const server = fakeServer({ replies: { 'textDocument/completion': completion(...labels) } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('x.');
  assert.deepEqual(server.of('textDocument/completion').at(-1)?.params['context'], { triggerKind: 2, triggerCharacter: '.' });
  assert.match(await screen.frame(), /item10/);
  await screen.press('up');
  assert.match(await screen.frame(), /item21/);
  assert.doesNotMatch(await screen.frame(), /item10 /);
  await screen.type(' ');
  assert.doesNotMatch(await screen.frame(), /item21/);
});

test('an answer for a text that moved on is dropped, and an incomplete one is asked again', async (t) => {
  // The test answers each question itself, later than a server's usual patience.
  const server = fakeServer({ open: { ...SESSION, timeout: 5000 }, replies: { 'textDocument/completion': NEVER } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('z');
  const [asked] = server.of('textDocument/completion');
  await screen.type(' ');
  await screen.run(() => server.say({ id: asked?.id, result: completion('zebra') }));
  assert.doesNotMatch(await screen.frame(), /zebra/);
  await screen.type('q');
  await screen.run(() => server.say({ id: server.of('textDocument/completion').at(-1)?.id, result: { isIncomplete: true, items: [{ label: 'quux' }] } }));
  assert.match(await screen.frame(), /› quux/);
  const before = server.of('textDocument/completion').length;
  await screen.type('u');
  assert.equal(server.of('textDocument/completion').length, before + 1);
  await screen.run(() => server.say({ id: server.of('textDocument/completion').at(-1)?.id, result: null }));
});

test('with no server the words alone are suggested; Markdown suggests only when asked', async (t) => {
  const server = fakeServer({ open: { unavailable: 'no-server' } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('alpha');
  assert.doesNotMatch(await screen.frame(), /› alpha/, 'a word written out is not offered again');
  await screen.command('suggest');
  assert.match(await screen.frame(), /› alpha[\s\S]*1\/1 {2}enter accept/);
  await screen.press('left');
  const notes = fakeServer({ open: { unavailable: 'no-server' } });
  const markdown = await editing(t, notes, { file: { root: '/w', path: 'a.md' }, content: CONTENT });
  await markdown.put(CONTENT, true);
  await markdown.type('al');
  assert.doesNotMatch(await markdown.frame(), /› alpha/);
  await markdown.command('suggest');
  assert.match(await markdown.frame(), /› alpha/);
});

test('a server that refuses the question leaves the words', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': new Error('busy') } });
  const screen = await editing(t, server, { content: CONTENT, live: true });
  await atEnd(screen);
  await screen.type('al');
  assert.match(await screen.frame(), /› alpha/);
});

test('nothing floats over an editor without the keyboard', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': completion('alloc') } });
  const screen = await editing(t, server, { content: CONTENT, live: false });
  await screen.command('suggest');
  assert.doesNotMatch(await screen.frame(), /alloc/);
});

const SIGNATURES = { signatures: [{ label: 'join(first, rest)', documentation: 'Joins them', parameters: [{ label: 'first' }, { label: 'rest' }] }, { label: 'join(all)' }] };

test('the signature of a call shows as it is written, follows the cursor, and goes', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/signatureHelp': SIGNATURES, 'textDocument/completion': { items: [] } } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('join(');
  assert.match(await screen.frame(), /1\/2 join\(first, rest\)[\s\S]*Joins them/);
  assert.deepEqual(server.of('textDocument/signatureHelp').at(-1)?.params['context'], { triggerKind: 2, isRetrigger: false, triggerCharacter: '(' });
  await screen.press('ctrl+shift+down');
  assert.match(await screen.frame(), /2\/2 join\(all\)/);
  await screen.press('ctrl+shift+up');
  await screen.type(',');
  assert.deepEqual(server.of('textDocument/signatureHelp').at(-1)?.params['context'], { triggerKind: 2, isRetrigger: true, triggerCharacter: ',' });
  await screen.press('left');
  await pause(screen, 400);
  assert.deepEqual(server.of('textDocument/signatureHelp').at(-1)?.params['context'], { triggerKind: 3, isRetrigger: true });
  await screen.press('escape', 'ctrl+shift+down');
  assert.doesNotMatch(await screen.frame(), /join\(first, rest\)/);
});

test('a signature asked for says why it failed; one that is typed fails in silence', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/signatureHelp': new Error('no luck') } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('(');
  assert.equal(notice(screen), undefined);
  await screen.command('signature');
  assert.equal(notice(screen), 'Signature request failed: no luck');
});

/** A server whose answer comes when the test says: the few milliseconds of the fake one would end the wait for it. */
const PATIENT = { ...SESSION, timeout: 60_000 };

test('a signature answered after a newer one was asked for is left', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/signatureHelp': NEVER }, open: PATIENT });
  const screen = await editing(t, server, { content: CONTENT });
  const asked = () => server.of('textDocument/signatureHelp');
  for (let tries = 0; tries < 100 && asked().length < 2; tries += 1) {
    await screen.command('signature');
    await pause(screen, 10);
  }
  const answer = (at: number, label: string): Promise<void> => screen.run(() => server.say({ id: asked().at(at)?.id, result: { signatures: [{ label }] } }));
  await answer(-2, 'old()');
  assert.doesNotMatch(await screen.frame(), /old\(\)/);
  await answer(-1, 'new()');
  assert.match(await screen.frame(), /new\(\)/);
});

test('a hover says what the symbol is until the cursor moves or escape', async (t) => {
  const long = Array.from({ length: 20 }, (_, at) => `line ${at}`).join('\n\n');
  const server = fakeServer({ replies: { 'textDocument/hover': { contents: { kind: 'markdown', value: long } } } });
  const screen = await editing(t, server, { content: CONTENT });
  await screen.command('hover');
  assert.match(await screen.frame(), /line 0/);
  await screen.press('pagedown', 'pageup');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /line 0/);
  await screen.command('hover');
  await screen.press('right');
  assert.doesNotMatch(await screen.frame(), /line 0/);
});

test('a hover with nothing to say, one that fails and one with no server say so', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/hover': null } });
  const screen = await editing(t, server, { content: CONTENT });
  await screen.command('hover');
  assert.equal(notice(screen), 'Nothing to say about this');
  const broken = await editing(t, fakeServer({ replies: { 'textDocument/hover': new Error('broke') } }), { content: CONTENT });
  await broken.command('hover');
  assert.equal(notice(broken), 'broke');
  const none = await editing(t, fakeServer({ capabilities: {} }), { content: CONTENT });
  await none.command('hover');
  assert.equal(notice(none), 'No language server says anything here');
  const moving = fakeServer({ replies: { 'textDocument/hover': NEVER }, open: PATIENT });
  const moved = await editing(t, moving, { content: CONTENT });
  const asked = () => moving.of('textDocument/hover');
  // On a busy computer the server may not have joined yet, and the cursor moves a moment after the key: else the late
  // answer is never given to one that has moved.
  for (let tries = 0; tries < 100 && !asked().length; tries += 1) {
    await moved.command('hover');
    await pause(moved, 10);
  }
  await moved.press('right');
  await pause(moved, 20);
  assert.equal(moved.cursor().col, 1);
  await moved.run(() => moving.say({ id: asked()[0]?.id, result: { contents: 'late' } }));
  assert.doesNotMatch(await moved.frame(), /late/);
});

function NoArea(): ReactNode {
  const area = useRef<TextareaRenderable>(null);
  const caret = useCaret(area, 'as read');
  return <text>{`caret ${caret.cursor} ${caret.text}`}</text>;
}

test('with no textarea the caret stays at the top of the text as read', async (t) => {
  const screen = await renderInShell(<NoArea />, createHosts(createFakeLink(), 'files.editor', {}));
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /caret 0 as read/);
});

test('a server with no signature, no trigger characters or no completion is not asked for them', async (t) => {
  for (const capabilities of [{}, { completionProvider: true }, { completionProvider: { triggerCharacters: '.' }, signatureHelpProvider: true }, { signatureHelpProvider: {} }]) {
    const server = fakeServer({ capabilities });
    const screen = await editing(t, server, { content: CONTENT });
    await atEnd(screen);
    await screen.type('x.(');
    await screen.run(() => screen.probe.code?.signature.step(1));
    // Asked for by name: one with no signature help at all is sent nothing.
    if (!('signatureHelpProvider' in capabilities)) await screen.run(() => screen.probe.code?.signature.ask());
    assert.doesNotMatch(await screen.frame(), /join/);
    assert.equal(server.of('textDocument/signatureHelp').length, 0);
  }
});

test('the list stands over the cursor at the foot of the editor, and a signature under it at the top', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': completion('alloc'), 'textDocument/signatureHelp': { signatures: [{ label: 'only()' }] } } });
  const lines = 'x\n'.repeat(20);
  const screen = await editing(t, server, { content: lines, height: 12 });
  await screen.put(lines, true);
  await screen.type('al');
  assert.match(await screen.frame(), /› alloc[\s\S]*21\s+al/);
  await screen.press('escape');
  await screen.put('x');
  await screen.type('(');
  assert.match(await screen.frame(), /\(x[\s\S]*only\(\)/);
});

test('a suggestion taken and a paste are no typing: the list stays closed and Enter is the text’s', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': completion('alloc', 'allocate') } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('al');
  await screen.press('return');
  assert.equal(screen.text(), `${CONTENT}alloc`);
  assert.doesNotMatch(await screen.frame(), /› /);
  await screen.press('return');
  assert.equal(screen.text(), `${CONTENT}alloc\n`);
  await screen.paste('al');
  assert.equal(screen.text(), `${CONTENT}alloc\nal`);
  assert.doesNotMatch(await screen.frame(), /› /);
});

test('keys that come together, as over a slow line, act on what is there and not on the list as drawn', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': completion('alloc', 'also', 'alt') } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('al');
  // Written on before the screen was drawn again: Enter is a new line, and what was typed stays.
  await screen.type('x\r');
  assert.equal(screen.text(), `${CONTENT}alx\n`);
  await screen.type('al');
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'down');
    pressKey(screen.setup.mockInput, 'down');
    pressKey(screen.setup.mockInput, 'return');
  });
  // alloc, alpha, also: two steps down from the first.
  assert.equal(screen.text(), `${CONTENT}alx\nalso`);
});

test('the list closes when the cursor goes elsewhere, and opens for a new word typed at once', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': completion('alloc') } });
  const screen = await editing(t, server, { content: CONTENT });
  await atEnd(screen);
  await screen.type('al');
  await screen.press('left');
  assert.doesNotMatch(await screen.frame(), /› /);
  await screen.press('right');
  await screen.type('l');
  assert.match(await screen.frame(), /› alloc/);
  // The space and the word in one go: the list of the word before gives way to a new one, its word "all" among it.
  await screen.type(' al');
  assert.match(await screen.frame(), /› all[\s\S]*alloc/);
});
