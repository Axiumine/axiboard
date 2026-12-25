// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program that sees the screen of a Mac, and uses its mouse and keyboard
// (mac/screen), built and started for real: the channel, whose permission it asks for, and whom it obeys. Its limits
// are in screen-mac-limits.test.js. It takes a Mac with Xcode's tools and half a
// minute, so only when asked:
//
//   AXIBOARD_TEST_SCREEN=1 node testing/run-node-tests.mjs test/screen-mac-program.test.js
//
// Nothing is looked at, moved or typed, and nothing is asked of the user: the program is signed
// here with an id that has no permission, and stops before it asks for one.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const srcPaths = require('../testing/paths');
const { buildScreenProgram } = require('../scripts/after-pack-screen');

const skip = process.platform === 'darwin' && process.env.AXIBOARD_TEST_SCREEN === '1' ? false : 'only on a Mac, with AXIBOARD_TEST_SCREEN=1';
/** Of a test package, which has the mouse and the keyboard, and of a version for everyone, which has none on a Mac yet. */
const [ID, FOR_EVERYONE] = ['com.axiumine.axiboard.check.test', 'com.axiumine.axiboard.check'];
let folder = '';
let program = '';
let app = '';
/** @type {{ program: string; app: string }} */
let everyone;

const sign = (what, id, ...options) => execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--identifier', id, ...options, what], { stdio: 'ignore' });

before(() => {
  if (skip) return;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-program-'));
  const built = buildScreenProgram(folder, { name: 'Axiboard-Check', id: ID, version: '0.0.1' });
  const other = path.join(folder, 'everyone', path.basename(built));
  fs.cpSync(built, other, { recursive: true });
  execFileSync('/usr/bin/plutil', ['-replace', 'CFBundleIdentifier', '-string', `${FOR_EVERYONE}.screen`, path.join(other, 'Contents', 'Info.plist')]);
  ({ program, app } = signed(built, ID));
  everyone = signed(other, FOR_EVERYONE);
});
/** The program and what plays the app: Node, with the name of the app in its signature. */
function signed(built, id) {
  sign(built, `${id}.screen`, '--options', 'runtime', '--entitlements', path.join(__dirname, '..', 'build', 'entitlements.mac.screen.plist'));
  const player = path.join(path.dirname(built), 'app');
  fs.copyFileSync(process.execPath, player);
  sign(player, id);
  return { program: path.join(built, 'Contents', 'MacOS', 'axiboard-screen'), app: player };
}
after(() => { if (folder) fs.rmSync(folder, { recursive: true, force: true }); });

/** Has `by` start the program, send it these bytes and wait; answers what it said and how it ended. The channel is closed once each was answered: a Mac at work may take its time. */
function talk(by, sent, { close = true, to = program } = {}) {
  const script = `
    const child = require('node:child_process').spawn(${JSON.stringify(to)}, [], { stdio: ['pipe', 'pipe', 'inherit'], env: {} });
    const said = [];
    child.stdout.on('data', (chunk) => said.push(chunk));
    child.stdin.on('error', () => {});
    child.stdin.write(Buffer.from(${JSON.stringify(sent.toString('base64'))}, 'base64'));
    const responsible = () => require('node:child_process').execFileSync('/bin/ps', ['-o', 'command=', '-p', String(child.pid)], { encoding: 'utf8' }).trim();
    const count = (bytes) => { let [at, count] = [0, 0]; while (at + 8 <= bytes.length) { at += 8 + bytes.readUInt32BE(at) + bytes.readUInt32BE(at + 4); if (at <= bytes.length) count += 1; } return count; };
    const wanted = count(Buffer.from(${JSON.stringify(sent.toString('base64'))}, 'base64'));
    let line = '';
    const watch = setInterval(() => {
      if (count(Buffer.concat(said)) < wanted) return;
      clearInterval(watch);
      try { line = responsible(); } catch {}
      if (${String(close)}) child.stdin.end();
    }, 100);
    const late = setTimeout(() => child.kill('SIGKILL'), 20000);
    child.on('close', (status, signal) => { clearInterval(watch); clearTimeout(late); console.log(JSON.stringify({ status, signal, line, said: Buffer.concat(said).toString('base64') })); });`;
  const { stdout, stderr } = spawnSync(by, ['-e', script], { encoding: 'utf8' });
  assert.equal(stderr, '');
  const { said, ...ended } = JSON.parse(stdout);
  return { ...ended, answers: answersIn(Buffer.from(said, 'base64')) };
}

function answersIn(bytes) {
  const answers = [];
  for (let at = 0; at < bytes.length;) {
    const [head, body] = [bytes.readUInt32BE(at), bytes.readUInt32BE(at + 4)];
    answers.push(JSON.parse(bytes.toString('utf8', at + 8, at + 8 + head)));
    at += 8 + head + body;
  }
  return answers;
}

const frames = (...commands) => Buffer.concat(commands.map((command) => {
  const head = Buffer.from(JSON.stringify(command));
  const lengths = Buffer.alloc(8);
  lengths.writeUInt32BE(head.length);
  return Buffer.concat([lengths, head]);
}));

