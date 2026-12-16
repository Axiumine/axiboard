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
  assert.deepEqual(given, { ...options, identity: CERTIFICATE });
  assert.deepEqual(asked, [['/usr/bin/security', 'find-identity', '-p', 'codesigning', '/tmp/build.keychain']]);
});

test('another certificate stops the build: no installed app could be updated to it', async () => {
  await assert.rejects(signed({ ...APP, keychain: '/tmp/build.keychain' }, '  1) ABCD "Someone else"\n'), /CSC_LINK does not hold Axiboard's certificate/);
});

test('electron-builder signs with it', () => {
  assert.equal(pkg.build.mac.sign, './scripts/sign-mac.mjs');
  assert.equal(pkg.build.mac.identity, '-');
});
