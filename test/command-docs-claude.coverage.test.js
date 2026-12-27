// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude Code parser (harnesses/commands/claude.ts) where test/command-docs-claude.test.js does not go: pages with
// nothing in them, rows with no command, flags with no code span, tables with no heading, and shortcuts that repeat.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const claude = require(srcPaths.file('harnesses/commands/claude'));

test('the exports of the module are readable', () => {
  const exported = Object.fromEntries(Object.entries(claude));
  assert.equal(exported.id, 'claude');
  assert.equal(exported.needsArgs('<path>'), true);
  assert.equal(exported.needsArgs('[path]'), false);
  assert.equal(exported.requiresOf('Requires Claude Code v2.1.0 or later.'), '2.1.0');
  assert.equal(exported.requiresOf('Nothing here.'), undefined);
  assert.ok(Array.isArray(exported.COMMAND_FLAGS.endsSession));
});

test('a signature with nothing in it has no command and no arguments, and prose with no values gives none', () => {
  assert.deepEqual(claude.splitSignature(undefined), { command: '', args: '' });
  assert.deepEqual(claude.splitSignature('/a|b <x>'), { command: '', args: '/a|b <x>' });
  assert.equal(claude.valuesFromProse(undefined), undefined);
  assert.equal(claude.valuesFromProse('Accepts `one`.'), undefined, 'one value is no list');
  assert.equal(claude.valuesFromProse('Nothing listed.'), undefined);
  assert.deepEqual(claude.valuesFromProse('Options: `a`, `b`, or `c`'), ['a', 'b', 'c']);
});

test('a slash command row whose signature has no command in it is left out', () => {
  const md = ['| Command | Purpose |', '| :- | :- |', '| `/a\\|b` | Odd one |', '| `/ok` | Fine |', '| no code here |'].join('\n');
  assert.deepEqual(
    claude.parseCommands(md).map((e) => e.name),
    ['ok'],
  );
  assert.deepEqual(claude.parseCommands(undefined), []);
});

test('CLI commands and flags: no table, a row with no code span, a flag table before any heading', () => {
  assert.deepEqual(claude.parseCliReference(undefined), []);
  const md = [
    '| Flag | Description | Example |',
    '| :- | :- | :- |',
    '| `--alpha` | First flag | `claude --alpha` |',
    '| plain text | No code span | none |',
    '| `not-a-flag` | Not a flag | none |',
    '## CLI commands',
    '| Command | Description | Example |',
    '| :- | :- | :- |',
    '| no code span | Left out | none |',
    '| `claude status` | Show status | `claude status` |',
  ].join('\n');
  const entries = claude.parseCliReference(md);
  const flag = entries.find((e) => e.kind === 'flag');
  assert.equal(flag.name, '--alpha');
  assert.equal(flag.docUrl, 'https://code.claude.com/docs/en/cli-reference#cli-flags');
  assert.equal(flag.group, undefined);
  assert.deepEqual(
    entries.filter((e) => e.kind === 'flag').map((e) => e.name),
    ['--alpha'],
  );
  assert.deepEqual(
    entries.filter((e) => e.kind === 'cli').map((e) => e.name),
    ['claude status'],
  );
});

test('shortcuts: tables with no Shortcut column, empty cells and the same keys twice; notes only where the table has them', () => {
  assert.deepEqual(claude.parseShortcuts(undefined), []);
  const md = [
    '## Keyboard shortcuts',
    '### General',
    '| Key | Action |',
    '| :- | :- |',
    '| `Esc` | Stop |',
    '### Editing',
    '| Shortcut | Description |',
    '| :- | :- |',
    '| `Ctrl+A` | Start of line |',
    '|  | Empty keys |',
    '| `Ctrl+A` | Again |',
    '## Other',
    '| Shortcut | Description |',
    '| :- | :- |',
    '| `Ctrl+B` | Not under Keyboard shortcuts |',
  ].join('\n');
  const entries = claude.parseShortcuts(md);
  assert.deepEqual(
    entries.map((e) => [e.id, e.outputBehavior]),
    [
      ['claude:shortcut:editing:ctrl-a', undefined],
      ['claude:shortcut:editing:ctrl-a-2', undefined],
    ],
  );
  const withNotes = claude.parseShortcuts(['## Keyboard shortcuts', '| Shortcut | Description | Notes |', '| :- | :- | :- |', '| `Ctrl+C` | Interrupt | Twice to exit |'].join('\n'));
  assert.equal(withNotes[0].outputBehavior, 'Twice to exit');
});
