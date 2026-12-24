/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The version Axiboard Remote shows is the one in app.json, also when Metro has the build before in its cache.

const { jest } = require('@jest/globals');

const cacheVersionWith = (version) => {
  let found;
  jest.isolateModules(() => {
    jest.doMock('expo/metro-config', () => ({ getDefaultConfig: () => ({ resolver: {} }) }));
    jest.doMock('../../app.json', () => ({ expo: { version } }));
    found = require('../../metro.config.js').cacheVersion;
  });
  return found;
};

it('transforms again what holds app.json when its version changes', () => {
  expect(cacheVersionWith('1.0.0')).toBe(cacheVersionWith('1.0.0'));
  expect(cacheVersionWith('1.0.0')).not.toBe(cacheVersionWith('1.0.1'));
});
