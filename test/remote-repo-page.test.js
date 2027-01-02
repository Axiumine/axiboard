// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a folder's repository for a paired device (src/main/remote-repo-page.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRepoPage } = require(srcPaths.file('remote-repo-page'));

test('the page of a folder of a project, and of no other folder', async () => {
  const asked = [];
  const pageOf = async (folder) => {
    asked.push(folder);
    return { ok: true, url: 'https://github.com/acme/web' };
  };
  const api = createRemoteApi({ getHandler: () => null, localMethods: createRepoPage({ roots: () => ['/work/web'], pageOf }) });
  assert.deepEqual(await api.call('get-folder-repo-url', ['/work/web']), { result: { ok: true, url: 'https://github.com/acme/web' } });
  assert.deepEqual(await api.call('get-folder-repo-url', ['/work/other']), { result: { error: 'Not a folder of a project' } });
  assert.deepEqual(asked, ['/work/web']);
  for (const params of [[], ['web'], [7]]) assert.match((await api.call('get-folder-repo-url', params)).error, /Wrong parameter/);
});
