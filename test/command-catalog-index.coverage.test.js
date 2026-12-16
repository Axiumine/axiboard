// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// harnesses/commands/index.ts: building a CLI's part from pages (a page that stays from the last build, the version and
// the date a page was changed), where a source is read from, which pages a snapshot is built from, what is wrong with
// a snapshot, and how it is written.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const catalog = require(srcPaths.file('harnesses/commands'));

const snapshot = JSON.parse(fs.readFileSync(srcPaths.file('public/command-catalog.generated.json'), 'utf8'));

const REQUIRED = ['model', 'compact', 'review', 'exit', 'new'];

/** A Codex slash_command.rs and docs page with enough commands and shortcuts to pass the sanity check. */
function codexPages() {
  const names = [...REQUIRED, ...Array.from({ length: 26 }, (_, i) => `filler${i}`)];
  const variant = name => name[0].toUpperCase() + name.slice(1);
  const arms = names.map(n => 'SlashCommand::' + variant(n) + ' => "does ' + n + '",').join(' ');
  const source = [
    `pub enum SlashCommand { ${names.map(variant).join(', ')}, }`,
    `impl SlashCommand { pub fn description(self) -> &'static str { match self { ${arms} } } }`,
  ].join('\n');
  const shortcuts = ['A', 'B', 'C', 'D'].map(k => `- Press <kbd>Ctrl</kbd>+<kbd>${k}</kbd> to do ${k}.`);
  return { 'slash-commands': source, 'developer-commands': ['## Interactive shortcuts', ...shortcuts].join('\n') };
}

const previous = () => ({
  ...snapshot.clis.codex,
  entries: snapshot.clis.codex.entries.filter(e => e.source === 'cli-completion'),
});

test('a build-only page the build was not given is kept from the last build, with its entries and its version', () => {
  const part = catalog.buildCli('codex', codexPages(), { previous: previous(), now: new Date('2026-03-04T05:06:07Z') });
  assert.deepEqual(part.sources.completion, snapshot.clis.codex.sources.completion);
  assert.equal(part.cliVersion, snapshot.clis.codex.cliVersion);
  assert.equal(part.generatedAt, '2026-03-04T05:06:07.000Z');
  assert.equal(part.parser, catalog.parserHash('codex'));
  assert.ok(part.entries.some(e => e.id === 'codex:cli:exec'));
  assert.deepEqual(catalog.validateSnapshot({ schema: catalog.SCHEMA, clis: { codex: part } }), []);
});

test('a source is recorded with its address when it has one, with its command when it has not, and its date when the server gave one', () => {
  const pages = { ...codexPages(), completion: previousCompletion() };
  const part = catalog.buildCli('codex', pages, { version: '0.9.9', meta: { 'slash-commands': { lastModified: 'Tue, 03 Mar 2026 00:00:00 GMT' }, 'developer-commands': {} } });
  assert.equal(part.cliVersion, '0.9.9');
  assert.equal(part.sources['slash-commands'].url, 'https://raw.githubusercontent.com/openai/codex/rust-v0.9.9/codex-rs/tui/src/slash_command.rs');
  assert.equal(part.sources['slash-commands'].lastModified, 'Tue, 03 Mar 2026 00:00:00 GMT');
  assert.equal(part.sources['developer-commands'].lastModified, undefined);
  assert.equal(part.sources.completion.run, 'codex completion fish');
  assert.equal(part.sources.completion.url, undefined);
  const unversioned = catalog.buildCli('codex', pages);
  assert.equal(unversioned.cliVersion, undefined);
  assert.equal(unversioned.sources['slash-commands'].run, '', 'a source that needs a version and has none has no address');
});

/** The fish script that gives Codex enough subcommands and flags to pass the sanity check. */
function previousCompletion() {
  const top = '-n "__fish_codex_needs_command"';
  const subs = ['exec', 'resume', 'mcp', ...Array.from({ length: 9 }, (_, i) => `sub${i}`)].map((s, i) => {
    const description = `Does ${s} ${'x'.repeat(i)}`;
    return `complete -c codex ${top} -a ${s} -d '${description}'`;
  });
  const flags = ['model', 'sandbox', 'cd', ...Array.from({ length: 9 }, (_, i) => `flag${i}`)].map(f => `complete -c codex ${top} -l ${f} -d 'Sets ${f}'`);
  return [...subs, ...flags].join('\n');
}

