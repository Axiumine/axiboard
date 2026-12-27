// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Whether an input method would take what the hands type on X11
// (src/main/hands/x11-composing.ts). The answers are those that ibus 1.5 and
// fcitx 5 gave on Debian 12, with a field that had the keys.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const { askProgram, isComposing, ownPrograms } = require(srcPaths.file('src/main/hands/x11-composing'));

const said = (text) => ({ how: 'said', text });
const FAILED = { how: 'failed', text: '' };
/** The programs that run, and what those that are asked answer. */
async function asking(running, answers = {}, env = {}) {
  const asked = [];
  const ask = async (program, args) => {
    asked.push(program);
    return answers[[program, ...args].join(' ')] ?? FAILED;
  };
  return { takes: await isComposing({ env, running: () => ['bash', ...running], ask }), asked };
}
const takes = async (...given) => (await asking(...given)).takes;

test("one that does not run takes nothing, and is not asked: the question alone would start it, in the place of the user's", async () => {
  for (const env of [{}, { XMODIFIERS: '@im=ibus', GTK_IM_MODULE: 'fcitx', QT_IM_MODULE: 'fcitx5' }]) {
    assert.deepEqual(await asking([], { 'fcitx5-remote': said('2\n') }, env), { takes: false, asked: [] });
  }
  assert.deepEqual((await asking(['ibus-daemon'], { 'ibus engine': said('xkb:us::eng\n') })).asked, ['ibus']);
});

test('ibus: a plain keyboard takes nothing, and any other engine does', async () => {
  assert.equal(await takes(['ibus-daemon'], { 'ibus engine': said('xkb:us::eng\n') }), false);
  assert.equal(await takes(['ibus-daemon'], { 'ibus engine': said('libpinyin\n') }), true);
});

test('fcitx: it is on only when it says so, and its plain keyboards are keyboards', async () => {
  assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': said('1\n'), 'fcitx5-remote -n': said('keyboard-us\n') }), false);
  assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': said('0\n') }), false);
  assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': said('2\n'), 'fcitx5-remote -n': said('pinyin\n') }), true);
  assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': said('2\n'), 'fcitx5-remote -n': said('keyboard-us\n') }), false);
  assert.equal(await takes(['fcitx'], { 'fcitx-remote': said('2\n'), 'fcitx-remote -n': said('fcitx-keyboard-it\n') }), false);
  assert.equal(await takes(['ibus-daemon', 'fcitx'], { 'ibus engine': said('xkb:us::eng\n'), 'fcitx-remote': said('2\n') }), true);
});

test('one that runs and does not say what it does may take the letters', async () => {
  for (const how of ['failed', 'missing', 'late']) {
    assert.equal(await takes(['ibus-daemon'], { 'ibus engine': { how, text: '' } }), true, how);
    assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': { how, text: '' } }), true, how);
    assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': said('2\n'), 'fcitx5-remote -n': { how, text: '' } }), true, how);
  }
  assert.equal(await takes(['ibus-daemon'], { 'ibus engine': said('\n') }), true);
  assert.equal(await takes(['fcitx5'], { 'fcitx5-remote': said('what\n') }), true);
});

test('so may one that is named to the programs and that nobody here knows how to ask', async () => {
  for (const env of [{ XMODIFIERS: '@im=uim' }, { GTK_IM_MODULE: 'kime' }, { QT_IM_MODULE: 'hime' }]) assert.equal(await takes([], {}, env), true, JSON.stringify(env));
  for (const env of [{ XMODIFIERS: '@im=none' }, { XMODIFIERS: '' }, { XMODIFIERS: '@im=' }, { GTK_IM_MODULE: 'xim' }, { GTK_IM_MODULE: 'gtk-im-context-simple', QT_IM_MODULE: 'compose' }]) {
    assert.equal(await takes([], {}, env), false, JSON.stringify(env));
  }
});

/** A folder of its own, gone after the test. */
function folderFor(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'composing-'));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

test('the programs that run are those of the user, by what the system calls them', (t) => {
  const proc = folderFor(t);
  for (const [name, comm] of [
    ['12', 'ibus-daemon\n'],
    ['7', 'bash\n'],
    ['self', 'node\n'],
  ]) {
    fs.mkdirSync(path.join(proc, name));
    fs.writeFileSync(path.join(proc, name, 'comm'), comm);
  }
  // It ended meanwhile.
  fs.mkdirSync(path.join(proc, '99'));
  const { uid } = fs.statSync(proc);
  assert.deepEqual(ownPrograms(proc, uid).sort(), ['bash', 'ibus-daemon']);
  if (process.getuid) assert.equal(ownPrograms(proc).length, 2, 'the user of this process, when none is said');
  assert.deepEqual(ownPrograms(proc, uid + 1), []);
});

test('a program is asked, and how it ended is told apart', { skip: process.platform === 'win32' && 'its programs are scripts' }, async (t) => {
  const folder = folderFor(t);
  const program = (name, script) => {
    fs.writeFileSync(path.join(folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return path.join(folder, name);
  };
  assert.deepEqual(await askProgram(program('tells', 'echo "$1"'), ['engine']), said('engine\n'));
  assert.deepEqual(await askProgram(program('fails', 'exit 1'), []), FAILED);
  assert.deepEqual(await askProgram(path.join(folder, 'none'), []), { how: 'missing', text: '' });
  assert.deepEqual(await askProgram(program('sleeps', 'exec sleep 20'), [], 50), { how: 'late', text: '' });
});
