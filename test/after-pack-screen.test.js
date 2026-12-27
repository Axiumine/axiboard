// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program that sees the screen of a Mac, in the packed app: an app of its
// own with the name and the id of the app it is for, and a build that cannot
// make it stops.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { afterPack } = require('../scripts/after-pack-screen');

const X64 = 1;
const ARM64 = 3;

/** A packed Mac app, and what the step runs and says for it. */
function packed(t, { platform = 'darwin', arch = ARM64, name = 'Axiboard', id = 'com.axiumine.axiboard', icon = true } = {}) {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-screen-'));
  t.after(() => {
    fs.rmSync(appOutDir, { recursive: true, force: true });
  });
  const contents = path.join(appOutDir, `${name}.app`, 'Contents');
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  if (icon) fs.writeFileSync(path.join(contents, 'Resources', 'icon.icns'), 'the icon');
  const ran = [];
  const said = [];
  const run = (file, args) => {
    ran.push([file, args]);
    fs.writeFileSync(args.at(-1), 'the program');
  };
  const pack = (options = {}) =>
    afterPack(
      { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: name, id, version: '1.2.3' } } },
      {
        run,
        env: {},
        log: (line) => {
          said.push(line);
        },
        ...options,
      },
    );
  return { pack, ran, said, inProgram: (...parts) => path.join(contents, 'Helpers', `${name} Screen.app`, 'Contents', ...parts), helpers: path.join(contents, 'Helpers') };
}

test('the program is an app in the app, with its name, its id and its version', async (t) => {
  const { pack, ran, said, inProgram } = packed(t);
  await pack();
  const about = fs.readFileSync(inProgram('Info.plist'), 'utf8');
  for (const [key, text] of [
    ['CFBundleIdentifier', 'com.axiumine.axiboard.screen'],
    ['CFBundleDisplayName', 'Axiboard Screen'],
    ['CFBundleShortVersionString', '1.2.3'],
    ['CFBundleExecutable', 'axiboard-screen'],
  ]) {
    assert.ok(about.includes(`<key>${key}</key>\n  <string>${text}</string>`), key);
  }
  assert.match(about, /<key>LSUIElement<\/key>\n {2}<true\/>/);
  assert.equal(fs.readFileSync(inProgram('MacOS', 'axiboard-screen'), 'utf8'), 'the program');
  assert.equal(fs.readFileSync(inProgram('Resources', 'icon.icns'), 'utf8'), 'the icon');
  for (const list of ['screen/private-apps.json', 'hands/never-apps.json', 'hands/allowed-keys.json']) {
    assert.deepEqual(JSON.parse(fs.readFileSync(inProgram('Resources', path.basename(list)), 'utf8')), require(`../src/main/${list}`));
  }
  const [[file, args]] = ran;
  assert.deepEqual([file, args[0]], ['/usr/bin/xcrun', 'swiftc']);
  assert.ok(args.includes('arm64-apple-macos14.0'));
  const built = args.filter((arg) => arg.endsWith('.swift')).map((arg) => path.basename(arg));
  assert.ok(built.includes('main.swift') && built.includes('Desk.swift'));
  assert.equal(said.length, 1);
});

test('the one of a test package is another app to macOS, and what was there before is replaced', async (t) => {
  const { pack, inProgram } = packed(t, { name: 'Axiboard-Test', id: 'com.axiumine.axiboard.test', icon: false });
  fs.mkdirSync(inProgram('Resources'), { recursive: true });
  fs.writeFileSync(inProgram('Resources', 'old'), '');
  await pack();
  assert.match(fs.readFileSync(inProgram('Info.plist'), 'utf8'), /com\.axiumine\.axiboard\.test\.screen/);
  assert.deepEqual(fs.readdirSync(inProgram('Resources')).sort(), ['allowed-keys.json', 'never-apps.json', 'private-apps.json']);
});

test('only an app for a Mac with an Apple processor has it, or none when it is left out on purpose', async (t) => {
  for (const options of [{ platform: 'linux' }, { platform: 'win32', arch: X64 }, { arch: X64 }, { arch: 'x64' }]) {
    const { pack, ran, said } = packed(t, options);
    await pack();
    assert.deepEqual([ran, said], [[], []]);
  }
  const { pack, ran, said, helpers } = packed(t);
  await pack({ env: { AXIBOARD_SKIP_SCREEN: '1' } });
  assert.deepEqual([ran, fs.existsSync(helpers)], [[], false]);
  assert.match(said[0], /left out/);
});

test('a build that cannot make it stops, and says what it needs', async (t) => {
  const { pack } = packed(t);
  await assert.rejects(
    pack({
      run: () => {
        throw new Error('no swiftc');
      },
    }),
    /could not be built: no swiftc.*xcode-select --install.*AXIBOARD_SKIP_SCREEN=1/,
  );
});
