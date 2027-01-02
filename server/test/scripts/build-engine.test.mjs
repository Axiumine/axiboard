// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine as it is built and run: src/main of the desktop app, on Node with no display, over folders of its own.
import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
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
  const deck = require('node:path').join(process.env.HOME, 'deck.pptx');
  require('node:fs').writeFileSync(deck, 'deck');
  const read = await engine.link.computer('read-file-for-panel', deck);
  const out = {
    deck: { ok: read.ok, previewType: read.previewType, previewUrl: read.previewUrl ?? null, base64: read.base64 },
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

/** The built utility-host gives a worker the port it was written for, and ends with whoever started it. */
async function hostRunsAWorker(dist, made) {
  const worker = path.join(made, 'worker.cjs');
  fs.writeFileSync(worker, "process.parentPort.on('message', ({ data }) => process.parentPort.postMessage({ heard: data }));");
  // Not measured: its source is, by test/electron/utility-process.test.mjs. The bundle's ranges, mapped back onto the
  // source, would count as branches that nothing runs.
  const env = { ...process.env, NODE_V8_COVERAGE: '' };
  const child = fork(path.join(dist, 'out', 'main', 'utility-host.js'), [worker], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], env });
  child.send(Float32Array.of(1));
  const [said] = await once(child, 'message');
  assert.deepEqual(said, { heard: Float32Array.of(1) });
  const ended = once(child, 'exit');
  child.disconnect();
  assert.deepEqual(await ended, [0, null]);
}

test('the built engine starts, runs a session and stops, with nothing on the screen', async (t) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-engine-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const dist = path.join(made, 'dist');
  const home = path.join(made, 'home');
  fs.mkdirSync(home);
  await buildEngine(SERVER, dist);
  assert.ok(fs.existsSync(path.join(dist, 'templates')));
  await hostRunsAWorker(dist, made);
  const inputs = ['engine', 'processes', 'workers'].flatMap((name) => Object.keys(JSON.parse(fs.readFileSync(path.join(dist, 'licenses', 'meta', `${name}.json`), 'utf8')).inputs));
  assert.ok(inputs.includes('../src/main/main.ts') && inputs.includes('../src/main/agent-guard.ts'));
  const probe = path.join(made, 'probe.cjs');
  fs.writeFileSync(probe, PROBE);
  const env = { PATH: '/usr/bin:/bin', HOME: home, SHELL: '/bin/sh', AXIBOARD_DATA_DIR: path.join(made, 'data'), AXIBOARD_HC: '/nonexistent', NODE_PATH: path.join(SERVER, 'node_modules') };
  const run = spawnSync(process.execPath, [probe, path.join(dist, 'out', 'main', 'engine.js')], { env, encoding: 'utf8', timeout: 90_000 });
  assert.equal(run.stderr, '');
  // The package holds no page that draws a presentation: one is read all the same, as the terminal takes it.
  assert.equal(fs.existsSync(path.join(dist, 'out', 'renderer', 'pptx-preview.html')), false);
  const presentation = { ok: true, previewType: 'pptx', previewUrl: null, base64: Buffer.from('deck').toString('base64') };
  assert.deepEqual(JSON.parse(run.stdout), { deck: presentation, version: JSON.parse(fs.readFileSync(path.join(SERVER, 'package.json'), 'utf8')).version, projects: [], remote: false, reset: true });
  assert.deepEqual(fs.readdirSync(path.join(made, 'data', 'running')), []);

  // A database that does not open reaches whoever started the engine, with what the desktop app would say.
  fs.writeFileSync(path.join(made, 'data', 'axiboard.db'), 'not a database, and long enough to be read as one'.repeat(100));
  for (const beside of ['-wal', '-shm']) fs.rmSync(path.join(made, 'data', `axiboard.db${beside}`), { force: true });
  const broken = spawnSync(process.execPath, [probe, path.join(dist, 'out', 'main', 'engine.js')], { env, encoding: 'utf8', timeout: 90_000 });
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /could not open its database/);
});

