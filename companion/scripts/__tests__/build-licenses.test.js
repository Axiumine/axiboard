/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The licences the app shows (src/licenses/licenses.generated.ts): where
// build-licenses.cjs finds the packages, and that the list it made is still
// the one of the packages installed. When one of the last tests fails, run
// `npm run build-licenses` and commit the list.
const fs = require('node:fs');
const path = require('node:path');

const { NOT_IN_APP, mapPlaces } = require('../build-licenses.cjs');
const { LICENSES } = require('../../src/licenses/licenses.generated');

const root = path.join(__dirname, '..', '..');
// The repository, which the desktop app is at the root of.
const desktop = path.join(root, '..');
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(read(root, 'package.json'));
const lock = JSON.parse(read(root, 'package-lock.json'));
const entry = (name) => LICENSES.find((l) => l.name === name);

test('the packages come from Metro\'s source maps, in sections or not, nested and scoped', () => {
  const map = {
    sections: [
      { map: { sources: ['/node_modules/react/index.js', '/src/app/index.tsx', null] } },
      { map: { sources: ['/node_modules/a/node_modules/@s/b/lib/i.js'] } },
    ],
  };
  expect([...mapPlaces([map, { sources: ['/node_modules/zustand/index.js'] }])].sort()).toEqual([
    'node_modules/a/node_modules/@s/b', 'node_modules/react', 'node_modules/zustand',
  ]);
});

test('the list starts with the app, word for word, and the modules it shares with the desktop app', () => {
  expect(LICENSES.slice(0, 2).map((l) => l.name)).toEqual(['Axiboard Mobile', '@axiboard/shared']);
  expect(LICENSES[0].text).toBe(read(desktop, 'LICENSE').trimEnd());
  expect(LICENSES.slice(0, 2).map((l) => l.license)).toEqual(['GPL-3.0-only', 'GPL-3.0-only']);
  expect(LICENSES[1].url).toBe('https://github.com/Axiumine/axiboard/blob/main/LICENSE');
});

test('the app\'s notices carry the licence of the icons it copied', () => {
  const notices = read(root, 'THIRD_PARTY_NOTICES.md');
  expect(notices).toContain(read(desktop, 'scripts', 'licenses', 'Lucide.txt').trimEnd());
});

test('the themes\' notices are the ones of the shared theme data', () => {
  const { LICENSE_NOTICES } = require('@axiboard/shared/app-theme-data');
  expect(entry('Colour themes').text).toBe(LICENSE_NOTICES.trimEnd());
});

test('the copied icons and fonts are in the list with their texts', () => {
  expect(entry('Lucide').text).toBe(read(desktop, 'scripts', 'licenses', 'Lucide.txt').trimEnd());
  expect(entry('Adwaita Mono').text).toBe(read(root, 'licenses', 'OFL-AdwaitaMono.txt').trimEnd());
  expect(entry('Ionicons').text).toMatch(/Copyright \(c\) 2015-present Ionic/);
  expect(entry('@expo-google-fonts/material-symbols').text).toMatch(/Apache License/);
});

test('the code of the app, its native modules, its terminal and its editor is in the list', () => {
  for (const name of ['react', 'react-native', 'expo', 'expo-splash-screen', 'expo-system-ui', 'react-native-webview', '@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-search', '@codemirror/view', '@lezer/lr', 'material-icon-theme']) {
    expect([name, !!entry(name)]).toEqual([name, true]);
  }
});

test('every entry has its licence and its whole text, once', () => {
  for (const l of LICENSES) expect([l.name, !!l.license, l.text.length > 100]).toEqual([l.name, true, true]);
  const ids = LICENSES.map((l) => `${l.name}@${l.version ?? ''}`);
  expect(new Set(ids).size).toBe(ids.length);
});

test('the list has the versions installed', () => {
  const installed = new Set(Object.entries(lock.packages)
    .filter(([place]) => place)
    .map(([place, { name, version }]) => `${name || place.replace(/^.*node_modules\//, '')}@${version}`));
  expect(LICENSES.filter((l) => l.version && !installed.has(`${l.name}@${l.version}`)).map((l) => `${l.name}@${l.version}`)).toEqual([]);
});

test('each dependency is in the list, or is known to stay out of the app', () => {
  const listed = new Set(LICENSES.map((l) => l.name));
  const named = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  expect(named.filter((name) => !listed.has(name) && !NOT_IN_APP.has(name))).toEqual([]);
  expect([...NOT_IN_APP].filter((name) => listed.has(name) || !named.includes(name))).toEqual([]);
});

test('what only Axiboard Remote has is in its own list: the web\'s packages, the Electron side\'s and Electron', () => {
  const { COMPUTER_LICENSES } = require('../../src/licenses/computer-licenses.generated');
  const names = new Set(COMPUTER_LICENSES.map((l) => l.name));
  for (const name of ['Electron', 'barcode-detector', 'react-dom', 'react-native-web', 'ws', 'zxing-wasm']) expect([name, names.has(name)]).toEqual([name, true]);
  for (const l of COMPUTER_LICENSES) expect([l.name, !!l.license, l.text.length > 100]).toEqual([l.name, true, true]);
  const shellLock = JSON.parse(read(root, 'desktop', 'package-lock.json'));
  const version = (name) => COMPUTER_LICENSES.find((l) => l.name === name).version;
  expect(version('Electron')).toBe(shellLock.packages['node_modules/electron'].version);
  expect(version('ws')).toBe(shellLock.packages['node_modules/ws'].version);
  const phone = new Set(LICENSES.map((l) => `${l.name}@${l.version ?? ''}`));
  expect(COMPUTER_LICENSES.filter((l) => phone.has(`${l.name}@${l.version ?? ''}`)).map((l) => l.name)).toEqual([]);
});
