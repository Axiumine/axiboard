// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may open the computer's microphone: a page of the app, and nothing else. What else a page asks for is as it was.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { guardMicrophone } = require(srcPaths.file('src/main/listening/permissions'));
const { page } = require(srcPaths.file('src/main/app-paths'));

const PAGE = pathToFileURL(page('index.html')).href;
const WINDOW = { getType: () => 'window' };

/** Electron's session, as far as the guard uses it: what it answers to a page that asks. */
function guarded() {
  let onRequest = null;
  let onCheck = null;
  guardMicrophone({
    setPermissionRequestHandler: (handler) => {
      onRequest = handler;
    },
    setPermissionCheckHandler: (handler) => {
      onCheck = handler;
    },
  });
  return {
    request: (permission, details = {}, contents = WINDOW) => {
      let answer = null;
      onRequest(
        contents,
        permission,
        (granted) => {
          answer = granted;
        },
        { isMainFrame: true, requestingUrl: PAGE, ...details },
      );
      return answer;
    },
    check: (permission, details = {}, contents = WINDOW) => onCheck(contents, permission, 'file:///', { isMainFrame: true, requestingUrl: PAGE, ...details }),
  };
}

test('a page of the app may open the microphone, and never the camera', () => {
  const { request, check } = guarded();
  assert.equal(request('media', { mediaTypes: ['audio'] }), true);
  assert.equal(check('media', { mediaType: 'audio' }), true);
  for (const mediaTypes of [['video'], ['audio', 'video'], [], undefined]) assert.equal(request('media', { mediaTypes }), false, String(mediaTypes));
  for (const mediaType of ['video', 'unknown', undefined]) assert.equal(check('media', { mediaType }), false, String(mediaType));
});

test('a preview in a page, a web page and another site never open it', () => {
  const { request, check } = guarded();
  const strangers = [
    [{ isMainFrame: false }, WINDOW],
    [{ requestingUrl: 'https://example.com/' }, WINDOW],
    [{ requestingUrl: pathToFileURL(path.join('/tmp', 'index.html')).href }, WINDOW],
    [{ requestingUrl: 'axiboard-preview://x/index.html' }, WINDOW],
    [{ requestingUrl: undefined }, WINDOW],
    [{}, { getType: () => 'webview' }],
  ];
  for (const [details, contents] of strangers) {
    assert.equal(request('media', { mediaTypes: ['audio'], ...details }, contents), false, JSON.stringify(details));
    assert.equal(check('media', { mediaType: 'audio', ...details }, contents), false, JSON.stringify(details));
  }
  assert.equal(check('media', { mediaType: 'audio' }, null), false, 'a frame of another site has no window to name');
});

test('all that was granted before is still granted', () => {
  const { request, check } = guarded();
  for (const permission of ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'notifications', 'pointerLock', 'fileSystem', 'openExternal']) {
    assert.equal(request(permission, { isMainFrame: false }), true, permission);
    assert.equal(check(permission, {}, null), true, permission);
  }
});