test('pages that do not pass the sanity check, a page that is missing, and a CLI nobody knows are refused', () => {
  assert.throws(() => catalog.buildCli('codex', { 'slash-commands': '', 'developer-commands': '' }, { previous: previous() }), /the docs do not read as expected/);
  assert.throws(() => catalog.buildCli('codex', { 'slash-commands': '' }), /codex: page developer-commands is missing/);
  assert.throws(() => catalog.buildCli('codex', codexPages(), { previous: { entries: [], sources: {} } }), /page completion is missing/);
  assert.throws(() => catalog.buildCli('nobody', {}), /No command catalog for nobody/);
});

test('a source address is read at the release tag, as it is when it has no tag, and not at all without an address', () => {
  const tagged = { id: 'x', url: 'https://example.org/{tag}/file' };
  assert.equal(catalog.sourceUrl('codex', tagged, '1.2.3'), 'https://example.org/rust-v1.2.3/file');
  assert.equal(catalog.sourceUrl('codex', tagged), null, 'no version');
  assert.equal(catalog.sourceUrl('claude', tagged, '1.2.3'), null, 'a CLI that has no tags');
  assert.equal(catalog.sourceUrl('nobody', tagged, '1.2.3'), null);
  assert.equal(catalog.sourceUrl('codex', { id: 'y', url: 'https://example.org/plain' }), 'https://example.org/plain');
  assert.equal(catalog.sourceUrl('codex', { id: 'z', run: ['codex', '--version'] }), null);
  assert.equal(catalog.commandsOf('nobody'), null);
});

test('a snapshot is built from the pages it was made from only when the parser is the same and every page given has its hash', () => {
  const part = snapshot.clis.codex;
  const pages = { completion: 'x' };
  assert.equal(catalog.samePages(null, 'codex', pages), false);
  assert.equal(catalog.samePages({ ...part, sources: undefined }, 'codex', pages), false);
  assert.equal(catalog.samePages(part, 'nobody', pages), false);
  assert.equal(catalog.samePages({ ...part, parser: 'other' }, 'codex', pages), false);
  assert.equal(catalog.samePages(part, 'codex', {}), false, 'no page given');
  assert.equal(catalog.samePages(part, 'codex', { completion: 'not the page' }), false);
  const own = { ...part, sources: { ...part.sources, completion: { ...part.sources.completion, sha256: catalog.sha256('the page') } } };
  assert.equal(catalog.samePages(own, 'codex', { completion: 'the page' }), true);
  assert.equal(catalog.samePages({ ...own, sources: {} }, 'codex', { completion: 'the page' }), false, 'a source the part does not have');
});

test('a snapshot that is wrong says how: no clis, no entries, an entry that is not one, a name or a description missing', () => {
  assert.deepEqual(catalog.validateSnapshot(null), ['schema is not 1']);
  assert.deepEqual(catalog.validateSnapshot({ schema: 1 }), []);
  assert.deepEqual(catalog.validateSnapshot({ schema: 1, clis: { codex: null, claude: {} } }), ['codex: no entries', 'claude: no entries']);
  const entry = (over) => ({ id: 'codex:x', cli: 'codex', kind: 'slash', source: 'cli-source', command: '/x', name: 'x', description: 'd', ...over });
  const problems = catalog.validateSnapshot({ schema: 1, clis: { codex: { entries: [entry({ id: 'other:x' }), entry({ cli: 'claude' }), entry({ name: '' }), entry({ description: undefined }), entry({ command: 3 })] } } });
  assert.ok(problems.includes('codex: other:x: bad id'));
  assert.ok(problems.includes('codex: codex:x: cli is claude'));
  assert.ok(problems.includes('codex: codex:x: no name'));
  assert.ok(problems.includes('codex: codex:x: no description'));
  assert.ok(problems.includes('codex: codex:x: no command'));
});

test('a snapshot is written with one entry per line, a version only where a CLI has one, and the CLIs in order', () => {
  const part = (extra) => ({ generatedAt: 'then', parser: 'abc', sources: { a: { sha256: 'x' } }, entries: [{ id: 'one' }, { id: 'two' }], ...extra });
  const text = catalog.serializeSnapshot({ schema: 1, clis: { opencode: part({ cliVersion: '2.0.0' }), claude: part({}) } });
  const written = JSON.parse(text);
  assert.deepEqual(Object.keys(written.clis), ['claude', 'opencode']);
  assert.equal(written.clis.claude.cliVersion, undefined);
  assert.equal(written.clis.opencode.cliVersion, '2.0.0');
  assert.ok(text.includes('        {"id":"one"},\n        {"id":"two"}\n'));
  assert.ok(text.endsWith('  }\n}\n'));
});
