// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which version App Store Connect has, for scripts/play/plan.cjs (docs/releasing.md). It only reads.
//
// Environment, the secrets of the macos-signing environment: API_KEY (the .p8 file in base64), API_KEY_ID and
// API_ISSUER. Neither the key nor the token made with it is ever printed.
'use strict';

const { Buffer } = require('node:buffer');
const { sign } = require('node:crypto');

const { compareVersions } = require('./versions.cjs');

const API = 'https://api.appstoreconnect.apple.com/v1';

/** A token for App Store Connect, for ten minutes: Apple takes twenty at most. */
function token(env, nowSeconds) {
  for (const name of ['API_KEY', 'API_KEY_ID', 'API_ISSUER']) {
    if (!env[name]) throw new Error(`${name} is not set`);
  }
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const head = part({ alg: 'ES256', kid: env.API_KEY_ID, typ: 'JWT' });
  const claims = part({ iss: env.API_ISSUER, iat: nowSeconds, exp: nowSeconds + 600, aud: 'appstoreconnect-v1' });
  const key = Buffer.from(env.API_KEY, 'base64').toString('utf8');
  const signature = sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${head}.${claims}.${signature.toString('base64url')}`;
}

/** The highest version uploaded for iOS (TestFlight has them all), or null when there is none. */
async function storeVersion(env, bundleId, fetchFn = fetch, now = Date.now) {
  const authorization = `Bearer ${token(env, Math.floor(now() / 1000))}`;
  const get = async (path, query) => {
    const response = await fetchFn(`${API}/${path}?${new URLSearchParams(query)}`, { headers: { authorization } });
    const text = await response.text();
    if (!response.ok) {
      let reason = text.slice(0, 200);
      try {
        reason = JSON.parse(text).errors[0].detail;
      } catch {
        // Not the answer of the API: the start of the text is all there is.
      }
      throw new Error(`App Store Connect, ${path}: ${response.status} ${reason}`);
    }
    return JSON.parse(text).data;
  };

  // The filter also finds longer ids that start the same way.
  const apps = await get('apps', { 'filter[bundleId]': bundleId, 'fields[apps]': 'bundleId' });
  const app = apps.find(({ attributes }) => attributes.bundleId === bundleId);
  if (app === undefined) throw new Error(`App Store Connect has no app ${bundleId}`);
  const versions = await get('preReleaseVersions', {
    'filter[app]': app.id,
    'filter[platform]': 'IOS',
    'fields[preReleaseVersions]': 'version',
    limit: '200',
  });
  const names = versions.map(({ attributes }) => attributes.version).filter((name) => /^\d+\.\d+\.\d+$/.test(name));
  return names.sort(compareVersions).at(-1) ?? null;
}

module.exports = { storeVersion };
