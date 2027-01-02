/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const fs = require('fs');
const path = require('path');

// A package whose main file hands `require` on to a function of its own (UMD) ends the app as it starts on a phone: Metro
// knows a module only by a require it can read. Jest and the web find it all the same, so only this says it in time.

const root = path.join(__dirname, '../..');
const HANDED_ON = /\bfactory\(\s*require\b/;

/** The file Metro takes of a package on a phone, when it is written in the plain way. */
function mainOf(name) {
  const folder = path.join(root, 'node_modules', name);
  const { main = 'index.js', 'react-native': native } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  const file = path.join(folder, typeof native === 'string' ? native : main);
  return [file, `${file}.js`, path.join(file, 'index.js')].find((one) => fs.existsSync(one) && fs.statSync(one).isFile());
}

const packages = Object.keys(require('../../package.json').dependencies).filter((name) => !name.startsWith('@axiboard/'));
const handing = packages.filter((name) => {
  const file = mainOf(name);
  return file && HANDED_ON.test(fs.readFileSync(file, 'utf8'));
});

it('finds the one there is: it looks where it should', () => expect(handing).toEqual(['jsonc-parser']));

it.each(['android', 'ios', 'web'])('takes another form of it on %s', (platform) => {
  const { resolveRequest } = require('../../metro.config').resolver;
  const context = { originModulePath: path.join(root, 'src/files/json-tree.ts'), resolveRequest: () => ({ type: 'empty' }) };
  for (const name of handing) {
    const { filePath } = resolveRequest(context, name, platform);
    expect(HANDED_ON.test(fs.readFileSync(filePath, 'utf8'))).toBe(false);
  }
});
