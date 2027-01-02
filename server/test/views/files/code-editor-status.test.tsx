// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language server's state, the errors and warnings in the gutter, on the line and in their list, and the syntax
// errors of a file with no server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { createHosts, renderInShell } from '../../support/render-view';
import { answer, notice, pause, titleOfDialog } from '../screen';
import { Bare, editing, fakeServer, SESSION, type Probe } from './code-fake';

const CONTENT = 'const a = 1;\nconst b = 2;\n';

const at = (line: number, character: number) => ({ start: { line, character }, end: { line, character } });
const PROBLEMS = [
  { range: at(1, 6), severity: 2, message: 'b is never used', source: 'ts' },
  { range: at(0, 6), severity: 1, message: 'a is wrong\nvery wrong' },
];

test("the server's errors and warnings show in the gutter, on their line and in a list", async (t) => {
  const server = fakeServer();
  const screen = await editing(t, server, { content: CONTENT });
  await screen.command('next-problem');
  assert.equal(notice(screen), 'No problems');
  await screen.command('problems');
  assert.equal(notice(screen), 'No problems');
  await screen.run(() => server.publish(PROBLEMS));
  const frame = await screen.frame();
  assert.match(frame, /1\s*E\s+const a = 1;/);
  assert.match(frame, /2\s*W\s+const b = 2;/);
  assert.match(frame, /1 error, 1 warning/);
  assert.match(frame, /E a is wrong very wrong/);
  const row = (): number => screen.cursor().row;
  await screen.command('next-problem');
  assert.deepEqual(screen.cursor(), { row: 0, col: 6 });
  await screen.command('next-problem');
  assert.equal(row(), 1);
  assert.match(await screen.frame(), /W b is never used \(ts\)/);
  await screen.command('previous-problem');
  assert.equal(row(), 0);
  await screen.command('problems');
  assert.equal(titleOfDialog(screen), 'Problems: 2');
  assert.match(await screen.frame(), /E {2}a is wrong very wrong[\s\S]*W {2}b is never used[\s\S]*line 2 · ts/);
  await answer(screen, '1');
  assert.equal(row(), 1);
  await screen.command('problems');
  await answer(screen, null);
});

test('a file with no server shows the syntax errors of its language, as it is written', async (t) => {
  const screen = await editing(t, fakeServer({ open: { unavailable: 'no-server' } }), { file: { root: '/w', path: 'a.json' }, content: '{"a": 1}\n' });
  await pause(screen, 600);
  assert.doesNotMatch(await screen.frame(), /\d errors?/);
  await screen.type('x');
  await pause(screen, 600);
  assert.match(await screen.frame(), /\d errors?/);
});

test('the text goes to the server a moment after it changes, and the file is closed with the editor', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/completion': null } });
  const screen = await editing(t, server, { content: CONTENT });
  await screen.type('x');
  await pause(screen, 300);
  assert.deepEqual(server.of('textDocument/didChange').at(-1)?.params['contentChanges'], [{ text: `x${CONTENT}` }]);
  await screen.run(() => server.say({ method: 'window/showMessage', params: { type: 1, message: 'No tsconfig' } }));
  assert.equal(notice(screen), 'No tsconfig');
  await screen.run(() => server.state('indexing', 'Reading'));
  assert.match(await screen.frame(), /\{ \} TypeScript …/);
  await screen.destroy();
  assert.equal(server.of('textDocument/didClose').length, 1);
});

test('a server that is not installed says how to install it, and where its project sets it', async (t) => {
  const server = fakeServer({ open: { unavailable: 'not-installed', label: 'Go', install: 'go install x', command: 'gopls', projectId: 'p1' }, requests: { 'set-language-servers': { ok: true, on: false } } });
  const screen = await editing(t, server, { content: CONTENT });
  assert.match(await screen.frame(), /\{ \} Go \(not installed\) {2}Go: not installed: go install x/);
  await screen.command('language-server-install');
  assert.match(notice(screen) ?? '', /clipboard|cannot copy/);
  await screen.command('language-servers');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.language-servers', target: { projectId: 'p1' } });
  await screen.command('language-servers-off');
  assert.deepEqual(server.link.callsOf('set-language-servers'), [[false]]);
  server.link.answer('set-language-servers', { ok: false, error: 'read only' });
  await screen.command('language-servers-off');
  assert.equal(notice(screen), 'read only');
});

test('where the line is narrow, the command that installs the server wraps, and is read to its end', async (t) => {
  const install = 'npm install -g pyright   (or: pip install basedpyright)';
  const screen = await editing(t, fakeServer({ open: { unavailable: 'not-installed', label: 'Python', install, command: 'pyright', projectId: 'p1' } }), { content: CONTENT, width: 60 });
  assert.match((await screen.frame()).replaceAll(/\s+/g, ' '), /\(or: pip install basedpyright\)/);
});

