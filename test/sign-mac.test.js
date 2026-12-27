// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The signature of the Mac app (scripts/sign-mac.mjs): the Developer ID of Axiboard's team when the build has it, ad hoc
// when it has none, no other certificate by mistake, and the dmg sent to Apple after the build.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { X509Certificate } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

const load = () => import('../scripts/sign-mac.mjs');

const pem = (name) => readFileSync(path.join(__dirname, 'fixtures/sign-mac', `${name}.crt`), 'utf8');
const hashOf = (name) => new X509Certificate(pem(name)).fingerprint.replaceAll(':', '');
const KEYCHAIN = '/tmp/build.keychain';

/**
 * A fake `security`: the keychain holds the certificates `all`, and has the keys of `withKey`. Anything else is answered
 * by `others`, which gets the command.
 */
function fakeRun({ all = [], withKey = all, others = () => '' } = {}) {
  const asked = [];
  const run = (file, args) => {
    asked.push([file, ...args]);
    if (args[0] === 'find-identity') return withKey.map((name, i) => `  ${i + 1}) ${hashOf(name)} "${name}" (CSSMERR_TP_NOT_TRUSTED)\n`).join('') + `     ${withKey.length} identities found\n`;
    if (args[0] === 'find-certificate') return all.map(pem).join('');
    return others(file, args);
  };
  return { asked, run };
}

/** A signature of `options`: what codesign was given, and what was asked of the system. */
async function signed(options, keychain = {}, env = {}) {
  const { sign } = await load();
  const { asked, run } = fakeRun(keychain);
  let given = null;
  await sign(options, null, {
    run,
    env,
    signApp: async (with_) => {
      given = with_;
    },
  });
  return { asked, given };
}

const APP = { app: '/dist/Axiboard.app', identity: '-', identityValidation: false, platform: 'darwin' };

test('a build without a certificate is signed ad hoc, as electron-builder asks', async () => {
  const { asked, given } = await signed(APP);
  assert.deepEqual(given, APP);
  assert.deepEqual(asked, []);
});

test("with the certificate in the build's keychain the app is signed with the Developer ID of the team, named by its fingerprint", async () => {
  const { TEAM } = await load();
  assert.match(TEAM, /^[0-9A-Z]{10}$/);
  const options = { ...APP, keychain: KEYCHAIN };
  const { asked, given } = await signed(options, { all: ['other-team', 'team'] });
  const { optionsForFile, ...rest } = given;
  assert.deepEqual(rest, { ...options, identity: hashOf('team') });
  assert.equal(typeof optionsForFile, 'function');
  assert.deepEqual(asked, [
    ['/usr/bin/security', 'find-identity', '-p', 'codesigning', KEYCHAIN],
    ['/usr/bin/security', 'find-certificate', '-a', '-p', KEYCHAIN],
  ]);
});

test('every program in the app gets the hardened runtime and keeps its entitlements, whatever the configuration says', async () => {
  const seen = [];
  const optionsForFile = (file, about) => {
    seen.push([file, about]);
    return { entitlements: `${file}.plist`, hardenedRuntime: false, timestamp: 'none' };
  };
  const { given } = await signed({ ...APP, keychain: KEYCHAIN, optionsForFile }, { all: ['team'] });
  assert.deepEqual(given.optionsForFile('/dist/Axiboard.app/Contents/Resources/bin/gh', { about: 'gh' }), {
    entitlements: '/dist/Axiboard.app/Contents/Resources/bin/gh.plist',
    hardenedRuntime: true,
    timestamp: 'none',
  });
  assert.deepEqual(seen, [['/dist/Axiboard.app/Contents/Resources/bin/gh', { about: 'gh' }]]);

  const { given: bare } = await signed({ ...APP, keychain: KEYCHAIN }, { all: ['team'] });
  assert.deepEqual(bare.optionsForFile('/dist/Axiboard.app', {}), { hardenedRuntime: true });
});

test('the microphone is for the app and its helpers: the other programs in it are signed without it', async () => {
  const app = '/dist/Axiboard.app';
  // As electron-builder does: the app has its entitlements, everything in it the ones of entitlementsInherit.
  const optionsForFile = (file) => ({ entitlements: file === app ? 'app.plist' : 'inherit.plist' });
  const helpers = ['Axiboard Helper', 'Axiboard Helper (Renderer)', 'Axiboard Helper (GPU)', 'Axiboard Helper (Plugin)'].map((name) => `${app}/Contents/Frameworks/${name}.app`);
  const others = ['bin/gh', 'bin/glab', 'bin/herdr-core', 'bin/git-mq', 'bin/Fake Helper.app', 'app.asar.unpacked/node_modules/koffi/koffi.node'].map((name) => `${app}/Contents/Resources/${name}`);
  for (const keychain of [undefined, KEYCHAIN]) {
    const { given } = await signed({ ...APP, optionsForFile, ...(keychain ? { keychain } : {}) }, { all: ['team'] });
    const entitlementsOf = (file) => given.optionsForFile(file, {}).entitlements;
    assert.equal(entitlementsOf(app), 'app.plist');
    for (const helper of helpers) assert.equal(entitlementsOf(helper), 'app.plist', helper);
    assert.equal(entitlementsOf(`${helpers[0]}/Contents/MacOS/Axiboard Helper`), 'app.plist');
    for (const other of others) assert.equal(entitlementsOf(other), 'inherit.plist', other);
    assert.equal(entitlementsOf(`${app}/Contents/Frameworks/Electron Framework.framework`), 'inherit.plist');
  }
});

