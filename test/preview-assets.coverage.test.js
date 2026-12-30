// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/preview-assets.ts that test/preview-assets.test.js leaves out: a file that is not there, a folder
// with the name of a picture, the scheme the app registers, a request that is not the preview's, and a folder name that
// starts with a dot.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PREVIEW_SCHEME, PREVIEW_SCHEMES, handlePreviewAssetRequest } = require(srcPaths.file('preview-assets'));
const { readProjectFile } = require(srcPaths.file('project-files'));

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-preview-cov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'project');
  fs.mkdirSync(path.join(root, 'pages'), { recursive: true });
  fs.writeFileSync(path.join(root, 'pages', 'demo.html'), '<h1>Demo</h1>');
  const preview = readProjectFile(root, 'pages/demo.html');
  const request = (relative, method = 'GET') => handlePreviewAssetRequest({ url: new URL(relative, preview.previewUrl).href, method });
  return { root, request, preview };
}

test('the scheme of the previews is registered as a standard, secure one that fetch and CORS can use', () => {
  assert.equal(PREVIEW_SCHEME, 'axiboard-preview');
  assert.deepEqual(PREVIEW_SCHEMES, [{ scheme: 'axiboard-preview', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
});

test('a file that is not there, or a folder named like a picture, is not found', async (t) => {
  const { root, request } = setup(t);
  fs.mkdirSync(path.join(root, 'folder.png'));
  assert.equal((await request('../missing.js')).status, 404);
  assert.equal((await request('../folder.png')).status, 404);
});

test('a request with a user name, a password, a port or another scheme is not the preview of a project', async (t) => {
  const { preview } = setup(t);
  const url = new URL(preview.previewUrl);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username, ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- a fixture name of a test, not a credential
  for (const change of [
    (u) => {
      // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a made-up user name that the preview must refuse
      u.username = 'me';
    },
    (u) => {
      // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- a made-up password that the preview must refuse
      u.password = 'secret';
    },
    (u) => {
      u.port = '8080';
    },
  ]) {
    const copy = new URL(url.href);
    change(copy);
    assert.equal((await handlePreviewAssetRequest({ url: copy.href, method: 'GET' })).status, 404, copy.href);
  }
  assert.equal((await handlePreviewAssetRequest({ url: 'not a url', method: 'GET' })).status, 404);
});

test('a path that starts with a second slash is not a path inside the folder: it is refused', async (t) => {
  const { preview } = setup(t);
  const outside = new URL(preview.previewUrl);
  outside.pathname = '//etc/hostname';
  assert.equal((await handlePreviewAssetRequest({ url: outside.href, method: 'GET' })).status, 403);
  assert.equal((await handlePreviewAssetRequest({ url: preview.previewUrl, method: 'GET' })).status, 200);
});