test('a server left out for too many can be started, and the settings change asks again', async (t) => {
  let open: unknown = { unavailable: 'too-many', label: 'Rust' };
  const server = fakeServer({ computer: { 'lsp-open': () => open } });
  const screen = await editing(t, server, { content: CONTENT });
  assert.match(await screen.frame(), /\{ \} Rust \(paused\) {2}Rust: not started: too many language servers are running/);
  await screen.command('language-server-start');
  assert.equal(server.link.callsOf('lsp-open').length, 2);
  open = { unavailable: 'error', error: 'spawn failed' };
  await screen.run(() => server.link.emit('language-servers-changed', true));
  assert.match(await screen.frame(), /\{ \} Language server ⚠ {2}Language server: spawn failed/);
  open = { unavailable: 'switched-off' };
  await screen.run(() => server.link.emit('language-servers-changed', false));
  assert.doesNotMatch(await screen.frame(), /spawn failed/);
  assert.ok(!screen.titles().includes('Turn Language Servers Off'));
  open = null;
  await screen.run(() => server.link.emit('language-servers-changed', true));
  assert.doesNotMatch(await screen.frame(), /\{ \}/);
});

test('a running server is restarted, and says when it cannot be', async (t) => {
  const server = fakeServer();
  const screen = await editing(t, server, { content: CONTENT });
  await screen.command('language-server-restart');
  assert.deepEqual(server.link.callsOf('lsp-restart'), [['lsp-1']]);
  assert.equal(notice(screen), undefined);
  server.link.answer('lsp-restart', { error: 'No such language server' });
  await screen.command('language-server-restart');
  assert.equal(notice(screen), 'No such language server');
  server.link.answer('lsp-restart', () => Promise.reject(new Error('gone')));
  await screen.command('language-server-restart');
  assert.equal(notice(screen), 'gone');
});

test('an engine that cannot open a server leaves the editor with none, and says nothing', async (t) => {
  const server = fakeServer();
  server.link.answer('lsp-open', () => Promise.reject(new Error('Not available')));
  const screen = await editing(t, server, { content: CONTENT });
  assert.equal(notice(screen), undefined);
  assert.doesNotMatch(await screen.frame(), /\{ \}/);
});

const NOTHING = (): Probe => ({ code: null, area: null, jumped: 0, saved: 0 });

/** Takes one of the two editors off the screen. */
let closeOne: (which: 'first' | 'second') => void;

function Twice({ first, second }: Readonly<{ first: Probe; second: Probe }>): ReactNode {
  const [shown, setShown] = useState({ first: true, second: true });
  closeOne = (which) => setShown((was) => ({ ...was, [which]: false }));
  return (
    <box flexDirection="column" flexGrow={1}>
      {shown.first ? <Bare probe={first} options={{ content: CONTENT }} /> : null}
      {shown.second ? <Bare probe={second} options={{ content: CONTENT }} /> : null}
    </box>
  );
}

test('a second editor of a file waits for the first to let the server go', async (t) => {
  const server = fakeServer({ open: { ...SESSION, state: undefined } });
  const second = NOTHING();
  const screen = await renderInShell(<Twice first={NOTHING()} second={second} />, createHosts(server.link, 'files.editor', {}), { height: 30 });
  t.after(() => screen.destroy());
  await pause(screen, 30);
  const stateOfSecond = (): unknown => second.code?.server.status?.state;
  assert.equal(stateOfSecond(), 'elsewhere');
  await screen.run(() => closeOne('first'));
  assert.equal(stateOfSecond(), 'starting');
  assert.equal(server.of('textDocument/didOpen').length, 2);
});

test('a second editor that closes first stops waiting', async (t) => {
  const server = fakeServer();
  const screen = await renderInShell(<Twice first={NOTHING()} second={NOTHING()} />, createHosts(server.link, 'files.editor', {}), { height: 30 });
  t.after(() => screen.destroy());
  await pause(screen, 30);
  await screen.run(() => closeOne('second'));
  await screen.run(() => closeOne('first'));
  assert.equal(server.of('textDocument/didOpen').length, 1);
  assert.equal(server.of('textDocument/didClose').length, 1);
});

test('an answer to an opening that was given up is dropped', async (t) => {
  const answers: ((value: unknown) => void)[] = [];
  const server = fakeServer({ computer: { 'lsp-open': () => new Promise((resolve) => answers.push(resolve)) } });
  const screen = await editing(t, server, { content: CONTENT });
  await screen.run(() => server.link.emit('language-servers-changed', true));
  await screen.run(() => answers[0]?.(SESSION));
  assert.doesNotMatch(await screen.frame(), /\{ \}/);
  await screen.run(() => answers[1]?.(SESSION));
  assert.match(await screen.frame(), /\{ \} TypeScript/);
});

test('a server that stopped leaves no problem behind, and can be started again', async (t) => {
  const server = fakeServer();
  const screen = await editing(t, server, { content: CONTENT });
  await screen.run(() => server.publish(PROBLEMS));
  await screen.run(() => server.state('stopped', 'Stopped: no file open for a while'));
  const frame = await screen.frame();
  assert.match(frame, /\{ \} TypeScript \(stopped\)/);
  assert.doesNotMatch(frame, /1 error/);
  assert.ok(!screen.titles().includes('Restart Language Server'));
  await screen.command('language-server-start');
  assert.equal(server.link.callsOf('lsp-open').length, 2);
});

test('with something over the text, nothing here acts on it', async (t) => {
  const screen = await editing(t, fakeServer(), { content: CONTENT, busy: true });
  assert.deepEqual(screen.titles(), []);
});

test('what a server says is shown as text', async (t) => {
  const server = fakeServer();
  const screen = await editing(t, server, { content: CONTENT });
  await screen.run(() => server.say({ method: 'window/showMessage', params: { type: 1, message: '\u001b[31mred\u001b[0m\u0007' } }));
  assert.equal(notice(screen), 'red');
});
