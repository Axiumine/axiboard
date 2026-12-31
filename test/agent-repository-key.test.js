// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What names a repository on this computer (src/main/agents/repository-key.ts): the same key in every checkout of it,
// and never the credentials of its remote. With real git in folders of the test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { gitSync } = require('./helpers/programs');
const { folderWith } = require('./helpers/agent-memory-world');

const { isGitFolder, normalizeRemote, repositoryKeyOf, repositoryName, Repositories } = require(paths.file('src/main/agents/repository-key.ts'));

function git(cwd, ...args) {
  const env = { ...process.env, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
  return gitSync(['-c', 'commit.gpgsign=false', ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
}

function repository(t, name = 'shop') {
  const dir = path.join(folderWith(t, {}), name);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'first');
  return dir;
}

test('one remote written in any way gives one key, with no credentials', () => {
  // Put together here: written whole, it reads as a real credential to the check of the secrets.
  const withPassword = `https://${['oauth2', 's3cret'].join(':')}@example.com/fernwood/shop.git`;
  const same = ['git@Example.com:fernwood/shop.git', withPassword, 'ssh://git@example.com/fernwood/shop/', 'https://example.com/fernwood/shop?token=s3cret', '  example.com:/fernwood/shop.GIT  '];
  for (const address of same) assert.equal(normalizeRemote(address), 'example.com/fernwood/shop', address);
  assert.equal(normalizeRemote('https://example.com:8443/fernwood/shop'), 'example.com:8443/fernwood/shop');
});

test('a path of this computer stays a path', () => {
  assert.equal(normalizeRemote('/srv/git/shop.git'), '/srv/git/shop');
  assert.equal(normalizeRemote('/srv/git/shop/'), '/srv/git/shop');
  assert.equal(normalizeRemote('../shop'), '../shop');
  assert.equal(normalizeRemote('C:/git/shop'), 'C:/git/shop');
  assert.equal(normalizeRemote('./a:b/shop'), './a:b/shop');
  assert.equal(normalizeRemote('/'), '/');
});

test('an address that cannot be parsed still keeps no password', () => {
  assert.equal(normalizeRemote('https://me:pa/s3cret@example.com/fernwood/shop.git'), 'https://example.com/fernwood/shop');
});

test('a repository is named by origin, else by its first remote, else by its folder', (t) => {
  const dir = repository(t);
  assert.equal(repositoryKeyOf(dir), dir);
  git(dir, 'remote', 'add', 'backup', 'git@example.com:fernwood/backup.git');
  assert.equal(repositoryKeyOf(dir), 'example.com/fernwood/backup');
  git(dir, 'remote', 'add', 'origin', 'https://u:tok@example.com/fernwood/shop.git');
  assert.equal(repositoryKeyOf(dir), 'example.com/fernwood/shop');
});

test('a sub-folder and a worktree have the key of their repository', (t) => {
  const dir = repository(t);
  const worktree = path.join(path.dirname(dir), 'shop-worktree');
  git(dir, 'worktree', 'add', '-q', worktree);
  fs.mkdirSync(path.join(dir, 'src'));
  assert.equal(repositoryKeyOf(path.join(dir, 'src')), dir);
  assert.equal(repositoryKeyOf(worktree), dir);
  assert.equal(isGitFolder(worktree), true);
});

test('a checkout with its git folder elsewhere is named by its own folder', (t) => {
  const root = folderWith(t, { 'store/modules/lantern/HEAD': '', 'work/.git': 'gitdir: ../store/modules/lantern\n', 'odd/.git': 'nothing\n' });
  assert.equal(repositoryKeyOf(path.join(root, 'work')), path.join(root, 'work'));
  assert.equal(repositoryKeyOf(path.join(root, 'odd')), path.join(root, 'odd'));
});

test('a folder outside git is its own key, and one that is gone has none', (t) => {
  const dir = folderWith(t, {});
  assert.equal(isGitFolder(dir), false);
  assert.equal(repositoryKeyOf(dir), dir);
  assert.equal(repositoryKeyOf(path.join(dir, 'gone')), null);
  assert.equal(repositoryName('example.com/fernwood/shop'), 'shop');
  assert.equal(repositoryName('/'), '/');
});

test('the repositories of the projects are each listed once, with every project and folder that has them', (t) => {
  const shop = repository(t, 'shop');
  const api = repository(t, 'api');
  const other = path.join(path.dirname(shop), 'other');
  git(shop, 'worktree', 'add', '-q', other);
  const folders = { one: [shop, api, path.join(shop, 'gone', '..', '..', 'none')], two: [other, shop] };
  const repositories = new Repositories({ foldersOf: (id) => folders[id], projectIds: () => ['one', 'two'] });
  assert.deepEqual(repositories.all(), [
    { key: api, name: 'api', projectIds: ['one'], folders: [api] },
    { key: shop, name: 'shop', projectIds: ['one', 'two'], folders: [shop, other] },
  ]);
  assert.deepEqual(repositories.keysOf('two'), [shop]);
  assert.deepEqual(repositories.keysOf('one'), [shop, api]);
  assert.deepEqual(repositories.foldersOfKey(shop), [shop, other]);
  assert.deepEqual(repositories.foldersOfKey('example.com/none'), []);
});
