// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Codex parser (harnesses/commands/codex.ts) on the inputs test/command-docs-codex.test.js does not reach: sources
// that are cut short, a docs page with nothing usable in it, shortcuts with the same keys, fish quoting and
// continuation lines, subcommands and flags with no description, and the entries kept from the last build.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const codex = require(srcPaths.file('harnesses/commands/codex'));

test('the exports of the module are readable', () => {
  const exported = Object.fromEntries(Object.entries(codex));
  assert.deepEqual(exported.VERSION_COMMAND, ['codex', '--version']);
  assert.ok(Array.isArray(exported.COMMAND_FLAGS.endsSession));
  assert.ok(exported.SOURCES.some((source) => source.buildOnly));
  assert.equal(exported.id, 'codex');
  assert.equal(exported.tagFor('1.2.3'), 'rust-v1.2.3');
  assert.ok(codex.flaggedNames().includes('exit'));
});

test('an enum that is not there, has no body, or is never closed has no variants', () => {
  assert.deepEqual(codex.parseEnum(''), []);
  assert.deepEqual(codex.parseEnum('pub enum SlashCommand'), []);
  assert.deepEqual(codex.parseEnum('pub enum SlashCommand { Model,'), []);
  assert.deepEqual(
    codex.parseEnum('pub enum SlashCommand { #[strum(to_string = "a\\"b")] Model, }').map((v) => v.variant),
    ['Model'],
  );
});

test('a source with no description function has no slash commands, and a docs page with no table adds nothing', () => {
  assert.deepEqual(codex.parseSlashCommands('pub enum SlashCommand { Model, }'), []);
  const source = 'pub enum SlashCommand { Model, }\nimpl SlashCommand { pub fn description(self) -> &\'static str { match self { SlashCommand::Model => "choose a model", } } }';
  const [entry] = codex.parseSlashCommands(source);
  assert.equal(entry.description, 'Choose a model.');
  assert.equal(entry.outputBehavior, undefined);
});

test('a docs table row with one cell, or a code span that is not a command, gives no purpose', () => {
  const source = 'pub enum SlashCommand { Model, Quit, }\nimpl SlashCommand { pub fn description(self) -> &\'static str { match self { SlashCommand::Model => "choose a model", SlashCommand::Quit => "leave", } } }';
  const docs = ['| Command | Purpose | When to use it |', '| - | - | - |', '| `/model` |', '| `plain` | Not a command | Never |', '| `/quit extra` | Leave the session. | At the end. |'].join('\n');
  const entries = Object.fromEntries(codex.parseSlashCommands(source, docs).map((e) => [e.name, e]));
  assert.equal(entries.model.description, 'Choose a model.');
  assert.equal(entries.quit.description, 'Leave the session.');
  assert.equal(entries.quit.outputBehavior, 'At the end.');
});

test('shortcuts: none without the section, bullets with no keys left out, the same keys told apart, the section ends at the next heading', () => {
  assert.deepEqual(codex.parseShortcuts(undefined), []);
  assert.deepEqual(codex.parseShortcuts('# Title\n- not in the section'), []);
  const md = ['## Interactive shortcuts', '', '- A bullet with no key at all.', '- Press <kbd>Ctrl</kbd>+<kbd>K</kbd> to cut.', '- Press <kbd>Ctrl</kbd>+<kbd>K</kbd> to cut again.', '* Type `!` to run a shell command.', 'not a bullet', '## Later', '- Press <kbd>Ctrl</kbd>+<kbd>Z</kbd>.'].join('\n');
  const entries = codex.parseShortcuts(md);
  assert.deepEqual(
    entries.map((e) => e.command),
    ['Ctrl+K', 'Ctrl+K', '!'],
  );
  assert.deepEqual(
    entries.slice(0, 2).map((e) => e.id),
    ['codex:shortcut:ctrl-k', 'codex:shortcut:ctrl-k-2'],
  );
});

test('fish words: quotes, escapes inside them, a comment, a line continuation, a backslash on its own', () => {
  assert.deepEqual(codex.fishCommands(undefined), []);
  assert.deepEqual(codex.fishCommands("complete -c codex -d 'it\\'s \\\\ \\x'")[0].slice(3), ['-d', "it's \\ \\x"]);
  assert.deepEqual(codex.fishCommands('complete -d "a \\"q\\" \\\\ \\$ \\x"')[0], ['complete', '-d', 'a "q" \\ $ \\x']);
  assert.deepEqual(codex.fishCommands('# a comment\ncomplete -c codex \\\n -l foo')[0], ['complete', '-c', 'codex', '-l', 'foo']);
  assert.deepEqual(codex.fishCommands('complete a\\b # a comment after a word')[0], ['complete', 'a\\b']);
  assert.deepEqual(codex.fishCommands('not-complete -c codex\ncomplete -c x'), [['complete', '-c', 'x']]);
});

