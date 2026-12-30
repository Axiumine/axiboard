#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Write src/main/harnesses/commands/command-catalog.generated.json: the CLIs' built-in commands
// that the command catalog shows, read from their documentation by the
// modules in src/main/harnesses/commands/. The app packs this snapshot and falls back
// on it whenever it cannot refresh the docs itself.
//
//   node --import tsx scripts/build-command-catalog.mjs  fetch the docs, update the snapshot
//                                                         (tsx reads the TypeScript modules; npm run build-command-catalog)
//   … --from DIR                                         read DIR/<cli>/<source id>.* (and version.txt) instead
//   … --check                                            check the snapshot as it is (no network)
//   … --rehash                                           only set each CLI's `parser` to the hash of the parser as
//                                                         it is now (after node scripts/gen-parser-hash.mjs); no
//                                                         docs read, nothing else in the snapshot changes
//   … --cli claude                                       only that CLI
//
// Some sources are the CLI's own output (`codex completion fish`) or its
// source code at its release's tag: those run the CLI, so it must be
// installed (the workflow installs it; locally, --cli claude skips it).
// A CLI whose pages did not change keeps its part as it is, generatedAt
// included, so a run without changes leaves the file untouched. It needs tsx
// (the desktop's packages installed): the weekly workflow
// (.github/workflows/command-docs-sync.yml) runs it.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
/** @typedef {import('../src/main/harnesses/commands/index').Snapshot} Snapshot */
/** @typedef {import('../src/main/harnesses/commands/index').Pages} Pages */

/** @type {typeof import('../src/main/harnesses/commands/index')} */
const { SCHEMA, buildCli, catalogClis, commandsOf, parserHash, samePages, serializeSnapshot, sourceUrl, validateSnapshot } = require('../src/main/harnesses/commands');
const file = join(root, 'src', 'main', 'harnesses', 'commands', 'command-catalog.generated.json');

const args = process.argv.slice(2);
const option = (/** @type {string} */ name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const check = args.includes('--check');
const rehash = args.includes('--rehash');
const from = option('--from');
const only = option('--cli');

/** What `err.message` reads, of anything that was thrown. @type {(err: unknown) => unknown} */
const messageOf = (err) => Reflect.get(Object(err), 'message');

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  console.error(message);
  process.exit(1);
}

/** @type {Snapshot} */
const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { schema: SCHEMA, clis: {} };

if (check) {
  const problems = validateSnapshot(current);
  if (problems.length) fail(`${file}:\n  ${problems.join('\n  ')}`);
  for (const [cli, part] of Object.entries(current.clis)) console.log(`${cli}: ${part.entries.length} entries, ${part.generatedAt}`);
  process.exit(0);
}

if (rehash) {
  /** @type {Snapshot} */
  const next = { ...current, clis: {} };
  for (const [cli, part] of Object.entries(current.clis)) next.clis[cli] = { ...part, parser: parserHash(cli) };
  const text = serializeSnapshot(next);
  if (text === readFileSync(file).toString()) console.log('Parser hashes already current.');
  else {
    writeFileSync(file, text);
    console.log(`Wrote ${file}`);
  }
  process.exit(0);
}

/**
 * The output of a CLI's command (`codex completion fish`), read whole.
 * @param {string[] | undefined} argv
 */
function runCommand(argv) {
  assert(argv);
  const res = spawnSync(argv[0], argv.slice(1), { encoding: 'utf8', timeout: 60000, maxBuffer: 32 * 1024 * 1024 });
  /** @type {NodeJS.ErrnoException | undefined} */
  const failed = res.error;
  if (failed) {
    const why = failed.code === 'ENOENT' ? `${argv[0]} is not installed` : failed.message;
    throw new Error(`${argv.join(' ')}: ${why}`);
  }
  if (res.status !== 0) throw new Error(`${argv.join(' ')} exited with ${res.status}: ${res.stderr}`);
  return res.stdout;
}

/**
 * DIR/<cli>/<id>.<any extension>.
 * @param {string} dir
 * @param {string} cli
 * @param {string} id
 */
function readFrom(dir, cli, id) {
  const folder = join(dir, cli);
  const name = readdirSync(folder).find((f) => f === id || f.startsWith(`${id}.`));
  if (!name) throw new Error(`${folder}: no file for ${id}`);
  return readFileSync(join(folder, name), 'utf8');
}

/**
 * The first `1.2.3` in what a CLI says of its version. Read as text: an expression would try every digit of a long run again.
 * @param {string} said
 * @returns {string | undefined}
 */
function versionIn(said) {
  for (const run of said.split(/[^\d.]+/)) {
    const parts = run.split('.');
    const at = parts.findIndex((part, i) => part && parts[i + 1] && parts[i + 2]);
    if (at >= 0) return parts.slice(at, at + 3).join('.');
  }
  return undefined;
}

async function fetchPage(/** @type {string} */ url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return { text: await res.text(), lastModified: res.headers.get('last-modified') || undefined };
}

/** @type {Snapshot} */
const next = { schema: SCHEMA, clis: { ...current.clis } };
let changed = current.schema !== SCHEMA;
for (const cli of catalogClis()) {
  if (only && cli !== only) continue;
  const mod = commandsOf(cli);
  /** @type {Pages} */
  const pages = {};
  /** @type {Record<string, { lastModified: string | undefined }>} */
  const meta = {};
  /** @type {string | undefined} */
  let version;
  try {
    assert(mod);
    const needsVersion = mod.SOURCES.some((s) => s.url && s.url.includes('{tag}'));
    if (needsVersion) {
      const said = from ? readFrom(from, cli, 'version') : runCommand(mod.VERSION_COMMAND);
      version = versionIn(said);
      if (!version) fail(`${cli}: no version in "${said.trim()}"`);
    }
    for (const source of mod.SOURCES) {
      if (from) {
        pages[source.id] = readFrom(from, cli, source.id);
      } else if (source.run) {
        pages[source.id] = runCommand(source.run);
      } else {
        const page = await fetchPage(String(sourceUrl(cli, source, version)));
        pages[source.id] = page.text;
        meta[source.id] = { lastModified: page.lastModified };
      }
    }
  } catch (err) {
    fail(`${cli}: ${messageOf(err)}`);
  }
  if (samePages(current.clis[cli], cli, pages) && (current.clis[cli].cliVersion || undefined) === version) {
    console.log(`${cli}: docs unchanged`);
    continue;
  }
  try {
    next.clis[cli] = buildCli(cli, pages, { meta, version });
  } catch (err) {
    fail(String(messageOf(err)));
  }
  changed = true;
  const read = version ? ` (version ${version})` : '';
  console.log(`${cli}: ${next.clis[cli].entries.length} entries${read}`);
}

const problems = validateSnapshot(next);
if (problems.length) fail(`The new snapshot is not valid:\n  ${problems.join('\n  ')}`);
if (changed) {
  writeFileSync(file, serializeSnapshot(next));
  console.log(`Wrote ${file}`);
} else {
  console.log('No change.');
}
