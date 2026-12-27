// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program for Core ML speech models, in the packed app: built where the app looks for it, for a Mac alone, and a
// build that cannot make it stops.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const { afterPack } = require('../scripts/after-pack-core-ml');
const { coreMlProgram } = require(srcPaths.file('src/main/speech/core-ml'));

const X64 = 1;
const ARM64 = 3;

/** A packed app, and what the step runs and says for it. */
function packed(t, { platform = 'darwin', arch = ARM64 } = {}) {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-core-ml-'));
  t.after(() => {
    fs.rmSync(appOutDir, { recursive: true, force: true });
  });
  const ran = [];
  const said = [];
  const run = (file, args) => {
    ran.push([file, args]);
    fs.writeFileSync(args.at(-1), 'the program');
  };
  const pack = (options = {}) =>
    afterPack(
      { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } },
      {
        run,
        env: {},
        log: (line) => {
          said.push(line);
        },
        ...options,
      },
    );
  return { pack, ran, said, resources: path.join(appOutDir, 'Axiboard.app', 'Contents', 'Resources') };
}

test('the program is where the app looks for it, made of all its sources', async (t) => {
  const { pack, ran, said, resources } = packed(t);
  await pack();
  assert.ok(coreMlProgram({ platform: 'darwin', release: '25.0.0', resourcesPath: resources, exists: fs.existsSync }));
  const [[file, args]] = ran;
  assert.deepEqual([file, args[0]], ['/usr/bin/xcrun', 'swiftc']);
  assert.ok(args.includes('arm64-apple-macos14.0'));
  assert.deepEqual(
    args
      .filter((arg) => arg.endsWith('.swift'))
      .map((arg) => path.basename(arg))
      .sort(),
    ['Parakeet.swift', 'main.swift'],
  );
  assert.equal(said.length, 1);
});

test('only an app for a Mac with an Apple processor has it, or none when dictation is left out', async (t) => {
  for (const options of [{ platform: 'linux' }, { platform: 'win32', arch: X64 }, { arch: X64 }, { arch: 'x64' }]) {
    const { pack, ran, said } = packed(t, options);
    await pack();
    assert.deepEqual([ran, said], [[], []]);
  }
  const { pack, ran } = packed(t);
  await pack({ env: { AXIBOARD_SKIP_SPEECH: '1' } });
  assert.deepEqual(ran, []);
});

test('a build that cannot make it stops, and says what is missing', async (t) => {
  const { pack } = packed(t);
  await assert.rejects(
    pack({
      run: () => {
        throw new Error('xcrun: error');
      },
    }),
    /could not be built: xcrun: error\. It needs Xcode/,
  );
});