test('the subcommand path of a condition, and none for what is not about a subcommand', () => {
  assert.equal(codex.conditionPath(undefined), null);
  assert.equal(codex.conditionPath('__fish_seen_argument -l foo'), null);
  assert.deepEqual(codex.conditionPath('__fish_codex_needs_command'), []);
});

const fish = (lines) => lines.join('\n');
const TOP = '-n "__fish_codex_needs_command"';

test('subcommands and flags with no description, flags with an old-style name, and values that are not a plain list', () => {
  const entries = codex.parseCompletion(
    fish([
      `complete -c codex ${TOP} -a exec -d 'Run non-interactively'`,
      `complete -c codex ${TOP} -a nodescription`,
      'complete -c codex -n "__fish_codex_using_subcommand mcp" -a list',
      `complete -c codex ${TOP} -l verbose`,
      `complete -c codex ${TOP} -o oldstyle -d 'Not a long flag'`,
      `complete -c codex ${TOP} -l one -d 'A call' -a "(some-function)"`,
      `complete -c codex ${TOP} -l two -d 'No usable values' -a "!! ??"`,
      `complete -c codex ${TOP} -l three -d 'Empty' -a ""`,
      `complete -c codex ${TOP} -l four -d 'Real values' -a "a\\tfirst\nb\\tsecond"`,
    ]),
  );
  const byName = Object.fromEntries(entries.map((e) => [e.name, e]));
  assert.equal(byName['codex nodescription'], undefined, 'a top-level subcommand always has a description');
  assert.equal(byName['codex mcp list'].description, 'The list command of codex mcp.');
  assert.equal(byName['--verbose'].description, '--verbose');
  assert.equal(byName['--oldstyle'], undefined);
  assert.equal(byName['--one'].acceptedValues, undefined);
  assert.equal(byName['--two'].acceptedValues, undefined);
  assert.equal(byName['--three'].acceptedValues, undefined);
  assert.deepEqual(byName['--four'].acceptedValues, ['a', 'b']);
});

const SLASH_SOURCE = `pub enum SlashCommand { Model, }
impl SlashCommand { pub fn description(self) -> &'static str { match self { SlashCommand::Model => "choose a model", } } }`;

test('without the completion script the entries of the last build are kept; with none before them, there are none', () => {
  const kept = { id: 'codex:cli:exec', cli: 'codex', kind: 'cli', command: 'codex exec', name: 'codex exec', description: 'Run', source: 'cli-completion' };
  const docsEntry = { id: 'codex:slash:old', cli: 'codex', kind: 'slash', command: '/old', name: 'old', description: 'Old', source: 'cli-source' };
  const pages = { 'slash-commands': SLASH_SOURCE, 'developer-commands': '' };
  const withPrevious = codex.parseDocs(pages, { previous: { entries: [kept, docsEntry] } });
  assert.deepEqual(
    withPrevious.map((e) => e.id),
    ['codex:slash:model', 'codex:cli:exec'],
  );
  assert.deepEqual(
    codex.parseDocs(pages, { previous: {} }).map((e) => e.id),
    ['codex:slash:model'],
  );
  assert.deepEqual(
    codex.parseDocs(pages).map((e) => e.id),
    ['codex:slash:model'],
  );
  const parsed = codex.parseDocs({ ...pages, completion: `complete -c codex ${TOP} -a exec -d 'Run it'` }, { previous: { entries: [kept] } });
  assert.deepEqual(
    parsed.map((e) => e.id),
    ['codex:slash:model', 'codex:cli:exec'],
  );
  assert.equal(parsed[1].description, 'Run it');
});

test('a variant named in a description is its text, an arm with no text is passed over, and a bullet with a line break left in it is none', () => {
  const source = 'pub enum SlashCommand { Model, Quit, }\nimpl SlashCommand { pub fn description(self) -> &\'static str { match self { SlashCommand::Model => "like SlashCommand::Quit => \\"no\\"", SlashCommand::Quit => { let x; }, } } }';
  assert.deepEqual(
    codex.parseSlashCommands(source).map((e) => [e.name, e.description]),
    [['model', 'Like SlashCommand::Quit => "no".']],
  );
  assert.deepEqual(codex.parseShortcuts('## Interactive shortcuts\n- `x` does\u2028this.'), []);
});
