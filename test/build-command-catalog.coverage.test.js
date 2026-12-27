// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/build-command-catalog.mjs as a command, against a catalog of
// commands made up for the test (the harnesses' parsers are tested on their
// own): its options, the fetch of pages, the CLIs it runs, what it keeps and
// what it writes. Pages and commands come from stubs of fetch and spawnSync;
// the snapshot is read from the config and its write is told to the test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'build-command-catalog.mjs');
const SNAPSHOT = path.join(ROOT, 'src', 'main', 'harnesses', 'commands', 'command-catalog.generated.json');

const PRELOAD = `
const fs = require('node:fs');
const cp = require('node:child_process');
const Module = require('node:module');
const { sep } = require('node:path');
const config = JSON.parse(process.env.FAKE_CONFIG);
const isSnapshot = (file) => String(file).endsWith('command-catalog.generated.json');
const exists = fs.existsSync;
const read = fs.readFileSync;
fs.existsSync = (file) => (isSnapshot(file) ? config.snapshot !== null : exists(file));
fs.readFileSync = (file, ...rest) => (isSnapshot(file) ? config.snapshot : read.call(fs, file, ...rest));
cp.spawnSync = (command, args) => {
  const answer = config.commands[[command, ...args].join(' ')];
  if (!answer) return { error: Object.assign(new Error('spawn ' + command + ' ENOENT'), { code: 'ENOENT' }) };
  if (answer.error) return { error: Object.assign(new Error(answer.error), { code: answer.code }) };
  return { status: answer.status ?? 0, stdout: answer.stdout ?? '', stderr: answer.stderr ?? '' };
};
globalThis.fetch = async (url) => {
  const page = config.pages[url];
  if (!page) return { ok: false, status: 404 };
  return { ok: true, text: async () => page.text, headers: { get: (name) => (name === 'last-modified' ? page.lastModified ?? null : null) } };
};
const catalog = {
  SCHEMA: 2,
  catalogClis: () => config.clis,
  commandsOf: (cli) => config.modules[cli],
  parserHash: (cli) => 'hash-' + cli,
  sourceUrl: (cli, source, version) => source.url.replace('{tag}', 'v' + version),
  samePages: (part, cli, pages) => !!part && JSON.stringify(part.pages) === JSON.stringify(pages),
  buildCli: (cli, pages, options) => {
    if (config.buildFails) throw new Error('cannot read the ' + cli + ' pages');
    return { pages, entries: Object.keys(pages).map((id) => ({ id })), generatedAt: 'now', cliVersion: options.version, meta: options.meta };
  },
  validateSnapshot: (snapshot) => (config.invalid ? ['the snapshot is bad'] : []),
  serializeSnapshot: (snapshot) => JSON.stringify(snapshot),
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (String(request).endsWith('harnesses/commands') || String(request).endsWith('harnesses' + sep + 'commands')) return catalog;
  return load.call(this, request, ...rest);
};
`;

const MODULES = {
  claude: {
    SOURCES: [
      { id: 'commands', url: 'https://docs.test/commands.md' },
      { id: 'cli', url: 'https://docs.test/cli.md' },
    ],
  },
  codex: {
    SOURCES: [
      { id: 'slash', url: 'https://raw.test/{tag}/slash.rs' },
      { id: 'completion', run: ['codex', 'completion', 'fish'] },
    ],
    VERSION_COMMAND: ['codex', '--version'],
  },
};
const PAGES = {
  'https://docs.test/commands.md': { text: 'COMMANDS', lastModified: 'Mon, 01 Jan 2026 00:00:00 GMT' },
  'https://docs.test/cli.md': { text: 'CLI' },
  'https://raw.test/v1.2.3/slash.rs': { text: 'SLASH' },
};
const COMMANDS = {
  'codex --version': { stdout: 'codex-cli 1.2.3\n' },
  'codex completion fish': { stdout: 'COMPLETION' },
};

/** The script run with `config` (merged over the defaults) and `args`. */
function run(config, args = []) {
  const merged = { snapshot: null, clis: ['claude', 'codex'], modules: MODULES, pages: PAGES, commands: COMMANDS, ...config };
  return runScript({ script: SCRIPT, args, preload: PRELOAD, env: { FAKE_CONFIG: JSON.stringify(merged) } });
}

const part = (pages, cliVersion) => ({ pages, entries: [], generatedAt: 'then', cliVersion });
const CLAUDE_PAGES = { commands: 'COMMANDS', cli: 'CLI' };
const CODEX_PAGES = { slash: 'SLASH', completion: 'COMPLETION' };
const snapshot = (clis, schema = 2) => JSON.stringify({ schema, clis });

test('--check lists every CLI of the snapshot, or says what is wrong with it', () => {
  const ok = run({ snapshot: snapshot({ claude: part({}, undefined) }) }, ['--check']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'claude: 0 entries, then\n');
  const bad = run({ snapshot: snapshot({}), invalid: true }, ['--check']);
  assert.equal(bad.status, 1);
  assert.equal(bad.stderr, `${SNAPSHOT}:\n  the snapshot is bad\n`);
});

