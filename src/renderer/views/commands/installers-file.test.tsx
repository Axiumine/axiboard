// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file of a list of installers (src/common/installers/list-file.ts): the
// export and the import of Settings, and default-installers.json, which a pull
// request adds to: a wrong entry there fails here.
import { expect, test } from 'vitest';
import DEFAULTS from '../../../common/installers/default-installers.json';
import { installersFile, readInstallersFile } from '../../../common/installers/list-file';
import { checkInstaller, urlKey } from '../../../common/installers/model';

const A = { url: 'https://github.com/a/one', description: 'One.', category: 'Design' };
const B = { url: 'https://github.com/a/two', description: 'Two.', category: 'Tools' };

test("an exported list reads back as it was, without what is the database's", () => {
  const kept = { ...A, id: '1', origin: 'own' };
  const text = installersFile([kept, B]);
  expect(text.endsWith('\n')).toBe(true);
  expect(JSON.parse(text)).toEqual({ version: 1, installers: [A, B] });
  expect(readInstallersFile(text, [])).toEqual({ ok: true, fields: [A, B], duplicates: 0, invalid: 0 });
});

test('an import leaves out what is there already and what is wrong', () => {
  const text = JSON.stringify({ version: 1, installers: [{ ...A, url: `${A.url}/` }, B, { ...B, description: 'Again.' }, { url: 'http://x.dev' }, null] });
  expect(readInstallersFile(text, [A])).toEqual({ ok: true, fields: [B], duplicates: 2, invalid: 2 });
});

test('a file that is no list of installers is refused', () => {
  for (const text of ['', '{', '[]', 'null', '{"installers":{}}', JSON.stringify({ version: 2, installers: [] })]) {
    const read = readInstallersFile(text, []);
    expect(read.ok, text).toBe(false);
  }
});

test('default-installers.json: every entry is right, in clean text, with a link of its own', () => {
  expect(DEFAULTS.version).toBe(1);
  expect(DEFAULTS.installers.length).toBeGreaterThan(0);
  for (const entry of DEFAULTS.installers) {
    expect(checkInstaller(entry), entry.url).toEqual({ ok: true, fields: entry });
    expect(Object.keys(entry)).toEqual(['url', 'description', 'category']);
  }
  const keys = DEFAULTS.installers.map(({ url }) => urlKey(url));
  expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
});

test('default-installers.json: a category is always spelled the same way', () => {
  const spelled = new Set(DEFAULTS.installers.map(({ category }) => category));
  expect(new Set([...spelled].map((category) => category.toLowerCase())).size).toBe(spelled.size);
});
