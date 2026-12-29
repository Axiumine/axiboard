// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { imageExists, installKind, isNewer, latestVersion, updateCommand, watchUpdates, type Get, type UpdateNotice } from '../../src/engine/updates';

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

  test('is not known when GitHub does not say it', async () => {
    assert.equal(await latestVersion(answering({ tag_name: 'v1.40.0' }, false)), null);
    assert.equal(await latestVersion(answering({})), null);
    assert.equal(await latestVersion(answering(null)), null);
    assert.equal(await latestVersion(answering('v1.40.0')), null);
    assert.equal(await latestVersion(() => Promise.reject(new Error('offline'))), null);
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

describe('the watch', () => {
  const HOURS = 4 * 60 * 60 * 1000;

  function watched(env: NodeJS.ProcessEnv, tags: string[], images: readonly string[] = []) {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const told: UpdateNotice[] = [];
    let asked = 0;
    const get: Get = (url, init) => (url.startsWith('https://ghcr.io/') ? registry(images)(url, init) : answering({ tag_name: tags[asked++] || undefined })(url, init));
    const stop = watchUpdates({ current: '1.38.0', env, arch: 'x64', tell: (notice) => told.push(notice), get });
    const after = async (ms: number) => {
      mock.timers.tick(ms);
      await settle();
    };
    return { told, after, stop, asked: () => asked };
  }

  test('asks after the start and every four hours, and says each new version once', async () => {
    const watch = watched({ AXIBOARD_SERVER_INSTALL: 'docker' }, ['', 'v1.38.0', 'v1.39.0', 'v1.39.0', 'v1.40.0'], ['1.39.0', '1.40.0']);
    // No answer, then the version that runs: nothing to say.
    await watch.after(5000);
    await watch.after(HOURS);
    assert.equal(watch.told.length, 0);
    await watch.after(HOURS);
    await watch.after(HOURS);
    await watch.after(HOURS);
    assert.deepEqual(
      watch.told.map((notice) => notice.version),
      ['1.39.0', '1.40.0'],
    );
    assert.deepEqual(watch.told[0], { version: '1.39.0', command: 'docker pull ghcr.io/axiumine/axiboard-server:latest', page: 'https://github.com/Axiumine/axiboard/releases/tag/v1.39.0' });
    watch.stop();
    await watch.after(HOURS);
    assert.equal(watch.asked(), 5);
    mock.timers.reset();
  });

  test('tells a container of a version only once its image is published', async () => {
    const images: string[] = [];
    const watch = watched({ AXIBOARD_SERVER_INSTALL: 'docker' }, ['v1.39.0', 'v1.39.0'], images);
    await watch.after(5000);
    assert.equal(watch.told.length, 0);
    images.push('1.39.0');
    await watch.after(HOURS);
    assert.equal(watch.told.length, 1);
    watch.stop();
    mock.timers.reset();
  });

  test('tells an installation that is no container without asking the registry', async () => {
    const watch = watched({ AXIBOARD_SERVER_INSTALL: 'deb' }, ['v1.39.0']);
    await watch.after(5000);
    assert.equal(watch.told.length, 1);
    watch.stop();
    mock.timers.reset();
  });

  test('uses fetch when none is given', () => {
    const stop = watchUpdates({ current: '1.38.0', env: {}, arch: 'x64', tell: () => assert.fail('a source run is told nothing') });
    stop();
  });

  test('asks nothing from the source, or when switched off', async () => {
    for (const env of [{}, { AXIBOARD_SERVER_INSTALL: 'deb', AXIBOARD_UPDATES: 'off' }]) {
      const watch = watched(env, []);
      await watch.after(HOURS);
      watch.stop();
      assert.equal(watch.asked(), 0);
      mock.timers.reset();
    }
  });
});