test('a source that is missing stops the build', async (t) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-engine-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  fs.mkdirSync(path.join(made, 'src', 'workers'), { recursive: true });
  await assert.rejects(async () => buildEngine(path.join(made, 'server')), /no src\/main\/agent-guard/);
});

/** A repository with just enough in it: a server/ with an engine and an interface. */
function repository(t) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-repo-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const files = {
    'agent-guard.js': '',
    'btw-hook.js': '',
    'templates/one/template.json': '{}',
    'src/main/agent-guard.ts': '',
    'src/main/ide-bridge.ts': '',
    'src/workers/one.ts': "console.log('from a thread');\n",
    'server/package.json': '{"version":"4.5.6"}',
    'server/src/electron/index.ts': "export const app = 'stand-in';\n",
    'server/src/electron/updater.ts': '',
    'server/src/electron/utility-host.ts': "process.stdout.write('the host');\n",
    'server/src/engine/console.ts': 'const console = { log: () => undefined };\nexport { console };\n',
    'server/src/engine/worker-console.ts': "const console = { log: () => 'to the log' };\nexport { console };\n",
    'server/src/engine/entry.ts': "import { app } from 'electron';\nexport const start = () => console.log(app);\n",
    'server/src/index.tsx': "process.stdout.write('the interface');\n",
  };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(made, name)), { recursive: true });
    fs.writeFileSync(path.join(made, name), text);
  }
  return path.join(made, 'server');
}

/** The page of show_ui in such a repository, with a script of its own that stands for the desktop app's. */
function withDevicePage(server, packages) {
  const root = path.join(server, '..');
  fs.mkdirSync(path.join(root, 'src', 'renderer', 'genui'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'renderer', 'genui', 'device-page.tsx'), '');
  if (packages) fs.mkdirSync(path.join(root, 'node_modules', '@openuidev', 'react-ui'), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'));
  const script = "import fs from 'node:fs';\nimport path from 'node:path';\nexport const buildDeviceGenUi = async ({ outDir }) => fs.writeFileSync(path.join(outDir, 'genui-device.html'), 'page');\n";
  fs.writeFileSync(path.join(root, 'scripts', 'build-renderer.mjs'), script);
}

test('the page a phone draws an interface in is built when the root has its packages, and said when it has not', async (t) => {
  const warn = t.mock.method(console, 'warn', () => undefined);
  const [full, bare] = [repository(t), repository(t)];
  withDevicePage(full, true);
  withDevicePage(bare, false);
  await buildEngine(full);
  await buildEngine(bare);
  const page = (server) => path.join(server, 'dist', 'out', 'renderer', 'genui-device.html');
  assert.equal(fs.readFileSync(page(full), 'utf8'), 'page');
  assert.equal(fs.existsSync(page(bare)), false);
  assert.equal(warn.mock.calls.length, 1);
  assert.match(warn.mock.calls[0].arguments[0], /no page for show_ui/);
});

test('a server is built as its engine, with the stand-in for electron, and its interface', async (t) => {
  const server = repository(t);
  await build(server);
  const out = path.join(server, 'dist', 'out');
  const engine = fs.readFileSync(path.join(out, 'main', 'engine.js'), 'utf8');
  assert.match(engine, /stand-in/);
  assert.doesNotMatch(engine, /require\("electron"\)/);
  assert.ok(fs.existsSync(path.join(out, 'workers', 'one.js')));
  const meta = JSON.parse(fs.readFileSync(path.join(server, 'dist', 'licenses', 'meta', 'workers.json'), 'utf8'));
  assert.ok('dist/out/workers/one.js' in meta.outputs);
  assert.match(fs.readFileSync(path.join(out, 'workers', 'one.js'), 'utf8'), /to the log/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(server, 'dist', 'package.json'), 'utf8')), { name: 'axiboard-server', version: '4.5.6', type: 'commonjs' });
  const run = spawnSync(process.execPath, [path.join(out, 'tui', 'index.mjs')], { encoding: 'utf8', env: {} });
  assert.equal(run.stdout, 'the interface');
  assert.equal(spawnSync(process.execPath, [path.join(out, 'main', 'utility-host.js')], { encoding: 'utf8', env: {} }).stdout, 'the host');
});
