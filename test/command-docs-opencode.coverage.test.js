// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The OpenCode parser (harnesses/commands/opencode.ts) on declarations and tables the other test does not have: braces
// that never close, a declaration with no name or no object around it, fields held in a nested object, keybinds with
// missing cells, the same command in two files, and sections with no text.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const opencode = require(srcPaths.file('harnesses/commands/opencode'));

test('the exports of the module are readable', () => {
  const exported = Object.fromEntries(Object.entries(opencode));
  assert.deepEqual(exported.VERSION_COMMAND, ['npm', 'view', '@opencode/cli', 'version']);
  assert.equal(exported.TUI_FILES['tui-app'], 'app.tsx');
  assert.ok(Array.isArray(exported.COMMAND_FLAGS.endsSession));
  assert.equal(exported.tagFor('2.4.1'), 'v2.4.1');
  assert.ok(opencode.flaggedNames().includes('exit'));
  assert.equal(exported.id, 'opencode');
});

test('declarations: nothing, braces that never close, no name, and no object around the declaration', () => {
  assert.deepEqual(opencode.parseDeclarations(undefined), []);
  assert.deepEqual(opencode.parseDeclarations('{ slash: { name: "open"'), []);
  assert.deepEqual(opencode.parseDeclarations('{ title: "T", slash: { aliases: ["a"] } }'), []);
  const [alone] = opencode.parseDeclarations('slash: { name: "solo", arguments: true }');
  assert.deepEqual({ ...alone }, { id: undefined, title: undefined, description: undefined, category: undefined, name: 'solo', aliases: [], args: true });
});

test('declarations: a string with an escaped quote does not end the object, a sibling object before the slash is stepped over', () => {
  const [a, b] = opencode.parseDeclarations(['[{ name: "x.one", title: "Say \\"hi\\"", slash: { name: "one" } },', '{ name: "x.two", meta: { note: 1 }, title: "Two", slash: { name: "two" } }]'].join('\n'));
  assert.deepEqual([a.name, a.id, a.title], ['one', 'x.one', 'Say "hi"']);
  assert.deepEqual([b.name, b.id, b.title], ['two', 'x.two', 'Two']);
});

test('declarations: a title, description and category only in a nested object are found there', () => {
  const [d] = opencode.parseDeclarations('{ name: "n.m", meta: { title: "Nested", description: "About it", category: "Group" }, slash: { name: "nest" } }');
  assert.deepEqual([d.id, d.title, d.description, d.category], ['n.m', 'Nested', 'About it', 'Group']);
});

test('keybinds: other tables and rows with missing cells or a repeated id are left out or filled in', () => {
  assert.equal(opencode.parseKeybinds(undefined).size, 0);
  const md = ['| Name | Value |', '| - | - |', '| `a.b` | `x` |', '## Section', '| ID | Default | Description |', '| - | - | - |', '| `app.exit` | `ctrl+c` | Exit |', '| `app.exit` | `ctrl+d` | Again |', '| plain.id |', '|  | `ctrl+z` | No id |', '| `app.help` | f1 |'].join('\n');
  const keys = opencode.parseKeybinds(md);
  assert.deepEqual([...keys.keys()], ['app.exit', 'plain.id', 'app.help']);
  assert.deepEqual({ ...keys.get('app.exit') }, { keys: 'ctrl+c', description: 'Exit', group: 'Section' });
  assert.deepEqual({ ...keys.get('plain.id') }, { keys: '', description: '', group: 'Section' });
  assert.equal(keys.get('app.help').keys, 'f1');
  assert.equal(opencode.showKeys(undefined), '');
});

const SESSION_FILE = 'command.register(() => [{ name: "session.compact", slash: { name: "compact" } }, { slash: { name: "bare" } }, { title: "Titled", slash: { name: "dup" } }])';

test('slash commands with no title take it from the id, or from the name; the same name in a second file counts once', () => {
  const entries = opencode.parseDocs({
    'tui-app': SESSION_FILE,
    'tui-session': 'x([{ title: "Other title", slash: { name: "dup" } }, { name: "a.b", description: "Described", slash: { name: "described" } }])',
    keybinds: '',
    'cli-commands': '',
  });
  const byName = Object.fromEntries(entries.filter((e) => e.kind === 'slash').map((e) => [e.name, e]));
  assert.equal(byName.compact.description, 'Session compact.');
  assert.equal(byName.bare.description, 'bare.');
  assert.equal(byName.dup.description, 'Titled.');
  assert.equal(byName.described.description, 'A b: Described.');
});

test('shortcuts with no description are described by their id, and the sections of the CLI commands may have no text', () => {
  const keybinds = ['| ID | Default | Description |', '| - | - | - |', '| `app.theme.switch` | `ctrl+t` | |', '| `app.none` | `none` | Unbound |'].join('\n');
  const entries = opencode.parseDocs({ keybinds, 'cli-commands': '## empty\n## withcode\n\n```sh\n$ opencode withcode --flag\n$ opencode other\n```\n## text\n\n# Not text\nHello there. More words.' });
  const shortcut = entries.find((e) => e.kind === 'shortcut');
  assert.deepEqual([shortcut.name, shortcut.description], ['app.theme.switch', 'App theme switch']);
  const cli = Object.fromEntries(entries.filter((e) => e.kind === 'cli').map((e) => [e.command, e]));
  assert.equal(cli['opencode empty'].description, 'opencode empty');
  assert.equal(cli['opencode withcode'].example, 'opencode withcode --flag');
  assert.equal(cli['opencode text'].description, 'Hello there. More words.');
  assert.equal(opencode.parseCliCommands(undefined).length, 0);
});

test('the name of a field inside a longer word is not that field', () => {
  const [d] = opencode.parseDeclarations('{ surname: "no", name: "a.b", slash: { name: "x" } }');
  assert.equal(d.id, 'a.b');
});