test('it answers the app, for as long as the app is there, and looks at nothing by itself', { skip }, () => {
  const { status, line, answers } = talk(app, frames(
    { id: 1, do: 'hello', version: 1 }, { id: 2, do: 'windows' }, { id: 3, do: 'allow', app: 'Finder' }, { id: 4, do: 'look', window: '1' },
    { id: 5, do: 'look-at-display' }, { id: 6, do: 'press', key: 'a' }, { id: 7, do: 'stop' }));
  assert.equal(status, 0, 'it ends with the channel');
  // It was started again as responsible for itself, in the same process.
  assert.match(line, /--responsible-for-itself$/);
  const [hello, windows, ...others] = answers;
  assert.deepEqual(hello, { id: 1, ok: true, version: 1, can: ['see', 'act'] });
  assert.ok(windows.windows.length > 0);
  assert.ok(windows.windows.every(({ title }) => title === undefined), 'no titles before it is unlocked');
  // The screen may be locked while this runs, and that is said first.
  const isShut = why => ['not-unlocked', 'screen-locked'].includes(why);
  assert.deepEqual(others.map(({ id, ok, why }) => [id, ok, isShut(why) || why]), [[3, false, true], [4, false, true], [5, false, true], [6, false, 'unknown'], [7, true, undefined]]);
});

test('it moves and types nothing without the permission of macOS and the yes of the user, and tells whose window is where', { skip }, () => {
  const at = { x: 300, y: 300 };
  const { answers } = talk(app, frames(
    { id: 1, do: 'hello', version: 1 }, { id: 10, do: 'let-go' }, { id: 2, do: 'begin', apps: ['Numbers'], seconds: 60 }, { id: 3, do: 'act', act: { act: 'click', at, button: 'left', times: 1 }, on: { id: '1', app: 'Numbers' } },
    { id: 4, do: 'what-is', at }, { id: 5, do: 'let-go' }, { id: 6, do: 'copies' }, { id: 7, do: 'front' }, { id: 8, do: 'under', at }, { id: 9, do: 'end' }));
  const by = new Map(answers.map(({ id, ...answer }) => [id, answer]));
  assert.deepEqual(by.get(2), { ok: false, why: 'no-accessibility' });
  assert.deepEqual(by.get(3), { ok: true, act: { done: false, why: 'stopped', did: 0 } });
  for (const id of [4, 7, 9]) assert.deepEqual(by.get(id), { ok: true }, String(id));
  // Only the first thing that is asked may be that, and it says when it could not.
  assert.deepEqual([by.get(10), by.get(5)], [{ ok: false, why: 'no-accessibility' }, { ok: false, why: 'not-allowed' }]);
  assert.equal(typeof by.get(6).copies, 'number');
  const { target } = by.get(8);
  assert.match(target.id, /^\d+$/);
  assert.equal(target.title, undefined);
});

test('that of a version for everyone has no mouse and no keyboard yet, asks nobody for them, and sees as the other does', { skip }, () => {
  const { answers } = talk(everyone.app, frames(
    { id: 1, do: 'hello', version: 1 }, { id: 2, do: 'unlock-hands', code: '417' }, { id: 3, do: 'begin', apps: ['Numbers'], seconds: 60 }, { id: 4, do: 'let-go' },
    { id: 5, do: 'under', at: { x: 300, y: 300 } }, { id: 6, do: 'unlock', code: '417' }, { id: 7, do: 'windows' }), { to: everyone.program });
  const by = new Map(answers.map(({ id, ...answer }) => [id, answer]));
  assert.deepEqual(by.get(1), { ok: true, version: 1, can: ['see'] });
  for (const id of [2, 3, 4, 5]) assert.deepEqual(by.get(id), { ok: false, why: 'unknown' }, String(id));
  assert.deepEqual(by.get(6), { ok: false, why: 'no-permission' });
  assert.ok(by.get(7).windows.length > 0);
});

test('the permission of whoever starts it is not its own', { skip }, () => {
  const { answers } = talk(app, frames({ id: 1, do: 'hello', version: 1 }, { id: 2, do: 'unlock', code: '417' }));
  assert.deepEqual(answers.at(-1), { id: 2, ok: false, why: 'no-permission' });
});

test('the app\'s end of the channel and this one understand each other', { skip }, () => {
  const ours = path.join(folder, 'mac-program.js');
  require('esbuild').buildSync({ entryPoints: [srcPaths.file('src/main/screen/mac-program')], bundle: true, platform: 'node', format: 'cjs', outfile: ours });
  const script = `
    const { MacProgram, startProgram, whyOf } = require(${JSON.stringify(ours)});
    const program = new MacProgram({ start: () => startProgram(${JSON.stringify(program)}), stopped: () => {}, touched: () => {}, isDebugged: () => false });
    (async () => {
      const { fields } = await program.ask({ do: 'windows' });
      const why = await program.ask({ do: 'unlock', code: '417' }).catch(whyOf);
      program.stop();
      await program.ask({ do: 'windows' });
      program.leave();
      console.log(JSON.stringify({ windows: fields.windows.length, why }));
    })();`;
  const { stdout, stderr } = spawnSync(app, ['-e', script], { encoding: 'utf8' });
  assert.equal(stderr, '');
  const { windows, why } = JSON.parse(stdout);
  assert.ok(windows > 0);
  assert.equal(why, 'no-permission');
});

test('it obeys the app alone', { skip }, () => {
  assert.deepEqual(talk(process.execPath, frames({ id: 1, do: 'hello', version: 1 })), { status: 4, signal: null, line: '', answers: [] });
});

test('what is not a command ends it', { skip }, () => {
  for (const bytes of [Buffer.from('hello hello hello'), frames({ do: 'windows' })]) {
    const { status, signal, answers } = talk(app, bytes, { close: false });
    assert.deepEqual([status, signal, answers], [0, null, []]);
  }
});
