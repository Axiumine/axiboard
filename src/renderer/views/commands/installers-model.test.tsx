// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers' rules (src/common/installers/model.ts): what an entry may
// hold, how it is named, its categories and the search of the Installers tab.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as M from '../../../common/installers/model';

const entry = (url: string, category = 'Design', description = 'What it does.'): M.Installer => ({ id: url, url, category, description, origin: 'own' });

test('an entry is kept with its text clean', () => {
  const checked = M.checkInstaller({ url: '  https://github.com/obra/superpowers ', description: ' Skills\u0007 for agents.\r\nMore. ', category: ' Dev\n workflow ' });
  assert.deepEqual(checked, { ok: true, fields: { url: 'https://github.com/obra/superpowers', description: 'Skills for agents.\nMore.', category: 'Dev workflow' } });
});

test('an entry with a wrong or missing field says which', () => {
  const good = { url: 'https://example.com/tool', description: 'A tool.', category: 'Tools' };
  const errorOf = (change: object): string => {
    const checked = M.checkInstaller({ ...good, ...change });
    return checked.ok ? '' : checked.error;
  };
  assert.match(errorOf({ url: '' }), /link/i);
  assert.match(errorOf({ url: 'example.com/tool' }), /https:\/\//);
  assert.match(errorOf({ url: 'http://example.com/tool' }), /https:\/\//);
  assert.match(errorOf({ url: 'javascript:alert(1)' }), /https:\/\//);
  const signedIn = new URL(good.url);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a made-up user name put in a link that the installer check must refuse
  signedIn.username = 'someone';
  assert.match(errorOf({ url: signedIn.href }), /password/);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- a made-up password put in a link that the installer check must refuse
  signedIn.password = 'word';
  assert.match(errorOf({ url: signedIn.href }), /password/);
  assert.match(errorOf({ url: 'https://example.com/a https://example.com/b' }), /one link/i);
  assert.match(errorOf({ url: `https://example.com/${'a'.repeat(M.MAX_URL)}` }), /longer/);
  assert.match(errorOf({ description: ' ' }), /description/i);
  assert.match(errorOf({ description: 'a'.repeat(M.MAX_DESCRIPTION + 1) }), /description/i);
  assert.match(errorOf({ category: '' }), /category/i);
  assert.match(errorOf({ category: 'a'.repeat(M.MAX_CATEGORY + 1) }), /category/i);
  for (const wrong of [null, 'text', [good], { url: 5, description: {}, category: null }]) assert.equal(M.checkInstaller(wrong).ok, false);
});

test('two links to the same place are the same entry', () => {
  const same = M.urlKey('https://github.com/Obra/Superpowers');
  for (const url of ['https://github.com/obra/superpowers/', 'https://GitHub.com/obra/superpowers.git', 'https://www.github.com/obra/superpowers']) assert.equal(M.urlKey(url), same, url);
  assert.notEqual(M.urlKey('https://github.com/obra/other'), same);
  assert.notEqual(M.urlKey('https://example.com/A'), M.urlKey('https://example.com/a'), 'only GitHub ignores case');
  assert.notEqual(M.urlKey('https://example.com/a?x=1'), M.urlKey('https://example.com/a?x=2'));
});

test('an entry is named after its link', () => {
  assert.deepEqual(M.nameOf('https://github.com/obra/superpowers.git'), { name: 'superpowers', owner: 'obra' });
  assert.deepEqual(M.nameOf('https://github.com/a/b/tree/main/skills/x'), { name: 'x', owner: 'a/b' });
  assert.deepEqual(M.nameOf('https://github.com/obra'), { name: 'obra', owner: 'github.com' });
  assert.deepEqual(M.nameOf('https://impeccable.style/docs/new%20work'), { name: 'new work', owner: 'impeccable.style' });
  assert.deepEqual(M.nameOf('https://www.example.com/'), { name: 'example.com', owner: '' });
  assert.deepEqual(M.nameOf('https://example.com/%E0%A4%A'), { name: '%E0%A4%A', owner: 'example.com' }, 'an escape that cannot be read stays as it is');
});

test('the categories are those in use, each once, in alphabetical order', () => {
  const list = [entry('https://a.dev/1', 'Design'), entry('https://a.dev/2', 'agent tools'), entry('https://a.dev/3', 'design'), entry('https://a.dev/4', 'Code quality')];
  assert.deepEqual(M.categoriesOf(list), ['agent tools', 'Code quality', 'Design']);
});

test('a category typed by hand takes the spelling of the one there is', () => {
  const list = [entry('https://a.dev/1', 'Code quality')];
  assert.equal(M.adoptCategory('CODE Quality', list), 'Code quality');
  assert.equal(M.adoptCategory('Games', list), 'Games');
});

test('the list shows the chosen categories, or all of them', () => {
  const list = [entry('https://a.dev/1', 'Design'), entry('https://a.dev/2', 'Tools'), entry('https://a.dev/3', 'design')];
  const shown = (categories: string[] | null) => M.searchInstallers(list, '', categories).map((i) => i.url);
  assert.deepEqual(
    shown(null),
    list.map((i) => i.url),
  );
  assert.deepEqual(shown(['Design']), ['https://a.dev/1', 'https://a.dev/3']);
  assert.deepEqual(shown(['Design', 'Tools']).length, 3);
  assert.deepEqual(shown([]), []);
});

test('the search puts names before owners, categories and descriptions', () => {
  const list = [entry('https://github.com/x/other', 'Tools', 'Helps with a design of yours.'), entry('https://github.com/x/redesign', 'Tools'), entry('https://github.com/design/kit', 'Tools'), entry('https://github.com/x/design-kit', 'Tools'), entry('https://github.com/x/unrelated', 'Tools', 'Nothing here.')];
  const found = (query: string) => M.searchInstallers(list, query, null).map((i) => i.url.split('.com/')[1]);
  assert.deepEqual(found(' Design '), ['x/design-kit', 'x/redesign', 'design/kit', 'x/other']);
  assert.deepEqual(found('yours helps'), ['x/other'], 'every word, in any order');
  assert.deepEqual(found('nothing at all'), []);
});
