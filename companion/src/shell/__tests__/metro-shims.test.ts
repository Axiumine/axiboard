// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, jest, test } from '@jest/globals';

// Which module Axiboard Remote gets for the parts of react-native-web that do
// nothing on a computer (metro.config.js), however Expo names what it found.
type Resolver = { resolveRequest: (context: object, name: string, platform: string) => { type: string; filePath: string } };
const { resolver } = jest.requireActual<{ resolver: Resolver }>('../../../metro.config');

const resolve = (filePath: string, platform = 'web', from = '/app/src/screen.tsx') =>
  resolver.resolveRequest({ originModulePath: from, resolveRequest: () => ({ type: 'sourceFile', filePath }) }, 'react-native-web/dist/exports/BackHandler', platform).filePath;

test('a part that does nothing on a computer is ours, by its path', () => {
  expect(resolve('/app/node_modules/react-native-web/dist/exports/BackHandler/index.js')).toMatch(/src[\\/]shell[\\/]shims[\\/]back-handler\.ts$/);
  expect(resolve('/app/node_modules/react-native-web/dist/cjs/exports/Alert/index.js')).toMatch(/shims[\\/]alert\.ts$/);
});

test('and when Expo has put an empty module of its own in its place', () => {
  expect(resolve('\0shim:react-native-web/dist/exports/BackHandler/index.js')).toMatch(/shims[\\/]back-handler\.ts$/);
});

test('a part that works stays, and so does everything on a phone', () => {
  const view = '/app/node_modules/react-native-web/dist/exports/View/index.js';
  expect(resolve(view)).toBe(view);
  const back = '/app/node_modules/react-native-web/dist/exports/BackHandler/index.js';
  expect(resolve(back, 'android')).toBe(back);
});
