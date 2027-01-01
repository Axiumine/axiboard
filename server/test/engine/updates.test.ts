// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { goBackCommand, imageExists, installKind, installerOf, isNewer, latestVersion, releaseNotes, updateCommand, type Get } from '../../src/engine/updates';

const answering =
  (body: unknown, ok = true): Get =>
  () =>
    Promise.resolve({ ok, json: () => Promise.resolve(body) });

test('the way of the installation is the one the launcher or the image says', () => {
  for (const kind of ['archive', 'deb', 'docker']) assert.equal(installKind({ AXIBOARD_SERVER_INSTALL: kind }), kind);
  assert.equal(installKind({}), null);
  assert.equal(installKind({ AXIBOARD_SERVER_INSTALL: 'snap' }), null);
});

test('each installation has its own command', () => {
  assert.equal(updateCommand('docker', '1.2.3', 'x64'), 'docker pull ghcr.io/axiumine/axiboard-server:latest');
  assert.match(updateCommand('archive', '1.2.3', 'x64'), /releases\/latest\/download\/install-server\.sh \| sh$/);
  assert.match(updateCommand('deb', '1.2.3', 'x64'), /v1\.2\.3\/axiboard-server_1\.2\.3_amd64\.deb && sudo apt install \.\/axiboard-server_1\.2\.3_amd64\.deb$/);
  assert.match(updateCommand('deb', '1.2.3', 'arm64'), /_arm64\.deb$/);
});

test('only a newer release is newer', () => {
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('2.0.0', '1.38.0'), true);
  assert.equal(isNewer('1.38.0', '1.38.0'), false);
  assert.equal(isNewer('1.37.9', '1.38.0'), false);
  assert.equal(isNewer('1.39.0', '1.39.0-test.1'), false);
  assert.equal(isNewer('nightly', '1.38.0'), false);
});

describe('the latest release', () => {
  test('is the tag without its v', async () => {
    let asked = '';
    const get: Get = (url, init) => {
      asked = `${url} ${init.headers['User-Agent'] ?? ''}`;
      return answering({ tag_name: 'v1.40.0' })(url, init);
    };
    assert.equal(await latestVersion(get), '1.40.0');
    assert.equal(asked, 'https://api.github.com/repos/Axiumine/axiboard/releases/latest axiboard-server');
  });

  test('is not known when GitHub does not say it, or says no version', async () => {
    assert.equal(await latestVersion(answering({ tag_name: 'v1.40.0' }, false)), null);
    assert.equal(await latestVersion(answering({})), null);
    assert.equal(await latestVersion(answering(null)), null);
    assert.equal(await latestVersion(answering('v1.40.0')), null);
    assert.equal(await latestVersion(answering({ tag_name: 'v1.40.0/../..' })), null);
    assert.equal(await latestVersion(() => Promise.reject(new Error('offline'))), null);
  });

  test('has notes, read by its tag', async () => {
    let asked = '';
    const get: Get = (url, init) => {
      asked = url;
      return answering({ body: '### Axiboard 1.40.0' })(url, init);
    };
    assert.equal(await releaseNotes('1.40.0', get), '### Axiboard 1.40.0');
    assert.equal(asked, 'https://api.github.com/repos/Axiumine/axiboard/releases/tags/v1.40.0');
    await assert.rejects(releaseNotes('1.40.0', answering({ body: 7 })), /did not give the notes/);
    await assert.rejects(releaseNotes('1.40.0', answering({ body: 'x' }, false)), /did not give the notes/);
  });
});

/** A registry that gives a token and has the images of `published`. */
const registry =
  (published: readonly string[], token: unknown = { token: 't' }): Get =>
  (url, init) => {
    if (url.includes('/token?')) return answering(token)(url, init);
    assert.equal(init.headers['Authorization'], 'Bearer t');
    return answering(
      {},
      published.some((version) => url.endsWith(`/manifests/${version}`)),
    )(url, init);
  };

describe('the image of a version', () => {
  test('is there when the registry has it', async () => {
    assert.equal(await imageExists('1.40.0', registry(['1.40.0'])), true);
    assert.equal(await imageExists('1.41.0', registry(['1.40.0'])), false);
  });

  test('is not known without a token or an answer', async () => {
    assert.equal(await imageExists('1.40.0', registry(['1.40.0'], {})), false);
    assert.equal(await imageExists('1.40.0', registry(['1.40.0'], null)), false);
    assert.equal(await imageExists('1.40.0', answering({ token: 't' }, false)), false);
    assert.equal(await imageExists('1.40.0', () => Promise.reject(new Error('offline'))), false);
  });
});

test('the way back runs the installer of the version that ran', () => {
  assert.equal(installerOf('/made/up/1.0.0'), '/made/up/1.0.0/resources/install-server.sh');
  assert.equal(goBackCommand('/home/u/.local/share/axiboard-server/1.0.0', '/home/u'), 'sh ~/.local/share/axiboard-server/1.0.0/resources/install-server.sh --back');
  assert.equal(goBackCommand("/srv/u's copy/1.0.0", '/home/u'), "sh '/srv/u'\\''s copy/1.0.0/resources/install-server.sh' --back");
});
