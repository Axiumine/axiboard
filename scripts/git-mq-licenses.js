// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// git-mq-licenses.js — the licences of what is compiled into the git-mq the app
// carries (scripts/after-pack-git-mq.js): its Rust crates, the Rust standard
// library and, on Linux, musl. third-party-extra.js puts them in the notices
// and the SBOM.
//
// The crates are written in scripts/git-mq/crates.json, so that the notices are
// made on a computer without Rust. Write it again when GIT_MQ_REV changes:
//
//   node scripts/git-mq-licenses.js --update-lock   # a new lock file, then the list
//   node scripts/git-mq-licenses.js                 # the list, from the lock file
//
// The list is what cargo metadata names as normal dependencies of git-mq for
// each target that is built, without the macros and what only they use, which
// run in the compiler and are not in the program. A crate with a licence that
// third-party-notices.js does not accept stops it.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
// after-pack-git-mq.js adds these with Object.assign, which TypeScript does not follow: say what they are.
/** @type {{ gitMqTarget: (platform: string, arch: string) => string | null, checkoutSource: (dir: string, options: { run: Run, env: NodeJS.ProcessEnv }) => void, GIT_MQ_REV: string, LOCK: string }} */
const { gitMqTarget, checkoutSource, GIT_MQ_REV, LOCK } = require(path.join(__dirname, 'after-pack-git-mq'));

/** @typedef {import('./after-pack-git-mq').Run} Run */

const LIST = path.join(__dirname, 'git-mq', 'crates.json');
const TARGETS = [
  ['darwin', 'arm64'],
  ['linux', 'arm64'],
  ['linux', 'x64'],
].map(([platform = '', arch = '']) => String(gitMqTarget(platform, arch)));

/**
 * A crate of cargo metadata, as far as this file reads it.
 * @typedef {{ id: string, name: string, version: string, license: string | null, source: string | null, manifest_path: string, targets: { kind: string[] }[] }} CargoPackage
 * @typedef {{ packages: CargoPackage[], resolve: { nodes: { id: string, deps: { pkg: string, dep_kinds: { kind: string | null }[] }[] }[] } }} Metadata
 */

/**
 * A crate in crates.json; `texts` are [file, key in the list's texts].
 * @typedef {{ name: string, version: string, license: string, offered: string, texts: [string, string][] }} Crate
 * @typedef {{ rev: string, texts: Record<string, string>, crates: Crate[] }} CrateList
 */

/**
 * The crates compiled into git-mq for the target of `metadata`.
 * @param {Metadata} metadata
 * @returns {CargoPackage[]}
 */
function linkedCrates({ packages, resolve }) {
  const byId = new Map(packages.map((p) => [p.id, p]));
  const nodes = new Map(resolve.nodes.map((n) => [n.id, n]));
  const root = packages.find((p) => p.name === 'git-mq' && p.source === null);
  if (!root) throw new Error('cargo metadata does not name git-mq');
  const seen = new Set([root.id]);
  for (const id of seen) {
    for (const { pkg, dep_kinds: kinds } of nodes.get(id)?.deps ?? []) {
      const macro = byId.get(pkg)?.targets.some((t) => t.kind.includes('proc-macro'));
      if (!macro && kinds.some((k) => k.kind === null)) seen.add(pkg);
    }
  }
  seen.delete(root.id);
  return [...seen].map((id) => /** @type {CargoPackage} */ (byId.get(id)));
}

/**
 * The licence a crate is used under (MIT where it offers it), and what it offers.
 * @param {CargoPackage} crate
 * @returns {{ license: string, offered: string }}
 */
function chooseLicense({ name, license }) {
  // Loaded here: third-party-notices.js loads third-party-extra.js, which loads this file.
  const { decideLicense } = require('./third-party-notices');
  const offered = String(license || '').replaceAll('/', ' OR ');
  const options = offered.split(' OR ').map((option) => option.trim());
  const used = ['MIT', 'Apache-2.0'].find((id) => options.includes(id)) ?? String(options[0]);
  return { license: decideLicense(name, offered, { [name]: used }), offered };
}

/**
 * The licence files of a crate: those of the licence it is used under, when its
 * files are told apart by name, and its notices.
 * @param {string} dir
 * @param {string} license
 * @returns {string[]}
 */
function textFiles(dir, license) {
  const all = fs
    .readdirSync(dir)
    .filter((file) => /^(un)?(licen[sc]e|copying|notice)/i.test(file))
    .sort();
  const licenses = all.filter((file) => !/^notice/i.test(file));
  const wanted = String(license.split('-')[0]).toLowerCase();
  const own = licenses.filter((file) => file.toLowerCase().includes(wanted));
  const chosen = own.length ? own : licenses;
  return all.filter((file) => chosen.includes(file) || /^notice/i.test(file));
}

