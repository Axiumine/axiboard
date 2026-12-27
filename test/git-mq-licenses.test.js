// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/git-mq-licenses.js: the crates compiled into git-mq and their
// licences, from cargo metadata (stubbed) and from the list in the repository.
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { TARGETS, linkedCrates, chooseLicense, textFiles, crateList, components, writeList, main } = require('../scripts/git-mq-licenses');
const { GIT_MQ_REV, LOCK } = require('../scripts/after-pack-git-mq');
const { describePackages, renderSbom, renderNotices } = require('../scripts/third-party-notices');
const list = require('../scripts/git-mq/crates.json');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-mq-licenses-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A crate of cargo metadata, with its licence files in a folder of its own. */
function crate(root, name, { license = 'MIT OR Apache-2.0', files = { 'LICENSE-MIT': `${name} MIT\r\n` }, macro = false, source = 'registry' } = {}) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  return { id: name, name, version: '1.0.0', license, source, manifest_path: path.join(dir, 'Cargo.toml'), targets: [{ kind: [macro ? 'proc-macro' : 'lib'] }] };
}

function metadata(packages, edges) {
  const nodes = packages.map(({ id }) => ({ id, deps: (edges[id] || []).map(([pkg, kind = null]) => ({ pkg, dep_kinds: [{ kind }] })) }));
  return { packages, resolve: { nodes } };
}

test('the crates of the program are its normal dependencies, without the macros and what only they use', (t) => {
  const root = folder(t);
  const packages = ['git-mq', 'used', 'deeper', 'derive', 'syn', 'tempfile', 'cc'].map((name) => crate(root, name, { macro: name === 'derive', source: name === 'git-mq' ? null : 'registry' }));
  const found = linkedCrates(
    metadata(packages, {
      'git-mq': [['used'], ['derive'], ['tempfile', 'dev'], ['cc', 'build']],
      used: [['deeper']],
      derive: [['syn']],
      deeper: [['used']],
    }),
  );
  assert.deepEqual(
    found.map((p) => p.name),
    ['used', 'deeper'],
  );
  assert.deepEqual(linkedCrates({ packages, resolve: { nodes: [] } }), []);
  assert.throws(() => linkedCrates(metadata([], {})), /does not name git-mq/);
});

test('MIT where it is offered, and a licence that is not accepted stops', () => {
  assert.deepEqual(chooseLicense({ name: 'a', license: 'MIT/Apache-2.0' }), { license: 'MIT', offered: 'MIT OR Apache-2.0' });
  assert.equal(chooseLicense({ name: 'b', license: 'Apache-2.0 OR BSL-1.0' }).license, 'Apache-2.0');
  assert.equal(chooseLicense({ name: 'c', license: 'Zlib' }).license, 'Zlib');
  assert.throws(() => chooseLicense({ name: 'd', license: 'GPL-3.0-only' }), /d: GPL-3\.0-only is not an accepted licence/);
  assert.throws(() => chooseLicense({ name: 'e', license: '(MIT OR Apache-2.0) AND Unicode-3.0' }), /e: /);
  assert.throws(() => chooseLicense({ name: 'f', license: null }), /f: it names no licence/);
});

test('the texts are those of the licence used, with the notices', (t) => {
  const dir = folder(t);
  for (const file of ['LICENSE-APACHE', 'LICENSE-MIT', 'NOTICE', 'UNLICENSE', 'README.md']) fs.writeFileSync(path.join(dir, file), file);
  assert.deepEqual(textFiles(dir, 'MIT'), ['LICENSE-MIT', 'NOTICE']);
  assert.deepEqual(textFiles(dir, 'Apache-2.0'), ['LICENSE-APACHE', 'NOTICE']);
  assert.deepEqual(textFiles(dir, 'Zlib'), ['LICENSE-APACHE', 'LICENSE-MIT', 'NOTICE', 'UNLICENSE']);
});

test('the list has each crate of each target once, with its texts once', (t) => {
  const root = folder(t);
  const top = crate(root, 'git-mq', { source: null });
  const both = crate(root, 'both', { files: { LICENSE: 'the same\n' }, license: 'MIT' });
  const linux = crate(root, 'linux-only', { files: { LICENSE: 'the same\n' }, license: 'MIT' });
  const made = crateList([metadata([top, both], { 'git-mq': [['both']] }), metadata([top, both, linux], { 'git-mq': [['both'], ['linux-only']] })]);
  assert.equal(made.rev, GIT_MQ_REV);
  assert.deepEqual(
    made.crates.map((c) => c.name),
    ['both', 'linux-only'],
  );
  assert.deepEqual(Object.values(made.texts), ['the same\n']);
  const bare = crate(root, 'bare', { files: {} });
  assert.throws(() => crateList([metadata([top, bare], { 'git-mq': [['bare']] })]), /bare@1\.0\.0: the crate has no licence file/);
});

test('the list in the repository is of the pinned commit and its lock file', () => {
  assert.equal(list.rev, GIT_MQ_REV, 'run node scripts/git-mq-licenses.js --update-lock');
  const lock = fs.readFileSync(LOCK, 'utf8').replace(/\r\n/g, '\n');
  for (const { name, version, license, texts } of list.crates) {
    assert.ok(lock.includes(`name = "${name}"\nversion = "${version}"\n`), `${name} ${version} is not in Cargo.lock`);
    assert.ok(license && texts.length && texts.every(([, hash]) => list.texts[hash].trim()), name);
  }
});