test('--rehash sets the parser hash of every CLI, and writes only when one changed', () => {
  const stale = run({ snapshot: snapshot({ claude: { ...part({}), parser: 'old' } }) }, ['--rehash']);
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(stale.stdout, `Wrote ${SNAPSHOT}\n`);
  assert.deepEqual(JSON.parse(stale.writes[0].text).clis.claude.parser, 'hash-claude');
  const current = run({ snapshot: JSON.stringify({ schema: 2, clis: { claude: { ...part({}), parser: 'hash-claude' } } }) }, ['--rehash']);
  assert.equal(current.status, 0, current.stderr);
  assert.equal(current.stdout, 'Parser hashes already current.\n');
  assert.deepEqual(current.writes, []);
});

test('without a snapshot every CLI is built from its pages and commands, and the snapshot is written', () => {
  const result = run({});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `claude: 2 entries\ncodex: 2 entries (version 1.2.3)\nWrote ${SNAPSHOT}\n`);
  const written = JSON.parse(result.writes[0].text);
  assert.deepEqual(written.clis.claude.pages, CLAUDE_PAGES);
  assert.deepEqual(written.clis.claude.meta, { commands: { lastModified: 'Mon, 01 Jan 2026 00:00:00 GMT' }, cli: {} });
  assert.deepEqual(written.clis.codex.pages, CODEX_PAGES);
  assert.equal(written.clis.codex.cliVersion, '1.2.3');
});

test('a CLI whose pages and version did not change is kept as it is, and without change nothing is written', () => {
  const kept = snapshot({ claude: part(CLAUDE_PAGES, undefined), codex: part(CODEX_PAGES, '1.2.3') });
  const result = run({ snapshot: kept });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'claude: docs unchanged\ncodex: docs unchanged\nNo change.\n');
  assert.deepEqual(result.writes, []);
  // A new version of the CLI is a change, and --cli leaves the other CLIs alone.
  const moved = run({ snapshot: kept, commands: { ...COMMANDS, 'codex --version': { stdout: 'codex-cli 1.3.0' } }, pages: { ...PAGES, 'https://raw.test/v1.3.0/slash.rs': { text: 'SLASH' } } }, ['--cli', 'codex']);
  assert.equal(moved.stdout, `codex: 2 entries (version 1.3.0)\nWrote ${SNAPSHOT}\n`);
  // A new schema is a change on its own.
  const schema = run({ snapshot: snapshot({ claude: part(CLAUDE_PAGES, undefined) }, 1) }, ['--cli', 'claude']);
  assert.match(schema.stdout, /^claude: docs unchanged\nWrote /);
});

test("a page that cannot be fetched, a CLI that is not installed or that fails, and a missing version stop the build with the CLI's name", () => {
  const noPage = run({ pages: {} });
  assert.equal(noPage.status, 1);
  assert.equal(noPage.stderr, 'claude: https://docs.test/commands.md: HTTP 404\n');
  const missing = run({ commands: {} }, ['--cli', 'codex']);
  assert.equal(missing.stderr, 'codex: codex --version: codex is not installed\n');
  const broken = run({ commands: { 'codex --version': { error: 'boom', code: 'EACCES' } } }, ['--cli', 'codex']);
  assert.equal(broken.stderr, 'codex: codex --version: boom\n');
  const failing = run({ commands: { 'codex --version': { status: 3, stderr: 'oops' } } }, ['--cli', 'codex']);
  assert.equal(failing.stderr, 'codex: codex --version exited with 3: oops\n');
  const noVersion = run({ commands: { 'codex --version': { stdout: 'no digits\n' } } }, ['--cli', 'codex']);
  assert.equal(noVersion.stderr, 'codex: no version in "no digits"\n');
  const notRun = run({ commands: { 'codex --version': COMMANDS['codex --version'] } }, ['--cli', 'codex']);
  assert.equal(notRun.stderr, 'codex: codex completion fish: codex is not installed\n');
});

test('a CLI that cannot be built, and a snapshot that is not valid, stop the build', () => {
  const unbuilt = run({ buildFails: true }, ['--cli', 'claude']);
  assert.equal(unbuilt.status, 1);
  assert.equal(unbuilt.stderr, 'cannot read the claude pages\n');
  const invalid = run({ invalid: true }, ['--cli', 'claude']);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stderr, 'The new snapshot is not valid:\n  the snapshot is bad\n');
  assert.deepEqual(invalid.writes, []);
});

test('--from reads the pages and the version from a folder, a file named with the id and any extension', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-from-'));
  try {
    fs.mkdirSync(path.join(dir, 'claude'));
    fs.mkdirSync(path.join(dir, 'codex'));
    for (const [name, text] of Object.entries({ 'claude/commands.md': 'C1', 'claude/cli.html': 'C2', 'codex/version.txt': 'codex 4.5.6', 'codex/slash.rs': 'S', 'codex/completion': 'F' })) {
      fs.writeFileSync(path.join(dir, name), text);
    }
    const result = run({}, ['--from', dir]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `claude: 2 entries\ncodex: 2 entries (version 4.5.6)\nWrote ${SNAPSHOT}\n`);
    assert.deepEqual(JSON.parse(result.writes[0].text).clis.claude.pages, { commands: 'C1', cli: 'C2' });
    fs.rmSync(path.join(dir, 'claude', 'cli.html'));
    const missing = run({}, ['--from', dir, '--cli', 'claude']);
    assert.equal(missing.status, 1);
    assert.equal(missing.stderr, `claude: ${path.join(dir, 'claude')}: no file for cli\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
