// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program around the interface: its command line, what goes to its log, what it keeps, its way out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { parseArgs, terminalProblem } from '../../src/ui/cli';
import { createLifecycle, type ProcessLike } from '../../src/ui/lifecycle';
import { guardOutput, LOG_BYTES, openLog } from '../../src/ui/output-guard';
import { PREFIX } from '../../src/ui/prefix';
import { createPreferences } from '../../src/ui/preferences';

function folder(context: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-shell-'));
  context.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}

const later = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('the command line runs, helps, says its version, and says what it does not know', () => {
  assert.deepEqual(parseArgs([]), { kind: 'run' });
  assert.deepEqual(parseArgs(['-h']), { kind: 'help' });
  assert.deepEqual(parseArgs(['--help']), { kind: 'help' });
  assert.deepEqual(parseArgs(['-v']), { kind: 'version' });
  assert.deepEqual(parseArgs(['--version']), { kind: 'version' });
  assert.deepEqual(parseArgs(['--attach']), { kind: 'attach' });
  assert.deepEqual(parseArgs(['--attach', 'now']), { kind: 'wrong', argument: 'now' });
  // With no option among them, they are files; run() says which is not there.
  assert.deepEqual(parseArgs(['a.md', 'b.md']), { kind: 'run', files: ['a.md', 'b.md'] });
  assert.deepEqual(parseArgs(['a.md', '--attach']), { kind: 'wrong', argument: 'a.md' });
  assert.deepEqual(parseArgs(['--help', 'me']), { kind: 'wrong', argument: 'me' });
  assert.deepEqual(parseArgs(['-h', '-v']), { kind: 'wrong', argument: '-h' });
});

test('a terminal that cannot show the interface is named', () => {
  const good = { term: 'xterm-256color', input: true, output: true };
  assert.equal(terminalProblem(good), null);
  assert.match(terminalProblem({ ...good, input: false }) ?? '', /interactive terminal/);
  assert.match(terminalProblem({ ...good, output: undefined }) ?? '', /interactive terminal/);
  assert.match(terminalProblem({ ...good, term: 'dumb' }) ?? '', /"dumb"/);
  assert.match(terminalProblem({ ...good, term: undefined }) ?? '', /not set/);
});

test('while guarded, what is written to stdout and stderr goes to the log', async () => {
  const written: string[] = [];
  type Write = (chunk: string | Uint8Array, encoding?: unknown, done?: unknown) => boolean;
  const real: Write = () => true;
  const output: { stdout: { write: Write }; stderr: { write: Write } } = { stdout: { write: real }, stderr: { write: real } };
  const giveBack = guardOutput([output.stdout, output.stderr], (text) => written.push(text));
  let done = 0;
  const count = (): void => {
    done += 1;
  };
  const { write } = output.stdout;
  assert.equal(write('one'), true);
  write(Buffer.from('two'), count);
  write('three', 'utf8', count);
  await later();
  assert.deepEqual([written, done], [['one', 'two', 'three'], 2]);
  giveBack();
  assert.equal(output.stdout.write, real);
  assert.equal(output.stderr.write, real);
});

test('the log starts over when it is too big, and a log that cannot be written is left', (context) => {
  const root = folder(context);
  const file = path.join(root, 'logs', 'interface.log');
  openLog(file)('a');
  openLog(file)('b');
  assert.equal(fs.readFileSync(file, 'utf8'), 'ab');
  fs.writeFileSync(file, 'x'.repeat(LOG_BYTES + 1));
  openLog(file)('new');
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  const log = openLog(path.join(root, 'logs', 'taken'));
  fs.mkdirSync(path.join(root, 'logs', 'taken'));
  log('lost');
});

test('the prefix key is kept in the data folder; anything else is ctrl+]', (context) => {
  const file = path.join(folder(context), 'server', 'interface.json');
  const read = (): string => createPreferences(file).get(PREFIX);
  const write = (prefix: string): void => {
    const preferences = createPreferences(file);
    preferences.set(PREFIX, prefix);
    preferences.kept.flush();
  };
  assert.equal(read(), 'ctrl+]');
  write('ctrl+a');
  assert.equal(read(), 'ctrl+a');
  write('Ctrl+B');
  assert.equal(read(), 'ctrl+b');
  // As a terminal without the kitty protocol sends them, these are enter, tab and escape.
  for (const taken of ['ctrl+m', 'ctrl+i', 'ctrl+[']) {
    write(taken);
    assert.equal(read(), 'ctrl+]', taken);
  }
  for (const stored of ['{"prefix":"a"}', '{"prefix":1}', '{}', 'null', 'not json']) {
    fs.writeFileSync(file, stored);
    assert.equal(read(), 'ctrl+]', stored);
  }
});