test('the program that sees the screen has no entitlement at all, so nothing can be loaded into it', async () => {
  const screen = '/dist/Axiboard-Test.app/Contents/Helpers/Axiboard-Test Screen.app';
  const optionsForFile = (file) => ({ entitlements: file.endsWith('Axiboard-Test.app') ? 'app.plist' : 'inherit.plist', timestamp: 'none' });
  for (const keychain of [undefined, KEYCHAIN]) {
    const { given } = await signed({ ...APP, app: '/dist/Axiboard-Test.app', optionsForFile, ...(keychain ? { keychain } : {}) }, { all: ['team'] });
    for (const file of [screen, `${screen}/Contents/MacOS/axiboard-screen`]) {
      const { entitlements, timestamp, hardenedRuntime } = given.optionsForFile(file, {});
      assert.equal(hardenedRuntime, true);
      assert.equal(path.relative(path.join(__dirname, '..'), entitlements), 'build/entitlements.mac.screen.plist');
      assert.equal(timestamp, 'none');
      assert.doesNotMatch(readFileSync(entitlements, 'utf8'), /<key>/);
    }
    assert.equal(given.optionsForFile('/dist/Axiboard-Test.app/Contents/Resources/bin/gh', {}).entitlements, 'inherit.plist');
  }
});

test('only the entitlements of the app name the microphone, and macOS is told what it is for', () => {
  const plist = (file) => readFileSync(path.join(__dirname, '..', file), 'utf8');
  const { entitlements, entitlementsInherit, extendInfo } = pkg.build.mac;
  const MICROPHONE = '<key>com.apple.security.device.audio-input</key>\n  <true/>\n';
  assert.ok(plist(entitlements).includes(MICROPHONE));
  assert.equal(plist(entitlements).replace(`  ${MICROPHONE}`, ''), plist(entitlementsInherit), 'the rest is the same');
  assert.doesNotMatch(plist(entitlementsInherit), /audio-input/);
  assert.match(extendInfo.NSMicrophoneUsageDescription, /on this Mac/);
  assert.equal(extendInfo.NSCameraUsageDescription, undefined);
});

test('the identity is the team, not one certificate: a renewed one that lasts longer is the one that signs', async () => {
  const { given } = await signed({ ...APP, keychain: KEYCHAIN }, { all: ['team', 'team-renewed', 'other-team'] });
  assert.equal(given.identity, hashOf('team-renewed'));
  const { given: reversed } = await signed({ ...APP, keychain: KEYCHAIN }, { all: ['team-renewed', 'team'] });
  assert.equal(reversed.identity, hashOf('team-renewed'));
});

test('another team, another kind of certificate, or a certificate without its key stops the build: no installed app could be updated to it', async () => {
  for (const keychain of [{ all: ['other-team'] }, { all: ['development'] }, { all: ['team'], withKey: [] }, { all: [] }]) {
    await assert.rejects(signed({ ...APP, keychain: KEYCHAIN }, keychain), /does not hold a Developer ID Application certificate of the Apple team 8WSJPMPR2V/);
  }
});

test('a release build that has no certificate stops, and so does a notarization without one', async () => {
  await assert.rejects(signed(APP, {}, { AXIBOARD_RELEASE_BUILD: '1' }), /release build .* must be signed with the Developer ID/);
  await assert.rejects(signed(APP, {}, { APPLE_API_KEY: '/tmp/key' }), /Apple notarizes only an app signed with the Developer ID/);
  const { given } = await signed({ ...APP, keychain: KEYCHAIN }, { all: ['team'] }, { AXIBOARD_RELEASE_BUILD: '1', APPLE_API_KEY: '/tmp/key' });
  assert.equal(given.identity, hashOf('team'));
});

test("without the tools it is given, it signs with the system's and osx-sign", async () => {
  const { sign } = await load();
  const { AXIBOARD_RELEASE_BUILD, APPLE_API_KEY } = process.env;
  delete process.env.AXIBOARD_RELEASE_BUILD;
  delete process.env.APPLE_API_KEY;
  try {
    await assert.rejects(sign({ platform: 'darwin' }), /Path to application must be specified/);
  } finally {
    if (AXIBOARD_RELEASE_BUILD !== undefined) process.env.AXIBOARD_RELEASE_BUILD = AXIBOARD_RELEASE_BUILD;
    if (APPLE_API_KEY !== undefined) process.env.APPLE_API_KEY = APPLE_API_KEY;
  }
});

