// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/pack.mjs: the steps in their order, with stand-ins for what downloads, compiles and packs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PIN } from '../../scripts/fetch-node.mjs';
import { main, pack, parseArgs, TOOLS } from '../../scripts/pack.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/pack.mjs', import.meta.url));

function temp(t) {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-pack-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function put(file, text = '') {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

test('the command line has its defaults', () => {
  assert.deepEqual(parseArgs([], '/s'), { node: undefined, out: '/s/out', formats: ['tar', 'deb'] });
  assert.deepEqual(parseArgs(['--node', '/n', '--out', '/o', '--formats', 'deb'], '/s'), { node: '/n', out: '/o', formats: ['deb'] });
  assert.equal(parseArgs([]).out.endsWith(join('server', 'out')), true);
  assert.throws(() => parseArgs(['--bogus', 'x']), /usage/);
  assert.throws(() => parseArgs(['--node']), /usage/);
  assert.throws(() => parseArgs(['--formats', 'rpm']), /no format "rpm"/);
});

test('the command answers 0 when it packed, and 1 with what stopped it', async () => {
  const asked = [];
  assert.equal(await main(['--formats', 'deb'], { run: async (options) => asked.push(options.formats), err: assert.fail }), 0);
  assert.deepEqual(asked, [['deb']]);
  const said = [];
  const run = async () => {
    throw new Error('no dpkg-deb');
  };
  assert.equal(await main([], { run, err: (error) => said.push(error.message) }), 1);
  assert.deepEqual(said, ['no dpkg-deb']);
});

test('a wrong command line stops the script', () => {
  const run = spawnSync(process.execPath, [SCRIPT, '--bogus'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /usage: pack\.mjs/);
});

test('the pinned Node comes from the cache of fetch-node.mjs', async (t) => {
  const cache = temp(t);
  const name = `node-v${PIN.version}-linux-x64`;
  put(join(cache, name, 'bin', 'node'));
  const before = process.env.AXIBOARD_NODE_CACHE;
  process.env.AXIBOARD_NODE_CACHE = cache;
  t.after(() => {
    if (before === undefined) delete process.env.AXIBOARD_NODE_CACHE;
    else process.env.AXIBOARD_NODE_CACHE = before;
  });
  assert.equal(await TOOLS.node('x64'), join(cache, name));
});

/** server/ with a build, a Node, and tools that only write down what they were asked. */
function setUp(t) {
  const repo = temp(t);
  const server = join(repo, 'server');
  const node = temp(t);
  put(join(server, 'package.json'), JSON.stringify({ version: '1.2.3' }));
  put(join(server, 'dist', 'out', 'tui', 'index.mjs'));
  put(join(node, 'bin', 'node'));
  put(join(node, 'LICENSE'));
  put(join(repo, 'sbom.json'), '{"bomFormat":"CycloneDX"}');
  const asked = [];
  const tools = {
    run: (program, args) => {
      asked.push(program);
      // tar writes the archive whose checksum is taken next, dpkg-deb the package.
      if (program === 'tar') put(args[1], 'tar');
      if (program === 'dpkg-deb') put(args.at(-1), 'deb');
    },
    node: async (arch) => {
      asked.push(`node ${arch}`);
      return node;
    },
    install: ({ root, nodeDir }) => asked.push(`install ${nodeDir === node} ${root.endsWith('Axiboard-Server-1.2.3-linux-x64')}`),
    programs: async (_root, arch) => asked.push(`programs ${arch}`),
    licenses: () => join(repo, 'sbom.json'),
    log: (line) => asked.push(line),
  };
  return { server, node, out: join(repo, 'out'), asked, tools };
}

test('the folder is staged, then the archive, the deb and the SBOM are made', async (t) => {
  const { server, out, asked, tools } = setUp(t);
  const made = await pack({ node: undefined, out, formats: ['tar', 'deb'] }, { server, arch: 'x64', env: {}, tools });
  assert.deepEqual(asked.slice(0, 3), ['node x64', 'install true true', 'programs x64']);
  assert.deepEqual(
    made.map((file) => file.slice(out.length + 1)),
    ['Axiboard-Server-1.2.3-linux-x64.cdx.json', 'Axiboard-Server-1.2.3-linux-x64.tar.gz', 'Axiboard-Server-1.2.3-linux-x64.tar.gz.sha256', 'axiboard-server_1.2.3_amd64.deb', 'axiboard-server_1.2.3_amd64.deb.sha256'],
  );
  assert.match(readFileSync(made[0], 'utf8'), /CycloneDX/);
  assert.equal(existsSync(join(out, 'Axiboard-Server-1.2.3-linux-x64', 'bin', 'axiboard-server')), true);
});

test('a test package may be made without its licences, with a Node of one’s own and one format', async (t) => {
  const { server, node, out, asked, tools } = setUp(t);
  const made = await pack({ node, out, formats: [] }, { server, arch: 'x64', env: { AXIBOARD_PACK_INCOMPLETE: '1' }, tools });
  assert.deepEqual(made, []);
  assert.equal(asked[0], 'install true true');
});

test('a folder with the library of the dictation is loaded with its Node before it is packed', async (t) => {
  const { server, out, asked, tools } = setUp(t);
  const install = ({ root }) => mkdirSync(join(root, 'app', 'node_modules', 'transcribe-cpp'), { recursive: true });
  await pack({ node: undefined, out, formats: [] }, { server, arch: 'x64', env: { AXIBOARD_PACK_INCOMPLETE: '1' }, tools: { ...tools, install } });
  assert.ok(asked.includes(join(out, 'Axiboard-Server-1.2.3-linux-x64', 'node', 'bin', 'node')));
});
