// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack-tinyasr.js: TinyASR compiled from the pinned commit (here with a stub in the place of git and
// cargo, never the network), and put where the app looks for it, packed or from the sources.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { afterPack, buildTinyAsr, main, TINYASR_REV } = require('../scripts/after-pack-tinyasr');
const program = require(srcPaths.file('src/main/speech/tinyasr-program'));

const X64 = 1;
const ARM64 = 3;

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-tinyasr-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** git and cargo: a checkout gets its licence, a build its program. `calls` keeps what was run. */
const tools = (calls) => (file, args, options) => {
  calls.push({ file, args, env: options.env });
  if (args.includes('checkout')) {
    fs.mkdirSync(args[1], { recursive: true });
    fs.writeFileSync(path.join(args[1], 'LICENSE'), 'its licence');
  }
  if (file === 'cargo') {
    const out = path.join(args[args.indexOf('--target-dir') + 1], 'wasm32-unknown-unknown', 'release');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'tinyasr_web.wasm'), 'the program');
  }
};

/** A packed app, a program that is built already, and what the step says. */
function packed(t, platform, arch) {
  const appOutDir = folder(t);
  const built = { program: path.join(appOutDir, 'built.wasm'), license: path.join(appOutDir, 'built-LICENSE') };
  fs.writeFileSync(built.program, 'the program');
  fs.writeFileSync(built.license, 'its licence');
  const said = [];
  const pack = (env = {}) =>
    afterPack(
      { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } },
      {
        build: () => built,
        env,
        log: (line) => {
          said.push(line);
        },
      },
    );
  return { appOutDir, pack, said };
}

test('it compiles the commit the app is written for, with four jobs and none of the models, and keeps the result', (t) => {
  const cache = folder(t);
  const calls = [];
  const options = { run: tools(calls), env: { TINYASR_CACHE: cache } };
  const files = buildTinyAsr(options);
  assert.equal(TINYASR_REV, program.TINYASR_REV);
  assert.ok(files.program.startsWith(path.join(cache, `${TINYASR_REV}-`)));
  assert.deepEqual([fs.readFileSync(files.program, 'utf8'), fs.readFileSync(files.license, 'utf8')], ['the program', 'its licence']);
  assert.deepEqual(
    calls.map(({ file }) => file),
    ['git', 'git', 'git', 'git', 'cargo'],
  );
  assert.ok(calls[1].args.includes('/web/wasm/') && !calls[1].args.some((arg) => arg.includes('models')));
  assert.ok(calls[2].args.includes(TINYASR_REV));
  const { args, env } = calls[4];
  assert.deepEqual(args.slice(0, 2), ['build', '--release']);
  assert.equal(env.CARGO_BUILD_JOBS, '4');
  assert.match(env.RUSTFLAGS, /\+simd128,\+relaxed-simd --remap-path-prefix=.+=tinyasr$/);
  assert.equal(fs.existsSync(args[args.indexOf('--target-dir') + 1]), false, 'the folder of the build goes');

  assert.deepEqual(buildTinyAsr(options), files);
  assert.equal(calls.length, 5, 'the second time it comes from the cache');
  fs.rmSync(files.license);
  buildTinyAsr({ ...options, env: { TINYASR_CACHE: cache, CARGO_BUILD_JOBS: '2' } });
  assert.equal(calls.at(-1).env.CARGO_BUILD_JOBS, '2');
});

test('without git or cargo it says what is missing and how to go without', (t) => {
  const nothing = folder(t);
  assert.throws(() => buildTinyAsr({ env: { PATH: nothing, Path: nothing, TINYASR_CACHE: nothing } }), /could not be built \(.*git.*rustup target add wasm32-unknown-unknown.*AXIBOARD_SKIP_TINYASR=1/s);
});

test('each app has it where it looks for it, with its licence', async (t) => {
  for (const [platform, arch, ...resources] of [
    ['darwin', ARM64, 'Axiboard.app', 'Contents', 'Resources'],
    ['linux', X64, 'resources'],
    ['win32', X64, 'resources'],
  ]) {
    const { appOutDir, pack, said } = packed(t, platform, arch);
    const resourcesPath = path.join(appOutDir, ...resources);
    assert.equal(await pack(), program.tinyAsrProgram({ resourcesPath, compiled: '/nowhere', exists: fs.existsSync }));
    assert.equal(fs.readFileSync(path.join(resourcesPath, 'bin', 'tinyasr.LICENSE'), 'utf8'), 'its licence');
    assert.match(said[0], /TinyASR c2e03f2 in .*tinyasr\.wasm$/);
  }
});

test('an app goes without it on purpose, and where nothing finds the voice', async (t) => {
  for (const [platform, arch, env, why] of [
    ['linux', X64, { AXIBOARD_SKIP_TINYASR: '1' }, 'left out (AXIBOARD_SKIP_TINYASR=1)'],
    ['darwin', ARM64, { AXIBOARD_SKIP_SPEECH: '1' }, 'left out (AXIBOARD_SKIP_SPEECH=1)'],
    ['win32', ARM64, {}, 'none for win32-arm64'],
  ]) {
    const { pack, said } = packed(t, platform, arch);
    assert.equal(await pack(env), null);
    assert.deepEqual(said, [`  • TinyASR: ${why}`]);
  }
});

test('left to itself the step compiles with what the environment has, and an arch with no name is no reason to go without', async (t) => {
  const { appOutDir } = packed(t, 'linux', X64);
  const env = { PATH: appOutDir, Path: appOutDir, TINYASR_CACHE: path.join(appOutDir, 'cache') };
  await assert.rejects(afterPack({ electronPlatformName: 'linux', arch: 9, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } }, { env }), /could not be built/);
});

test('from the sources it is copied where the app looks for it, or the reason is said', (t) => {
  const dir = folder(t);
  const [to, built] = [path.join(dir, 'tinyasr.wasm'), path.join(dir, 'built.wasm')];
  fs.writeFileSync(built, 'the program');
  const said = [];
  const say = (line) => {
    said.push(line);
  };
  assert.equal(main({ build: () => ({ program: built, license: '' }), to, log: say }), 0);
  assert.equal(fs.readFileSync(to, 'utf8'), 'the program');
  const failing = () => {
    throw new Error('no cargo');
  };
  assert.equal(main({ build: failing, error: say }), 1);
  assert.deepEqual(said, [`TinyASR c2e03f2 in ${to}`, 'no cargo']);
});

test('run by itself it says why it cannot, and ends as a command that failed', (t) => {
  const nothing = folder(t);
  const script = require.resolve('../scripts/after-pack-tinyasr');
  const { status, stderr } = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, PATH: nothing, Path: nothing, TINYASR_CACHE: nothing } });
  assert.equal(status, 1);
  assert.match(stderr, /TinyASR [0-9a-f]{40} could not be built/);
});
