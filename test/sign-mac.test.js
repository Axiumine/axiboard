// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The signature of the Mac app (scripts/sign-mac.mjs): Axiboard's certificate when the build has it, ad hoc when it has
// none, and no other certificate by mistake.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('../package.json');

const load = () => import('../scripts/sign-mac.mjs');

/** A signature of `options` with a keychain that holds `identities`; what codesign was given, and what was asked. */
async function signed(options, identities = '') {
  const { sign } = await load();
  const asked = [];
  let given = null;
  await sign(options, null, {
    run: (file, args) => { asked.push([file, ...args]); return identities; },
    signApp: async (with_) => { given = with_; },
  });
  return { asked, given };
}

const APP = { app: '/dist/Axiboard.app', identity: '-', identityValidation: false, platform: 'darwin' };

test('a build without a certificate is signed ad hoc, as electron-builder asks', async () => {
  const { asked, given } = await signed(APP);
  assert.deepEqual(given, APP);
  assert.deepEqual(asked, []);
});

test('with the certificate in the build\'s keychain the app is signed with it, named by its fingerprint', async () => {
  const { CERTIFICATE } = await load();
  assert.match(CERTIFICATE, /^[0-9A-F]{40}$/);
  const options = { ...APP, keychain: '/tmp/build.keychain' };
  const { asked, given } = await signed(options, `  1) ${CERTIFICATE} "Axiboard" (CSSMERR_TP_NOT_TRUSTED)\n     1 identities found\n`);
  const { optionsForFile, ...rest } = given;
  assert.deepEqual(rest, { ...options, identity: CERTIFICATE });
  assert.equal(typeof optionsForFile, 'function');
  assert.deepEqual(asked, [['/usr/bin/security', 'find-identity', '-p', 'codesigning', '/tmp/build.keychain']]);
});

test('the app itself, and nothing inside it, takes as its next version one signed with this certificate or with the Developer ID to come', async () => {
  const { CERTIFICATE, NEXT_TEAM } = await load();
  assert.match(NEXT_TEAM, /^[0-9A-Z]{10}$/);
  const asked = [];
  const optionsForFile = (file, about) => { asked.push([file, about]); return { entitlements: `${file}.plist` }; };
  const identities = `  1) ${CERTIFICATE} "Axiboard"\n`;
  const { given } = await signed({ ...APP, keychain: '/tmp/build.keychain', optionsForFile }, identities);

  const main = given.optionsForFile(APP.app, { about: 'the app' });
  assert.equal(main.entitlements, '/dist/Axiboard.app.plist');
  assert.equal(main.requirements, `=designated => identifier "${pkg.build.appId}" and (certificate leaf = H"${CERTIFICATE}" or (anchor apple generic`
    + ` and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "${NEXT_TEAM}"))`);
  assert.deepEqual(given.optionsForFile('/dist/Axiboard.app/Contents/MacOS/x', {}), { entitlements: '/dist/Axiboard.app/Contents/MacOS/x.plist' });
  assert.deepEqual(asked[0], [APP.app, { about: 'the app' }]);

  const { given: bare } = await signed({ ...APP, keychain: '/tmp/build.keychain' }, identities);
  assert.deepEqual(Object.keys(bare.optionsForFile(APP.app, {})), ['requirements']);
  assert.deepEqual(bare.optionsForFile('/dist/Axiboard.app/Contents/MacOS/x', {}), {});
});

test('another certificate stops the build: no installed app could be updated to it', async () => {
  await assert.rejects(signed({ ...APP, keychain: '/tmp/build.keychain' }, '  1) ABCD "Someone else"\n'), /CSC_LINK does not hold Axiboard's certificate/);
});

test('electron-builder signs with it', () => {
  assert.equal(pkg.build.mac.sign, './scripts/sign-mac.mjs');
  assert.equal(pkg.build.mac.identity, '-');
});
