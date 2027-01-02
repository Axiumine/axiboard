// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs the user added in Settings › CLIs › Other CLIs (src/main/other-clis.ts): what is kept, what is refused, and
// the channels of the computer's windows (src/main/ipc/other-clis.ts), which no phone is given.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOtherClis, labelsOf, labelledCli } = require(srcPaths.file('other-clis'));
const { registerOtherClis } = require(srcPaths.file('src/main/ipc/other-clis.ts'));
const { NAME_MAX, COMMAND_MAX, COMMAND_HELP, START_ONLY, START_ONLY_MEANS, CHECK_COMMAND } = require(srcPaths.file('src/common/other-clis.ts'));
const { isShell } = require(srcPaths.file('shared/src/other-cli.ts'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

/** The list over a settings table in memory. */
function setup(stored) {
  const settings = new Map(stored === undefined ? [] : [['otherClis', stored]]);
  const clis = createOtherClis({ getSetting: (key) => settings.get(key) ?? null, setSetting: (key, value) => settings.set(key, value) });
  return { clis, settings };
}

test('a CLI is added with a name and a command, changed by its id, and removed', () => {
  const { clis, settings } = setup();
  assert.deepEqual(clis.list(), []);
  const { id } = clis.save(null, { name: '  My   CLI ', command: '  mycli --fast  ' });
  assert.deepEqual(clis.list(), [{ id, name: 'My CLI', command: 'mycli --fast' }]);
  const second = clis.save(null, { name: 'Other', command: 'other' });
  assert.notEqual(second.id, id);
  assert.deepEqual(clis.save(id, { name: 'my cli', command: 'mycli' }), { id }, 'it may keep its own name');
  assert.deepEqual(clis.get(id), { id, name: 'my cli', command: 'mycli' });
  clis.remove(id);
  assert.equal(clis.get(id), undefined);
  assert.deepEqual(settings.get('otherClis'), [{ id: second.id, name: 'Other', command: 'other' }], 'a setting of its own, apart from the global ones');
  assert.ok(clis.save(null, { name: '\u{1f469}\u200d\u{1f4bb} CLI', command: 'x' }).id, 'an emoji may have a joiner in it');
});

test('a name or a command that cannot be kept is refused, with the reason', () => {
  const { clis } = setup();
  clis.save(null, { name: 'Taken', command: 'taken' });
  const error = (spec, id = null) => clis.save(id, spec).error;
  assert.match(error(undefined), /a name/);
  assert.match(error({ name: 7, command: 'x' }), /a name/);
  assert.match(error({ name: 'x'.repeat(NAME_MAX + 1), command: 'x' }), /40 characters/);
  assert.match(error({ name: 'TAKEN', command: 'x' }), /Another CLI has this name/);
  for (const name of ['Taken\u200b', '\u200b\u2060', 'Taken\u202e', 'Ta\u200eken', 'Taken\u001b[2J']) assert.match(error({ name, command: 'x' }), /do not show/);
  assert.match(error({ name: 'New', command: '  ' }), /Write the command/);
  assert.match(error({ name: 'New', command: 'x'.repeat(COMMAND_MAX + 1) }), /1000 characters/);
  for (const command of ['one\ntwo', 'one\rtwo', 'one\u0000', 'one\ttwo', 'one\u001b[2Jtwo']) assert.match(error({ name: 'New', command }), /one line/);
  assert.match(error({ name: 'New', command: 'x' }, 'nobody'), /not in the list any more/);
  assert.equal(clis.list().length, 1, 'nothing of it was kept');
});

test('what the settings hold is checked as what is typed: an entry that is not whole is left out', () => {
  const good = { id: 'a', name: 'Good', command: 'good' };
  const { clis } = setup([good, { ...good, name: 'Same id' }, { id: 'b', name: 'good', command: 'x' }, { name: 'No id', command: 'x' }, { id: 'c', name: 'Two lines', command: 'a\nb' }, null, 'text']);
  assert.deepEqual(clis.list(), [good]);
  assert.deepEqual(setup('not a list').clis.list(), []);
});

test('a terminal keeps who the CLI is, and never its command', () => {
  const labels = labelsOf({ id: 'a', name: 'Mine', command: 'mine --secret' });
  assert.deepEqual(labels, { otherCli: 'a', otherCliName: 'Mine' });
  assert.deepEqual(labelledCli(labels), { id: 'a', name: 'Mine' });
  assert.equal(labelledCli({ otherCli: 'a' }), undefined, 'half a label is no label');
  assert.equal(labelledCli({ otherCliName: 'Mine' }), undefined);
});

test('a shell is a terminal that runs no other CLI, for a live session and for a row', () => {
  assert.equal(isShell({ isPlainTerminal: true }), true);
  assert.equal(isShell({ type: 'terminal' }), true);
  assert.equal(isShell({ isPlainTerminal: true, otherCli: { id: 'a', name: 'Mine' } }), false);
  assert.equal(isShell({ type: 'terminal', otherCli: { id: 'a', name: 'Mine' } }), false);
  assert.equal(isShell({ isPlainTerminal: false }), false);
  assert.equal(isShell({ type: 'cli' }), false);
  assert.equal(isShell({}), false);
});

test('the windows read, save and remove one, and are told of a change that was made', () => {
  const { clis } = setup();
  const handlers = new Map();
  let changes = 0;
  registerOtherClis(
    { handle: (channel, fn) => handlers.set(channel, fn) },
    {
      clis,
      changed: () => {
        changes += 1;
      },
    },
  );
  assert.deepEqual([...handlers.keys()], ['get-other-clis', 'save-other-cli', 'remove-other-cli']);
  assert.match(handlers.get('save-other-cli')({}, null, { name: '', command: 'x' }).error, /a name/);
  assert.equal(changes, 0, 'nothing changed');
  const { id } = handlers.get('save-other-cli')({}, null, { name: 'Mine', command: 'mine' });
  assert.deepEqual(handlers.get('get-other-clis')({}), [{ id, name: 'Mine', command: 'mine' }]);
  handlers.get('remove-other-cli')({}, id);
  assert.deepEqual(handlers.get('get-other-clis')({}), []);
  assert.equal(changes, 2);
});

test('a phone reads, adds and removes none: not by its channels, and not as a setting', async () => {
  const called = [];
  const api = createRemoteApi({ getHandler: (channel) => ({ fn: (_event, ...args) => called.push([channel, ...args]) }) });
  const spec = { name: 'Mine', command: 'mine' };
  for (const [method, args] of [
    ['get-other-clis', []],
    ['save-other-cli', [null, spec]],
    ['remove-other-cli', ['a']],
    ['get-setting', ['otherClis']],
    ['set-setting', ['otherClis', [{ id: 'a', ...spec }]]],
  ]) {
    assert.ok((await api.call(method, args)).error, `${method} is refused`);
  }
  assert.deepEqual(called, []);
});

test('what such a CLI can do is said the same way everywhere, and where its command is', () => {
  assert.ok(START_ONLY_MEANS.startsWith(`${START_ONLY}. `), START_ONLY_MEANS);
  assert.match(CHECK_COMMAND, /Settings › CLIs › Other CLIs/);
});

test('the field of a command says what goes in it, and that Axiboard adds nothing', () => {
  assert.match(COMMAND_HELP.join(' '), /local\.sh.*Axiboard adds no options and sets no permissions/);
});
