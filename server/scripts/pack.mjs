#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Packs Axiboard Server: from server/dist and a pinned Node 26, a folder that runs by itself, and from that folder the
// archive (install-server.sh) and the deb.
//
//   node scripts/pack.mjs [--node <folder>] [--out <folder>] [--formats tar,deb]
//
// The Node is the one of node-version.json (fetch-node.mjs downloads and checks it), or the distribution in --node. It
// packs for the processor it runs on: the native packages are compiled or chosen for it. The programs it carries are
// those of the desktop, with its pins (scripts/after-pack-*.js): AXIBOARD_SKIP_HC, _GH, _GLAB, _GIT_MQ and _TINYASR leave
// one out of a test package, whose licence check then stops it unless AXIBOARD_PACK_INCOMPLETE=1. TinyASR is compiled
// here, with cargo and the wasm32-unknown-unknown target.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cacheDir, fetchNode } from './fetch-node.mjs';
import { checkNative, checkSpeech, copyBuild, copyNode, installPackages, prunePackages, writeLauncher, writeUpdater } from './pack/folder.mjs';
import { writeLicenses } from './pack/licenses.mjs';
import { archiveName, buildArchive, buildDeb, writeChecksum } from './pack/packages.mjs';
import { addPrograms } from './pack/programs.mjs';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORMATS = ['tar', 'deb'];

const OPTIONS = ['--node', '--out', '--formats'];

/** The options of the command line, with their defaults. */
export function parseArgs(argv, server = SERVER) {
  const options = { node: undefined, out: path.join(server, 'out'), formats: FORMATS };
  for (let at = 0; at < argv.length; at += 2) {
    const [name, value] = [argv[at], argv[at + 1]];
    if (!OPTIONS.includes(name) || value === undefined) throw new Error(`usage: pack.mjs [--node <folder>] [--out <folder>] [--formats tar,deb]; not "${name}"`);
    options[name.slice(2)] = name === '--formats' ? value.split(',') : path.resolve(value);
  }
  const unknown = options.formats.find((format) => !FORMATS.includes(format));
  if (unknown !== undefined) throw new Error(`there is no format "${unknown}": ${FORMATS.join(', ')}`);
  return options;
}

/** The folder of the pinned Node, from the cache or downloaded. */
const pinnedNode = (arch) => fetchNode({ cache: cacheDir(process.env), arch });

/** What the steps use of the outside world; a test gives its own. */
export const TOOLS = {
  run: execFileSync,
  node: pinnedNode,
  install: installPackages,
  programs: addPrograms,
  licenses: writeLicenses,
  log: console.log,
};

/** The folder that runs by itself, in `out`. */
async function stage({ node, out }, { server, arch, version }, tools) {
  const root = path.join(out, archiveName(version, arch));
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  const nodeDir = node ?? (await tools.node(arch));
  copyNode(nodeDir, root);
  tools.install({ serverDir: server, root, nodeDir, run: tools.run });
  copyBuild(path.join(server, 'dist'), root);
  prunePackages(root, arch);
  writeLauncher(root);
  writeUpdater(root);
  await tools.programs(root, arch);
  checkNative(root, tools.run);
  checkSpeech(root, tools.run);
  return root;
}

/** The licences in the folder, and the build's SBOM beside the packages. */
function licences(root, { server, arch, version }, out, tools) {
  const sbom = tools.licenses({ repo: path.join(server, '..'), root, distDir: path.join(server, 'dist') });
  const file = path.join(out, `${archiveName(version, arch)}.cdx.json`);
  fs.copyFileSync(sbom, file);
  return file;
}

/** Packs, and answers the files it made. */
export async function pack(options, { server = SERVER, arch = process.arch, env = process.env, tools = TOOLS } = {}) {
  const { version } = JSON.parse(fs.readFileSync(path.join(server, 'package.json'), 'utf8'));
  const about = { server, arch, version };
  fs.mkdirSync(options.out, { recursive: true });
  const root = await stage(options, about, tools);
  const made = env.AXIBOARD_PACK_INCOMPLETE === '1' ? [] : [licences(root, about, options.out, tools)];
  if (options.formats.includes('tar')) made.push(...buildArchive(root, options.out, tools.run));
  if (options.formats.includes('deb')) {
    const deb = buildDeb({ root, version, arch, outDir: options.out, run: tools.run });
    made.push(deb, writeChecksum(deb));
  }
  tools.log(`pack: ${made.map((file) => path.basename(file)).join(', ')}`);
  return made;
}

/** The command. Answers the exit status, and prints what stopped it. */
export async function main(argv, { run = pack, err = console.error } = {}) {
  try {
    await run(parseArgs(argv));
    return 0;
  } catch (error) {
    err(error);
    return 1;
  }
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
