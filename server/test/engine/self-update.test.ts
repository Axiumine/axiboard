// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The download, its checks and the installer, against a release served on this computer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import { discard, downloadRelease, ghOf, installRelease, installedByScript, isCurrent, provenance, runProgram, type Run } from '../../src/engine/self-update';
import { ARCH, downloads, gives, installed, nameOf, serve, sha256, temp, type Served } from '../support/release';

const VERSION = '2.0.0';
const BYTES = Buffer.alloc(300_000, 'a');

/** A served archive with its checksum, and an empty folder for the installed versions. */
async function released(t: TestContext): Promise<{ served: Served; base: string }> {
  const served = await serve(t);
  served.routes.set(downloads(VERSION), gives(BYTES));
  served.routes.set(`${downloads(VERSION)}.sha256`, gives(`${sha256(BYTES)}  ${nameOf(VERSION)}\n`));
  return { served, base: temp(t) };
}

const get = (served: Served, base: string, progress: (percent: number) => void = () => undefined, stallMs = 30_000): Promise<string> => downloadRelease({ version: VERSION, arch: ARCH, base }, { fetch: served.fetch, stallMs }, progress);

describe('the download', () => {
  test('is kept with its checksum, and says each percent once', async (t) => {
    const { served, base } = await released(t);
    const said: number[] = [];
    const file = await get(served, base, (percent) => said.push(percent));
    assert.equal(path.dirname(path.dirname(file)), base);
    assert.deepEqual(fs.readFileSync(file), BYTES);
    assert.equal(fs.readFileSync(`${file}.sha256`, 'utf8'), `${sha256(BYTES)}  ${nameOf(VERSION)}\n`);
    assert.equal(said.at(-1), 100);
    assert.equal(new Set(said).size, said.length);
    discard(file);
    assert.deepEqual(fs.readdirSync(base), []);
  });

  test('with no length told says no percent', async (t) => {
    const { served, base } = await released(t);
    served.routes.set(downloads(VERSION), (response) => {
      response.writeHead(200);
      response.end(BYTES);
    });
    await get(served, base, () => assert.fail('no length, no percent'));
  });

  test('that is damaged, missing or with no checksum leaves nothing behind', async (t) => {
    const { served, base } = await released(t);
    served.routes.set(downloads(VERSION), gives(BYTES.subarray(1)));
    await assert.rejects(get(served, base), /^Error: checksum mismatch: the download is damaged$/);
    served.routes.delete(downloads(VERSION));
    await assert.rejects(get(served, base), /does not give Axiboard-Server-2\.0\.0-linux-\w+\.tar\.gz \(404\)/);
    served.routes.set(`${downloads(VERSION)}.sha256`, gives('<html>'));
    await assert.rejects(get(served, base), /does not give the SHA-256/);
    assert.deepEqual(fs.readdirSync(base), []);
  });

  test('from a server that drops the connection, or that stops answering, says so with the code the updater knows', async (t) => {
    const { served, base } = await released(t);
    served.routes.set(downloads(VERSION), (response) => {
      response.socket?.destroy();
    });
    await assert.rejects(get(served, base), /fetch failed (UND_ERR_SOCKET|ECONNRESET)/);
    served.routes.set(downloads(VERSION), (response) => {
      response.writeHead(200, { 'content-length': '10' });
      response.write('a');
    });
    await assert.rejects(
      get(served, base, () => undefined, 200),
      /ETIMEDOUT/,
    );
    assert.deepEqual(fs.readdirSync(base), []);
  });

  test('with no room on the disk says that nothing was changed', async (t) => {
    const { served, base } = await released(t);
    for (const code of ['ENOSPC', 'EDQUOT']) {
      const opened = t.mock.method(fs.promises, 'open', () => Promise.reject(Object.assign(new Error('full'), { code })));
      await assert.rejects(get(served, base), /no room for the download: nothing was changed/);
      opened.mock.restore();
    }
    assert.deepEqual(fs.readdirSync(base), []);
  });

  test('takes away what downloads of more than a day ago left behind, and no newer one', async (t) => {
    const { served, base } = await released(t);
    for (const name of ['.download-old', '.download-new', '1.0.0']) fs.mkdirSync(path.join(base, name));
    const before = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    fs.utimesSync(path.join(base, '.download-old'), before, before);
    const file = await get(served, base);
    assert.deepEqual(
      fs.readdirSync(base).toSorted((a, b) => a.localeCompare(b)),
      ['.download-new', path.basename(path.dirname(file)), '1.0.0'].toSorted((a, b) => a.localeCompare(b)),
    );
  });
});

