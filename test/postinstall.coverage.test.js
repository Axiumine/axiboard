// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/postinstall.js: the install of the native dependencies for Electron
// (with its fallback) and the signing and permissions of the native modules.
// Nothing here runs a real install: the commands are stubs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, '..', 'scripts', 'postinstall.js');
const cp = require('node:child_process');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postinstall-cov-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * postinstall.js loaded with child_process and the console replaced: every
 * command it runs and every line it prints goes to `events`, and the commands
 * named in `failing` throw. `signFails` makes codesign throw.
 */
function load({ failing = [], signFails = () => false } = {}) {
  const events = [];
  const saved = { execSync: cp.execSync, execFileSync: cp.execFileSync, log: console.log, error: console.error, cache: require.cache[SCRIPT] };
  cp.execSync = (command) => {
    events.push(`run ${command}`);
    if (failing.includes(command)) throw new Error(`${command} failed`);
  };
  cp.execFileSync = (program, args) => {
    if (program === 'codesign') {
      events.push(`sign ${args.at(-1)}`);
      if (signFails(args.at(-1))) throw new Error('no signature');
      return;
    }
    events.push(`node ${path.basename(args[0])}`);
  };
  console.log = (...args) => events.push(`log ${args.join(' ')}`);
  console.error = (...args) => events.push(`error ${args.join(' ')}`);
  delete require.cache[SCRIPT];
  const mod = require(SCRIPT);
  const restore = () => {
    cp.execSync = saved.execSync;
    cp.execFileSync = saved.execFileSync;
    console.log = saved.log;
    console.error = saved.error;
    if (saved.cache) require.cache[SCRIPT] = saved.cache;
    else delete require.cache[SCRIPT];
  };
  return { mod, events, restore };
}

const APP_DEPS = 'npx electron-builder install-app-deps';
const REBUILD = 'npx @electron/rebuild -f -m . -o better-sqlite3';

test('the Electron binary is fetched, then the native dependencies are installed for it', () => {
  const { mod, events, restore } = load();
  try {
    mod.installNativeDependencies();
  } finally {
    restore();
  }
  assert.deepEqual(events, ['node install.js', `run ${APP_DEPS}`]);
});

test('when the install of the native dependencies fails only better-sqlite3 is rebuilt', () => {
  const { mod, events, restore } = load({ failing: [APP_DEPS] });
  try {
    mod.installNativeDependencies();
  } finally {
    restore();
  }
  assert.deepEqual(events, ['node install.js', `run ${APP_DEPS}`, 'error electron-builder install-app-deps failed: npx electron-builder install-app-deps failed', 'log Attempting fallback: rebuilding better-sqlite3 for Electron...', `run ${REBUILD}`, 'log Fallback rebuild succeeded.']);
});

test('when the fallback fails too, the install says so and goes on', () => {
  const { mod, events, restore } = load({ failing: [APP_DEPS, REBUILD] });
  try {
    mod.installNativeDependencies();
  } finally {
    restore();
  }
  assert.equal(events.at(-1), `error Fallback rebuild also failed: ${REBUILD} failed`);
  assert.equal(events.includes('log Fallback rebuild succeeded.'), false);
});

test('every .node file of node_modules is signed, and the failure of one stops no other', () => {
  withTempDir((root) => {
    const a = path.join(root, 'node_modules', 'a', 'a.node');
    const b = path.join(root, 'node_modules', 'b', 'deep', 'b.node');
    for (const file of [a, b, path.join(root, 'node_modules', 'a', 'readme.md')]) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '');
    }
    const { mod, events, restore } = load({ signFails: (file) => file === a });
    try {
      mod.prepareNativeModules(root);
    } finally {
      restore();
    }
    assert.deepEqual(events.sort(), [`sign ${a}`, `sign ${b}`].sort());
  });
});

test(
  'the spawn helpers of node-pty are made executable, and a folder without them is left alone',
  {
    skip: process.platform === 'win32',
  },
  () => {
    withTempDir((root) => {
      const helper = path.join(root, 'node_modules', 'node-pty', 'prebuilds', 'linux-x64', 'spawn-helper');
      fs.mkdirSync(path.dirname(helper), { recursive: true });
      fs.writeFileSync(helper, '');
      fs.chmodSync(helper, 0o600);
      const { mod, restore } = load();
      try {
        mod.prepareNativeModules(root);
      } finally {
        restore();
      }
      assert.equal(fs.statSync(helper).mode & 0o777, 0o755);
    });
    withTempDir((root) => {
      const { mod, events, restore } = load();
      try {
        assert.doesNotThrow(() => mod.prepareNativeModules(root));
      } finally {
        restore();
      }
      assert.deepEqual(events, []);
      assert.deepEqual(fs.readdirSync(root), []);
    });
  },
);

test(
  'a spawn helper that cannot be made executable (a link to nothing) does not fail the install',
  {
    skip: process.platform === 'win32',
  },
  () => {
    withTempDir((root) => {
      const helper = path.join(root, 'node_modules', 'node-pty', 'prebuilds', 'linux-x64', 'spawn-helper');
      fs.mkdirSync(path.dirname(helper), { recursive: true });
      fs.symlinkSync(path.join(root, 'gone'), helper);
      const { mod, events, restore } = load();
      try {
        assert.doesNotThrow(() => mod.prepareNativeModules(root));
      } finally {
        restore();
      }
      assert.deepEqual(events, []);
      assert.equal(fs.existsSync(helper), false);
      assert.equal(fs.lstatSync(helper).isSymbolicLink(), true);
    });
  },
);

test(
  'run as a command it installs, then signs the modules, through the stubs of a preload',
  {
    skip: process.platform === 'win32',
  },
  () => {
    withTempDir((dir) => {
      const preload = path.join(dir, 'stubs.cjs');
      fs.writeFileSync(
        preload,
        `
const cp = require('node:child_process');
const fs = require('node:fs');
cp.execSync = (command) => { process.stdout.write('exec ' + command + '\\n'); };
cp.execFileSync = (program, args) => { process.stdout.write('file ' + require('node:path').basename(program) + ' ' + args[0].split('/').pop() + '\\n'); };
fs.chmodSync = () => undefined;
`,
      );
      const result = spawnSync(process.execPath, ['--require', preload, SCRIPT], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      const lines = result.stdout.trim().split('\n');
      assert.equal(lines[0].startsWith('file node install.js'), true);
      assert.equal(lines[1], `exec ${APP_DEPS}`);
      assert.ok(
        lines.slice(2).every((line) => line.startsWith('file codesign ')),
        lines.slice(2).join('\n'),
      );
    });
  },
);
