// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine as it is built and run: src/main of the desktop app, on Node with no display, over folders of its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildEngine } from '../../scripts/build-engine.mjs';
import { build } from '../../scripts/build.mjs';

const SERVER = fileURLToPath(new URL('../..', import.meta.url));

const PROBE = `
const { start } = require(process.argv[2]);
(async () => {
  const engine = await start();
  const heard = [];
  engine.link.onEvent((event) => heard.push(event.event));
  const projects = await engine.link.request('get-projects');
  const launched = await engine.link.request('launch-session', { mode: 'new', projectPath: process.env.HOME, runtime: 'terminal' });
  await engine.link.request('attach-terminal', launched.sessionId);
  const out = {
    version: engine.version,
    projects,
    remote: (await engine.link.computer('remote-access-status')).running,
    reset: heard.includes('terminal-reset'),
  };
  await engine.link.request('stop-session', launched.sessionId);
  await engine.stop();
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
})().catch((error) => { process.stderr.write(String(error.stack)); process.exit(1); });
`;

test('the built engine starts, runs a session and stops, with nothing on the screen', async (t) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-engine-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const dist = path.join(made, 'dist');
  const home = path.join(made, 'home');
  fs.mkdirSync(home);
  await buildEngine(SERVER, dist);
  assert.ok(fs.existsSync(path.join(dist, 'templates')));
  const inputs = ['engine', 'processes'].flatMap((name) => Object.keys(JSON.parse(fs.readFileSync(path.join(dist, 'licenses', 'meta', `${name}.json`), 'utf8')).inputs));
  assert.ok(inputs.includes('../src/main/main.ts') && inputs.includes('../src/main/agent-guard.ts'));
  const probe = path.join(made, 'probe.cjs');
  fs.writeFileSync(probe, PROBE);
  const env = { PATH: '/usr/bin:/bin', HOME: home, SHELL: '/bin/sh', AXIBOARD_DATA_DIR: path.join(made, 'data'), AXIBOARD_HC: '/nonexistent', NODE_PATH: path.join(SERVER, 'node_modules') };
  const run = spawnSync(process.execPath, [probe, path.join(dist, 'out', 'main', 'engine.js')], { env, encoding: 'utf8', timeout: 90_000 });
  assert.equal(run.stderr, '');
  assert.deepEqual(JSON.parse(run.stdout), { version: JSON.parse(fs.readFileSync(path.join(SERVER, 'package.json'), 'utf8')).version, projects: [], remote: false, reset: true });
  assert.deepEqual(fs.readdirSync(path.join(made, 'data', 'running')), []);
});

test('a source that is missing stops the build', async (t) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-engine-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  fs.mkdirSync(path.join(made, 'src', 'workers'), { recursive: true });
  await assert.rejects(async () => buildEngine(path.join(made, 'server')), /no src\/main\/agent-guard/);
});

/** A repository with just enough in it: a server/ with an engine and no interface yet. */
function repository(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-repo-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const files = {
    'agent-guard.js': '',
    'btw-hook.js': '',
    'templates/one/template.json': '{}',
    'src/main/agent-guard.ts': '',
    'src/main/ide-bridge.ts': '',
    'src/workers/one.ts': '',
    'server/package.json': '{"version":"4.5.6"}',
    'server/src/electron/index.ts': "export const app = 'stand-in';\n",
    'server/src/electron/updater.ts': '',
    'server/src/engine/console.ts': 'const console = { log: () => undefined };\nexport { console };\n',
    'server/src/engine/entry.ts': "import { app } from 'electron';\nexport const start = () => console.log(app);\n",
    'server/src/engine/start.ts': "export const startEngine = async () => ({ version: '4.5.6', dataDir: '/data' });\n",
  };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(made, name)), { recursive: true });
    fs.writeFileSync(path.join(made, name), text);
  }
  return path.join(made, 'server');
}

test('a server with no interface is built as the engine alone, with the stand-in for electron', async (t) => {
  const server = repository(t);
  await build(server);
  const out = path.join(server, 'dist', 'out');
  const engine = fs.readFileSync(path.join(out, 'main', 'engine.js'), 'utf8');
  assert.match(engine, /stand-in/);
  assert.doesNotMatch(engine, /require\("electron"\)/);
  assert.ok(fs.existsSync(path.join(out, 'workers', 'one.js')));
  const meta = JSON.parse(fs.readFileSync(path.join(server, 'dist', 'licenses', 'meta', 'processes.json'), 'utf8'));
  assert.ok('dist/out/workers/one.js' in meta.outputs);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(server, 'dist', 'package.json'), 'utf8')), { name: 'axiboard-server', version: '4.5.6', type: 'commonjs' });
  const run = spawnSync(process.execPath, [path.join(out, 'tui', 'index.mjs')], { encoding: 'utf8', env: {} });
  assert.match(run.stdout, /Axiboard Server 4\.5\.6 is running on \/data/);
});