describe('the copy that may be replaced', () => {
  test('is one the script installed, and not as root', (t) => {
    const { home, base, env } = installed(t, '1.0.0');
    assert.deepEqual(installedByScript(env, home, 1000), { base, root: path.join(base, '1.0.0') });
    assert.equal(installedByScript(env, home, 0), null);
    assert.equal(installedByScript({ ...env, AXIBOARD_SERVER_INSTALL: 'deb' }, home, 1000), null);
    assert.equal(installedByScript({ AXIBOARD_SERVER_INSTALL: 'archive' }, home, 1000), null);
    assert.equal(installedByScript({ ...env, AXIBOARD_SERVER_ROOT: path.join(base, 'gone') }, home, 1000), null);
    // The same copy seen from another home: there are no installed versions there.
    assert.equal(installedByScript(env, temp(t), 1000), null);
    const elsewhere = path.join(temp(t), 'copy');
    fs.cpSync(path.join(base, '1.0.0'), elsewhere, { recursive: true });
    assert.equal(installedByScript({ ...env, AXIBOARD_SERVER_ROOT: elsewhere }, home, 1000), null);
    assert.equal(isCurrent(base, '1.0.0'), true);
    assert.equal(isCurrent(base, '2.0.0'), false);
    assert.equal(isCurrent(home, '1.0.0'), false);
  });
});

test('a program is run with what it wrote on both outputs', async () => {
  const said = await runProgram('/bin/sh', ['-c', 'echo out; echo err >&2'], { PATH: process.env['PATH'] });
  assert.deepEqual([said.code, said.text.includes('out'), said.text.includes('err')], [0, true, true]);
  assert.equal((await runProgram('/bin/sh', ['-c', 'exit 3'], { PATH: process.env['PATH'] })).code, 1);
});

test('the gh is the one named, else none where there is none', (t) => {
  const folder = temp(t);
  const named = path.join(folder, 'gh');
  fs.writeFileSync(named, '');
  assert.equal(ghOf({ AXIBOARD_GH: named }, folder), named);
  t.mock.method(fs, 'existsSync', () => false);
  assert.equal(ghOf({}, folder), null);
});

/** A gh that answers each command with the next of `answers`. */
function gh(...answers: { code: number; text: string }[]): { run: Run; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    run: (file, args, env) => {
      asked.push([file, ...args, env['GH_PROMPT_DISABLED'], env['GH_HOST']].join(' '));
      return Promise.resolve(answers.shift() ?? { code: 1, text: '' });
    },
  };
}

const OK = { code: 0, text: '' };

test('the build provenance is verified by a gh that is signed in, and said when it cannot be', async () => {
  const check = (tool: string | null, run: Run): Promise<string> => provenance('/made/up.tar.gz', tool, { run, env: {} });
  const verified = gh(OK, OK);
  assert.equal(await check('/bin/gh', verified.run), 'Build provenance verified with gh attestation.');
  // The release is on github.com, whatever host gh is set to.
  assert.deepEqual(verified.asked, ['/bin/gh auth status --hostname github.com 1 github.com', '/bin/gh attestation verify /made/up.tar.gz --repo Axiumine/axiboard 1 github.com']);
  assert.equal(await check(null, gh().run), 'Build provenance not checked: gh is not installed.');
  assert.match(await check('/bin/gh', gh({ code: 1, text: '' }).run), /not checked: gh is not signed in/);
  assert.match(await check('/bin/gh', gh(OK, { code: 1, text: 'unknown command "attestation" for "gh"' }).run), /not checked: this gh is too old/);
});

test('a file gh does not confirm is not installed', async () => {
  const check = (run: Run): Promise<string> => provenance('/made/up.tar.gz', '/bin/gh', { run, env: {} });
  await assert.rejects(check(gh(OK, { code: 1, text: 'Loading\nError: no attestations found\n\n' }).run), /could not verify its build provenance: Error: no attestations found$/);
  await assert.rejects(check(gh(OK, { code: 1, text: '' }).run), /it said nothing$/);
});

test('the installer of the running version installs the file, and says why it did not', async () => {
  const place = { base: '/made/up', root: '/made/up/1.0.0' };
  const ran: string[] = [];
  const saying =
    (code: number, text: string): Run =>
    (file, args, env) => {
      ran.push([file, ...args, env['LC_ALL']].join(' '));
      return Promise.resolve({ code, text });
    };
  const install = (code: number, text: string): Promise<void> => installRelease('/made/up/file.tar.gz', place, { run: saying(code, text), env: {} });
  await install(0, '');
  assert.deepEqual(ran, ['/bin/sh /made/up/1.0.0/resources/install-server.sh --from /made/up/file.tar.gz C']);
  await assert.rejects(install(1, 'tar: x: Cannot write: No space left on device'), /no room to unpack it: nothing was changed/);
  await assert.rejects(install(1, 'tar: Disk quota exceeded'), /no room to unpack it/);
  await assert.rejects(install(1, 'Downloading\ninstall-server: its Node does not start.\nmore'), /^Error: Not installed: its Node does not start\.$/);
  await assert.rejects(install(1, 'sh: not found\n'), /^Error: Not installed: sh: not found$/);
  await assert.rejects(install(1, ''), /Not installed: the installer failed/);
});