/**
 * The list of the crates of every target, from their metadata.
 * @param {Metadata[]} metadata one for each target
 * @returns {CrateList}
 */
function crateList(metadata) {
  const crates = new Map(metadata.flatMap(linkedCrates).map((crate) => [`${crate.name}@${crate.version}`, crate]));
  /** @type {Record<string, string>} */
  const texts = {};
  const listed = [...crates.keys()].sort().map((key) => {
    const crate = /** @type {CargoPackage} */ (crates.get(key));
    const chosen = chooseLicense(crate);
    const dir = path.dirname(crate.manifest_path);
    const files = textFiles(dir, chosen.license).map((file) => {
      const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
      const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
      texts[hash] = text;
      return /** @type {[string, string]} */ ([file, hash]);
    });
    if (!files.length) throw new Error(`${key}: the crate has no licence file`);
    return { name: crate.name, version: crate.version, ...chosen, texts: files };
  });
  return { rev: GIT_MQ_REV, texts, crates: listed };
}

/**
 * A copied work of the notices, as third-party-extra.js holds them.
 * @typedef {{ name: string, version?: string, license: string, url: string, note: string, purl?: string, text: string }} Copied
 */

/** @param {string} name */
const licenceFile = (name) => fs.readFileSync(path.join(__dirname, 'licenses', name), 'utf8');

/**
 * What is compiled into the git-mq of an app built on `platform`: nothing on Windows, whose app has none.
 * @param {string} [platform]
 * @param {CrateList} [list]
 * @returns {Copied[]}
 */
function components(platform = process.platform, list = JSON.parse(fs.readFileSync(LIST, 'utf8'))) {
  if (platform === 'win32') return [];
  const libraries = [
    {
      name: 'Rust standard library',
      license: 'MIT',
      url: 'https://github.com/rust-lang/rust',
      note: 'Built into git-mq; offered under MIT OR Apache-2.0.',
      text: licenceFile('Rust.txt'),
    },
  ];
  if (platform === 'linux') libraries.push({ name: 'musl', license: 'MIT', url: 'https://musl.libc.org', note: 'The C library built into git-mq on Linux.', text: licenceFile('musl.txt') });
  /** @param {[string, string]} text */
  const withName = ([file, hash]) => `${file}:\n\n${String(list.texts[hash]).trimEnd()}`;
  return [
    ...libraries,
    ...list.crates.map(({ name, version, license, offered, texts }) => {
      const choice = offered === license ? '' : `; offered under ${offered}`;
      return {
        name,
        version,
        license,
        url: `https://crates.io/crates/${name}/${version}`,
        note: `Rust crate built into git-mq${choice}.`,
        purl: `pkg:cargo/${name}@${version}`,
        text: texts.map(withName).join('\n\n'),
      };
    }),
  ];
}

/**
 * cargo's answer, run in `cwd`.
 * @param {string[]} args
 * @param {string} cwd
 * @returns {string}
 */
function askCargo(args, cwd) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- a command of a developer, who runs the cargo of their PATH
  return execFileSync('cargo', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/**
 * Write crates.json from git-mq at the pinned commit, and with `update` a new lock file first.
 * @param {{ update?: boolean, run?: Run, read?: typeof askCargo, env?: NodeJS.ProcessEnv, lock?: string, out?: string }} [options]
 * @returns {CrateList}
 */
function writeList({ update = false, run = execFileSync, read = askCargo, env = process.env, lock = LOCK, out = LIST } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-mq-licenses-'));
  try {
    checkoutSource(tmp, { run, env });
    const inSource = path.join(tmp, 'Cargo.lock');
    if (update) {
      run('cargo', ['generate-lockfile', '--manifest-path', path.join(tmp, 'Cargo.toml')], { env, stdio: 'inherit' });
      fs.copyFileSync(inSource, lock);
    } else {
      fs.copyFileSync(lock, inSource);
    }
    const list = crateList(TARGETS.map((target) => JSON.parse(read(['metadata', '--format-version', '1', '--locked', '--filter-platform', target], tmp))));
    fs.writeFileSync(out, `${JSON.stringify(list, null, 2)}\n`);
    return list;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * The command.
 * @param {string[]} args
 * @param {{ write?: (options: { update: boolean }) => CrateList, log?: (line: string) => void, error?: (line: string) => void }} [io]
 * @returns {number} the exit code
 */
function main(args, { write = writeList, log = console.log, error = console.error } = {}) {
  try {
    log(`git-mq: ${write({ update: args.includes('--update-lock') }).crates.length} crates`);
    return 0;
  } catch (err) {
    error(String(Reflect.get(Object(err), 'message')));
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { TARGETS, linkedCrates, chooseLicense, textFiles, crateList, components, writeList, main };