test('the notices and the SBOM get the crates, the Rust library and musl; a Windows app none', () => {
  assert.deepEqual(components('win32'), []);
  const mac = components('darwin');
  const linux = components('linux');
  assert.equal(mac.length, list.crates.length + 1);
  assert.deepEqual(
    linux.slice(0, 2).map((c) => c.name),
    ['Rust standard library', 'musl'],
  );
  assert.equal(components().length, components(process.platform).length);
  const described = describePackages({ appDir: '.', places: [], extra: { choices: {}, texts: {}, copied: linux } });
  const sbom = renderSbom(described, { productName: 'App', version: '1.0.0', programs: [] });
  const refs = sbom.components.map((c) => c['bom-ref']);
  assert.equal(new Set(refs).size, refs.length);
  const serde = sbom.components.find((c) => c.name === 'serde');
  assert.equal(serde.purl, `pkg:cargo/serde@${serde.version}`);
  const notices = renderNotices(described, { productName: 'App' });
  assert.ok(notices.includes(`serde ${serde.version}\nLicense: MIT\n`));
  assert.ok(notices.includes('offered under MIT OR Apache-2.0'));
  assert.ok(notices.includes('Rich Felker'));
});

test('writing the list asks cargo about every target, with a new lock file when told', (t) => {
  const root = folder(t);
  const lock = path.join(root, 'Cargo.lock');
  const out = path.join(root, 'crates.json');
  fs.writeFileSync(lock, 'old\n');
  const answer = JSON.stringify(metadata([crate(root, 'git-mq', { source: null }), crate(root, 'used')], { 'git-mq': [['used']] }));
  const asked = [];
  const locks = [];
  const run = (file, args) => {
    if (file === 'git') return fs.mkdirSync(args.includes('init') ? args.at(-1) : args[1], { recursive: true });
    fs.writeFileSync(path.join(path.dirname(args.at(-1)), 'Cargo.lock'), 'new\n');
  };
  const read = (args, cwd) => {
    asked.push(args.at(-1));
    locks.push(fs.readFileSync(path.join(cwd, 'Cargo.lock'), 'utf8'));
    return answer;
  };
  assert.equal(writeList({ run, read, env: {}, lock, out }).crates.length, 1);
  assert.deepEqual(asked, TARGETS);
  assert.deepEqual(TARGETS, ['aarch64-apple-darwin', 'aarch64-unknown-linux-musl', 'x86_64-unknown-linux-musl']);
  assert.equal(locks[0], 'old\n');
  writeList({ update: true, run, read, env: {}, lock, out });
  assert.equal(fs.readFileSync(lock, 'utf8'), 'new\n');
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).rev, GIT_MQ_REV);
  // The default reader is cargo itself: without one it says so.
  const path0 = process.env.PATH;
  t.after(() => {
    process.env.PATH = path0;
  });
  process.env.PATH = root;
  assert.throws(() => writeList({ run, env: {}, lock, out }), /cargo/);
  assert.throws(() => writeList({ env: { PATH: root, Path: root }, lock, out }), /git/);
});

test('the command says how many crates, or why it stopped', () => {
  const said = [];
  const write = ({ update }) => ({ crates: update ? [1, 2] : [1] });
  assert.equal(main(['--update-lock'], { write, log: (line) => said.push(line) }), 0);
  assert.equal(main([], { write, log: (line) => said.push(line) }), 0);
  assert.equal(
    main([], {
      write: () => {
        throw new Error('no cargo');
      },
      error: (line) => said.push(line),
    }),
    1,
  );
  assert.deepEqual(said, ['git-mq: 2 crates', 'git-mq: 1 crates', 'no cargo']);
});

test("left to itself, the command writes the list with the computer's git", (t) => {
  const saved = { PATH: process.env.PATH, Path: process.env.Path };
  const empty = folder(t);
  t.after(() => {
    process.env.PATH = saved.PATH;
    if (saved.Path === undefined) delete process.env.Path;
  });
  process.env.PATH = empty;
  const said = [];
  assert.equal(main([], { error: (line) => said.push(line) }), 1);
  assert.match(said[0], /git/);
});

test('run as a command, it ends with the exit code', (t) => {
  const empty = folder(t);
  const script = path.join(__dirname, '..', 'scripts', 'git-mq-licenses.js');
  const ran = spawnSync(process.execPath, [script], { env: { ...process.env, PATH: empty, Path: empty }, encoding: 'utf8' });
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, /git/);
});

// cargo's metadata says "MIT OR Apache-2.0 OR LGPL-2.1-or-later" for r-efi, and the dependency review refuses an
// expression when any side of an OR is denied, so the release would stop at it.
test('the dependency review lets through the crate of the lock file that also offers a denied licence', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'dependency-review.yml'), 'utf8');
  const excluded = /allow-dependencies-licenses: (.+)/
    .exec(workflow)[1]
    .split(',')
    .map((purl) => purl.trim());
  assert.match(fs.readFileSync(LOCK, 'utf8'), /^name = "r-efi"$/m);
  assert.ok(excluded.includes('pkg:cargo/r-efi'), excluded.join());
});