const KEY_ENV = { CSC_LINK: 'x', APPLE_API_KEY: '/tmp/AuthKey.p8', APPLE_API_KEY_ID: 'KEYID', APPLE_API_ISSUER: 'ISSUER' };
const DMG = '/dist/Axiboard-1.2.3-arm64.dmg';
/** What electron-builder gives when it has made a file: the file, and the packager whose keychain holds the certificate. */
const made = (file, keychainFile = KEYCHAIN) => ({ file, packager: { codeSigningInfo: { value: Promise.resolve({ keychainFile }) } } });
const accepted = (status) => (file, args) => (args[0] === 'notarytool' ? `{"status":"${status}","id":"abc-123"}` : '');

test('a dmg is signed, sent to Apple, waited for and stapled, with the keychain of the build', async (t) => {
  const info = t.mock.method(console, 'info', () => {});
  const { artifactBuildCompleted } = await load();
  const { asked, run } = fakeRun({ all: ['team'], others: accepted('Accepted') });
  await artifactBuildCompleted(made(DMG), { run, env: KEY_ENV });
  assert.deepEqual(asked, [
    ['/usr/bin/security', 'find-identity', '-p', 'codesigning', KEYCHAIN],
    ['/usr/bin/security', 'find-certificate', '-a', '-p', KEYCHAIN],
    ['/usr/bin/codesign', '--sign', hashOf('team'), '--timestamp', '--keychain', KEYCHAIN, DMG],
    ['/usr/bin/xcrun', 'notarytool', 'submit', DMG, '--key', '/tmp/AuthKey.p8', '--key-id', 'KEYID', '--issuer', 'ISSUER', '--wait', '--output-format', 'json'],
    ['/usr/bin/xcrun', 'stapler', 'staple', DMG],
  ]);
  assert.equal(info.mock.callCount(), 1);
});

test("without a keychain of its own, a dmg is signed with what the user's search list holds", async (t) => {
  t.mock.method(console, 'info', () => {});
  const { artifactBuildCompleted } = await load();
  const { asked, run } = fakeRun({ all: ['team'], others: accepted('Accepted') });
  await artifactBuildCompleted(made(DMG, null), { run, env: KEY_ENV });
  assert.deepEqual(asked.slice(0, 3), [
    ['/usr/bin/security', 'find-identity', '-p', 'codesigning'],
    ['/usr/bin/security', 'find-certificate', '-a', '-p'],
    ['/usr/bin/codesign', '--sign', hashOf('team'), '--timestamp', DMG],
  ]);
});

test('a dmg that Apple does not accept stops the build, and says where to read why', async (t) => {
  t.mock.method(console, 'info', () => {});
  const { artifactBuildCompleted } = await load();
  const { asked, run } = fakeRun({ all: ['team'], others: accepted('Invalid') });
  await assert.rejects(artifactBuildCompleted(made(DMG), { run, env: KEY_ENV }), /Apple did not accept Axiboard-1.2.3-arm64.dmg: Invalid. Why: xcrun notarytool log abc-123/);
  assert.equal(
    asked.some(([, command]) => command === 'stapler'),
    false,
  );
});

test('a file that is not a dmg, a build without the Developer ID and one without the key send nothing to Apple', async () => {
  const { artifactBuildCompleted } = await load();
  const { asked, run } = fakeRun({ all: ['team'] });
  await artifactBuildCompleted(made('/dist/Axiboard-1.2.3-arm64.zip'), { run, env: KEY_ENV });
  await artifactBuildCompleted(made(DMG), { run, env: { ...KEY_ENV, CSC_LINK: '' } });
  await artifactBuildCompleted(made(DMG), { run, env: { CSC_LINK: 'x', APPLE_API_KEY: '/tmp/AuthKey.p8' } });
  assert.deepEqual(asked, []);
});

test('without the tools it is given, a file that is not a dmg is left alone', async () => {
  const { artifactBuildCompleted } = await load();
  assert.equal(await artifactBuildCompleted(made('/dist/Axiboard-1.2.3-arm64.zip')), undefined);
});

test('electron-builder signs with it, notarizes the app with the key it is given, and the dmg after the build', () => {
  assert.equal(pkg.build.mac.sign, './scripts/sign-mac.mjs');
  assert.equal(pkg.build.artifactBuildCompleted, './scripts/sign-mac.mjs');
  assert.equal(pkg.build.mac.identity, '-');
  assert.equal(pkg.build.mac.hardenedRuntime, true);
  assert.equal(pkg.build.mac.notarize, undefined);
  assert.equal(pkg.build.mac.entitlementsInherit, 'build/entitlements.mac.plist');
  // The dmg is stapled after electron-builder wrote its checksum: the feed of the updater is made of the zips.
  assert.equal(pkg.build.dmg.writeUpdateInfo, false);
});