function fakeProcess() {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const exits: number[] = [];
  const errors: string[] = [];
  const proc: ProcessLike = {
    on: (event, listener) => listeners.set(event, listener),
    exit: (code) => {
      exits.push(code);
    },
    stderr: { write: (text) => errors.push(text) },
  };
  const send = async (event: string, ...args: unknown[]): Promise<void> => {
    listeners.get(event)?.(...args);
    await later();
    await later();
  };
  return { proc, listeners, exits, errors, send };
}

test('a signal gives the screen back, then stops the engine, once', async () => {
  const { proc, listeners, exits, send } = fakeProcess();
  const lifecycle = createLifecycle(proc);
  const order: string[] = [];
  lifecycle.parts.restore = () => {
    order.push('restore');
  };
  lifecycle.parts.stop = () => {
    order.push('stop');
    return Promise.resolve();
  };
  lifecycle.listen();
  assert.deepEqual([...listeners.keys()], ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT', 'uncaughtException', 'unhandledRejection', 'exit']);
  await send('SIGTERM');
  await send('SIGHUP');
  await send('exit');
  assert.deepEqual([order, exits], [['restore', 'stop'], [0]]);
});

test('an error before the start ends the program; after it, the error is only said', async () => {
  const early = fakeProcess();
  createLifecycle(early.proc).listen();
  await early.send('uncaughtException', new Error('boom'));
  assert.match(early.errors.join(''), /Error: boom/);
  assert.deepEqual(early.exits, [1]);

  const bare = fakeProcess();
  createLifecycle(bare.proc).listen();
  const stackless = new Error('no stack');
  delete stackless.stack;
  await bare.send('unhandledRejection', stackless);
  assert.equal(bare.errors.join(''), 'no stack\n');

  const late = fakeProcess();
  const lifecycle = createLifecycle(late.proc);
  const said: unknown[] = [];
  lifecycle.parts.report = (error) => said.push(error);
  lifecycle.listen();
  await late.send('unhandledRejection', 'plain');
  assert.deepEqual([said, late.exits], [['plain'], []]);

  const text = fakeProcess();
  createLifecycle(text.proc).listen();
  await text.send('uncaughtException', 'only words');
  assert.equal(text.errors.join(''), 'only words\n');
});

test('a screen or an engine that does not let go does not keep the program', async () => {
  const { proc, exits, errors } = fakeProcess();
  const lifecycle = createLifecycle(proc, 5);
  lifecycle.parts.restore = () => Promise.reject(new Error('terminal gone'));
  lifecycle.parts.stop = () => new Promise<void>(() => undefined);
  await lifecycle.shutdown(0);
  assert.deepEqual(exits, [0]);

  const failing = fakeProcess();
  const other = createLifecycle(failing.proc);
  other.parts.stop = () => Promise.reject(new Error('database busy'));
  await other.shutdown(0);
  assert.match(failing.errors.join(''), /did not stop in order: database busy/);
  assert.deepEqual([failing.exits, errors], [[0], []]);
});

test('what takes the place of the exit runs last, unless a signal asks the program to be gone', async () => {
  const restart = fakeProcess();
  const lifecycle = createLifecycle(restart.proc);
  const order: string[] = [];
  lifecycle.parts.stop = () => {
    order.push('stop');
    return Promise.resolve();
  };
  lifecycle.parts.last = (code) => {
    order.push(`last ${code}`);
    return 7;
  };
  await lifecycle.shutdown(0);
  assert.deepEqual([order, restart.exits], [['stop', 'last 0'], [7]]);

  const signalled = fakeProcess();
  const other = createLifecycle(signalled.proc);
  other.listen();
  other.parts.last = () => assert.fail('no restart after a signal');
  await signalled.send('SIGTERM');
  assert.deepEqual(signalled.exits, [0]);
});
