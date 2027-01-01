// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The download, its checks and the installer, against a release served on this computer.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
    await assert.rejects(get(served, base), /^Error: (GitHub did not answer\.|fetch failed ECONNRESET)$/);
    // Dropped halfway through.
    served.routes.set(downloads(VERSION), (response) => {
      response.writeHead(200, { 'content-length': String(BYTES.length) });
      response.write(BYTES.subarray(0, 1000), () => response.socket?.destroy());
    });
    await assert.rejects(get(served, base), /^Error: The download was cut short: nothing was changed\.$/);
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

  test("that gets no connection says so, in words for the codes of Node's own fetch", async (t) => {
    const { base } = await released(t);
    const failing = (code: string): Promise<string> => {
      const refuse: typeof fetch = () => Promise.reject(new TypeError('fetch failed', { cause: { code } }));
      return downloadRelease({ version: VERSION, arch: ARCH, base }, { fetch: refuse, stallMs: 30_000 }, () => undefined);
    };
    await assert.rejects(failing('UND_ERR_CONNECT_TIMEOUT'), /^Error: GitHub did not answer\.$/);
    await assert.rejects(failing('ECONNREFUSED'), /^Error: fetch failed ECONNREFUSED$/);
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

  test('takes away the folders an installer left: its process gone, or of more than a day ago', async (t) => {
    const { served, base } = await released(t);
    // A process that is over by now, and one that runs: this one.
    const gone = spawnSync(process.execPath, ['--version']).pid;
    const names = [`.new-${gone}-aB1234`, `.new-${process.pid}-cD5678`, '.new-1TKanU', '.new-9TKold'];
    for (const name of names) fs.mkdirSync(path.join(base, name));
    const before = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    fs.utimesSync(path.join(base, '.new-9TKold'), before, before);
    const file = await get(served, base);
    assert.deepEqual(
      fs.readdirSync(base).toSorted((a, b) => a.localeCompare(b)),
      [`.new-${process.pid}-cD5678`, '.new-1TKanU', path.basename(path.dirname(file))].toSorted((a, b) => a.localeCompare(b)),
    );
  });

  test('keeps the folder of an installer of another user', async (t) => {
    const { served, base } = await released(t);
    fs.mkdirSync(path.join(base, '.new-1-eF9012'));
    t.mock.method(process, 'kill', () => {
      throw Object.assign(new Error('not yours'), { code: 'EPERM' });
    });
    await get(served, base);
    assert.equal(fs.existsSync(path.join(base, '.new-1-eF9012')), true);
  });

  test('goes on past a folder it cannot take away, as one of an install run with sudo', async (t) => {
    const { served, base } = await released(t);
    const held = path.join(base, '.download-held');
    fs.mkdirSync(held);
    const before = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    fs.utimesSync(held, before, before);
    const remove = fs.rmSync;
    t.mock.method(fs, 'rmSync', (target: fs.PathLike, options?: fs.RmOptions) => {
      if (target === held) throw Object.assign(new Error('not yours'), { code: 'EACCES' });
      remove(target, options);
    });
    const file = await get(served, base);
    assert.deepEqual([fs.existsSync(file), fs.existsSync(held)], [true, true]);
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
  const failed = await runProgram('/bin/sh', ['-c', 'exit 3'], { PATH: process.env['PATH'] });
  assert.deepEqual([failed.code, failed.late], [1, false]);
});

test('a program stopped for taking too long says that it was', async () => {
  // It would go on far past what it is given: it is the limit that ends it, however slow the computer.
  const stopped = await runProgram('/bin/sh', ['-c', 'exec sleep 600'], { PATH: process.env['PATH'] }, 100);
  assert.deepEqual([stopped.code, stopped.late], [1, true]);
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
function gh(...answers: { code: number; text: string; late?: boolean }[]): { run: Run; asked: string[]; environments: NodeJS.ProcessEnv[] } {
  const asked: string[] = [];
  const environments: NodeJS.ProcessEnv[] = [];
  return {
    asked,
    environments,
    run: (file, args, env) => {
      asked.push([file, ...args, env['GH_PROMPT_DISABLED'], env['GH_HOST']].join(' '));
      environments.push(env);
      return Promise.resolve(answers.shift() ?? { code: 1, text: '' });
    },
  };
}

const OK = { code: 0, text: '' };
const failed = (text: string) => ({ code: 1, text });

test('the build provenance is verified by a gh that is signed in, and said when it cannot be', async () => {
  const check = (tool: string | null, run: Run) => provenance('/made/up.tar.gz', tool, { run, env: {} });
  const verified = gh(OK, OK);
  assert.deepEqual(await check('/bin/gh', verified.run), { said: 'Build provenance verified with gh attestation.' });
  // The login is asked with no GH_HOST, with which gh says it is logged in when it is not; the release is on github.com.
  assert.deepEqual(verified.asked, ['/bin/gh auth token --hostname github.com 1 ', '/bin/gh attestation verify /made/up.tar.gz --repo Axiumine/axiboard 1 github.com']);
  assert.deepEqual(await check(null, gh().run), { said: 'Build provenance not checked: gh is not installed.' });
  const signedOut = { said: 'Build provenance not checked: gh is not signed in (gh auth login).' };
  assert.deepEqual(await check('/bin/gh', gh(failed('no oauth token found for github.com')).run), signedOut);
  assert.deepEqual(await check('/bin/gh', gh(OK, failed('HTTP 401: Bad credentials (https://api.github.com/)')).run), signedOut);
  const tooOld = { said: 'Build provenance not checked: this gh is too old to verify it.' };
  assert.deepEqual(await check('/bin/gh', gh(failed('unknown command "token" for "gh auth"')).run), tooOld);
  assert.deepEqual(await check('/bin/gh', gh(OK, failed('unknown command "attestation" for "gh"')).run), tooOld);
});

test('the login is asked of github.com whatever host gh is set to, without a token given for that host', async () => {
  const environmentOf = async (env: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> => {
    const tool = gh(failed(''));
    await provenance('/made/up.tar.gz', '/bin/gh', { run: tool.run, env });
    return tool.environments[0] ?? {};
  };
  const theirs = await environmentOf({ GH_HOST: 'git.example.test', GH_TOKEN: 'a', GITHUB_TOKEN: 'b', PATH: '/bin' });
  assert.deepEqual([theirs['GH_HOST'], theirs['GH_TOKEN'], theirs['GITHUB_TOKEN'], theirs['PATH']], [undefined, undefined, undefined, '/bin']);
  for (const host of ['github.com', '']) {
    const ours = await environmentOf({ GH_HOST: host, GH_TOKEN: 'a', GITHUB_TOKEN: 'b' });
    assert.deepEqual([ours['GH_HOST'], ours['GH_TOKEN'], ours['GITHUB_TOKEN']], [undefined, 'a', 'b']);
  }
});

test('a gh that gets no answer from GitHub leaves the download unchecked, and the install asks for it', async () => {
  const no = [
    'error connecting to api.github.com\ncheck your internet connection',
    'Get "https://api.github.com": dial tcp: lookup api.github.com: no such host',
    'HTTP 503: Service Unavailable',
    'HTTP 403: API rate limit exceeded',
    'read: connection reset by peer',
    'net/http: TLS handshake timeout',
    'Error: Get "https://api.github.com/repos/Axiumine/axiboard": EOF',
    'read tcp 192.0.2.1:5->192.0.2.2:443: read: connection timed out',
    'http2: client connection lost',
    'HTTP 429: Too Many Requests',
  ];
  for (const text of no) {
    const got = await provenance('/made/up.tar.gz', '/bin/gh', { run: gh(OK, failed(text)).run, env: {} });
    assert.equal(got.said, 'Build provenance not checked: gh could not reach GitHub.', text);
    assert.match(got.ask ?? '', /Install it all the same\?$/);
  }
});

test('a gh stopped for taking too long has judged nothing', async () => {
  const got = await provenance('/made/up.tar.gz', '/bin/gh', { run: gh(OK, { code: 1, text: 'Loading attestations', late: true }).run, env: {} });
  assert.equal(got.said, 'Build provenance not checked: gh could not reach GitHub.');
  assert.match(got.ask ?? '', /Install it all the same\?$/);
});

test('a file gh does not confirm is not installed', async () => {
  const check = (run: Run) => provenance('/made/up.tar.gz', '/bin/gh', { run, env: {} });
  await assert.rejects(check(gh(OK, failed('Loading\nError: no attestations found\n\n')).run), /could not verify its build provenance: Error: no attestations found$/);
  await assert.rejects(check(gh(OK, failed('Error: HTTP 404: Not Found (https://api.github.com/repos/Axiumine/axiboard/attestations/sha256:0)')).run), /could not verify its build provenance: Error: HTTP 404/);
  await assert.rejects(check(gh(OK, failed('')).run), /it said nothing$/);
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
