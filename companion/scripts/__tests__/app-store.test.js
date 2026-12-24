/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/play/app-store.cjs against a stand-in for App Store Connect: how it signs in, and which version it reads. No
// request leaves the process.
const { Buffer } = require('node:buffer');
const { generateKeyPairSync, verify } = require('node:crypto');

const { storeVersion } = require('../play/app-store.cjs');

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ENV = {
  API_KEY: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
  API_KEY_ID: 'KEY1234567',
  API_ISSUER: 'issuer',
};
const NOW = 1_797_000_000_000;

/** Answers like App Store Connect: the apps whose id starts with the one asked for, then the versions of one app. */
function standIn({ apps = [], versions = [], status = 200, body } = {}) {
  const seen = [];
  const fetchFn = (url, { headers }) => {
    const { pathname, searchParams } = new URL(url);
    seen.push({ path: pathname, query: Object.fromEntries(searchParams), authorization: headers.authorization });
    const data = pathname.endsWith('/apps')
      ? apps.map(([id, bundleId]) => ({ id, attributes: { bundleId } }))
      : versions.map((version) => ({ attributes: { version } }));
    const text = body ?? JSON.stringify({ data });
    return Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve(text) });
  };
  return { seen, ask: (env = ENV) => storeVersion(env, 'com.example.app', fetchFn, () => NOW) };
}
const APPS = [
  ['1', 'com.example.app.other'],
  ['2', 'com.example.app'],
];

it('signs in with the key and reads the highest iOS version of the app, by number', async () => {
  const { seen, ask } = standIn({ apps: APPS, versions: ['1.9.0', '1.10.0', '1.2', '1.0.3'] });
  await expect(ask()).resolves.toBe('1.10.0');
  expect(seen.map(({ path }) => path)).toEqual(['/v1/apps', '/v1/preReleaseVersions']);
  expect(seen[0].query['filter[bundleId]']).toBe('com.example.app');
  expect(seen[1].query).toMatchObject({ 'filter[app]': '2', 'filter[platform]': 'IOS' });

  const [head, claims, signature] = seen[0].authorization.replace('Bearer ', '').split('.');
  const read = (part) => JSON.parse(Buffer.from(part, 'base64url').toString());
  expect(read(head)).toEqual({ alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' });
  expect(read(claims)).toEqual({ iss: 'issuer', iat: NOW / 1000, exp: NOW / 1000 + 600, aud: 'appstoreconnect-v1' });
  const signed = Buffer.from(`${head}.${claims}`);
  const key = { key: publicKey, dsaEncoding: 'ieee-p1363' };
  expect(verify('sha256', signed, key, Buffer.from(signature, 'base64url'))).toBe(true);
});

it('is null when nothing was uploaded', async () => {
  await expect(standIn({ apps: APPS }).ask()).resolves.toBeNull();
});

it('says that the app is missing, and does not take one with a longer id', async () => {
  const { seen, ask } = standIn({ apps: [APPS[0]] });
  await expect(ask()).rejects.toThrow('has no app com.example.app');
  expect(seen).toHaveLength(1);
});

it.each([
  [JSON.stringify({ errors: [{ detail: 'not allowed' }] }), '403 not allowed'],
  ['<html>down', '403 <html>down'],
])('says why when Apple answers %s', async (body, message) => {
  await expect(standIn({ status: 403, body }).ask()).rejects.toThrow(message);
});

it.each(Object.keys(ENV))('makes no request without %s', async (name) => {
  const { seen, ask } = standIn({ apps: APPS });
  await expect(ask({ ...ENV, [name]: '' })).rejects.toThrow(`${name} is not set`);
  expect(seen).toEqual([]);
});
