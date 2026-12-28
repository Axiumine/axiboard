// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dictation library in the packed app: there for the system the app is for, outside the archive, and no other
// system's with it. And what a build says of a newer library and of a model that is no longer where it was.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { afterPack, speechTarget, latestLibrary, addressProblems, modelFiles, LIBRARY_VERSION } = require('../scripts/after-pack-speech');
const pkg = require('../package.json');

const X64 = 1;
const ARM64 = 3;
const quiet = { latest: async () => null, problems: async () => [], env: {} };

/** A packed app with these files of node_modules outside its archive. */
function packed(t, platform, arch, files) {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-speech-'));
  t.after(() => {
    fs.rmSync(appOutDir, { recursive: true, force: true });
  });
  const resources = platform === 'darwin' ? path.join(appOutDir, 'Axiboard.app', 'Contents', 'Resources') : path.join(appOutDir, 'resources');
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(resources, 'app.asar.unpacked', 'node_modules', file);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  }
  return { electronPlatformName: platform, arch, appOutDir, packager: { appInfo: { productFilename: 'Axiboard' } } };
}

const contract = (version = LIBRARY_VERSION) => JSON.stringify({ version });
const MAC = {
  '@transcribe-cpp/darwin-arm64-metal/libtranscribe.dylib': '',
  '@transcribe-cpp/darwin-arm64-metal/contract.json': contract(),
  '@koromix/koffi-darwin-arm64/darwin_arm64/koffi.node': '',
};
const WINDOWS = {
  '@transcribe-cpp/win32-x64-cpu-vulkan/transcribe.dll': '',
  '@transcribe-cpp/win32-x64-cpu-vulkan/contract.json': contract(),
  '@koromix/koffi-win32-x64/win32_x64/koffi.node': '',
};

/** Run the step, and answer what it printed. */
async function run(context, options = {}) {
  const lines = [];
  await afterPack(context, {
    ...quiet,
    log: (line) => {
      lines.push(line);
    },
    ...options,
  });
  return lines;
}

/** A server that answers each path with `answers[path]`. */
async function serve(t, answers) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const { status = 200, headers = {}, body = '' } = answers[req.url];
    res.writeHead(status, headers).end(body);
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { origin: `http://127.0.0.1:${server.address().port}`, asked };
}

test('the library is the version package.json fixes, and what is native in it stays outside the archive', () => {
  assert.match(pkg.dependencies['transcribe-cpp'], /^\d+\.\d+\.\d+$/);
  assert.equal(LIBRARY_VERSION, pkg.dependencies['transcribe-cpp']);
  for (const folder of ['node_modules/@transcribe-cpp/**', 'node_modules/@koromix/**']) assert.ok(pkg.build.asarUnpack.includes(folder), folder);
});

test('what the build keeps of the library still opens, and has no sources in it', (t) => {
  const left = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pack-speech-kept-'));
  t.after(() => {
    fs.rmSync(left, { recursive: true, force: true });
  });
  const { files: ofSystem } = pkg.build[{ darwin: 'mac', win32: 'win' }[process.platform] ?? 'linux'];
  const dropped = [...pkg.build.files, ...ofSystem].filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1).replaceAll('${arch}', process.arch));
  const root = path.join(__dirname, '..');
  const isKept = (file) => !dropped.some((pattern) => path.matchesGlob(path.relative(root, file).split(path.sep).join('/'), pattern));
  for (const name of ['koffi', 'transcribe-cpp', '@koromix', '@transcribe-cpp']) {
    fs.cpSync(path.join(root, 'node_modules', name), path.join(left, 'node_modules', name), { recursive: true, filter: isKept });
  }
  const files = fs.readdirSync(path.join(left, 'node_modules', 'koffi'), { recursive: true });
  assert.deepEqual(
    files.filter((file) => /\.(cc|hh|inc|S|asm|def|md)$/.test(file) && file !== 'README.md'),
    [],
  );
  const open = "import('transcribe-cpp').then(async (library) => { await library.initialize(); console.log((await library.getAvailableBackendsAsync()).map((device) => device.deviceType).find((type) => type === 'cpu')); })";
  const { stdout, stderr } = spawnSync(process.execPath, ['-e', open], { cwd: left, encoding: 'utf8' });
  assert.equal(stdout, 'cpu\n', stderr);
});

test('each system the app is built for has its library, but Windows on Arm', () => {
  assert.deepEqual(speechTarget('darwin', 'arm64'), { library: 'darwin-arm64-metal', file: 'libtranscribe.dylib', binding: 'koffi-darwin-arm64', node: 'darwin_arm64/koffi.node' });
  assert.deepEqual(speechTarget('linux', 'x64'), { library: 'linux-x64-cpu-vulkan', file: 'libtranscribe.so', binding: 'koffi-linux-x64', node: 'linux_x64/koffi.node' });
  assert.equal(speechTarget('linux', 'arm64').library, 'linux-arm64-cpu-vulkan');
  assert.deepEqual(speechTarget('win32', 'x64'), { library: 'win32-x64-cpu-vulkan', file: 'transcribe.dll', binding: 'koffi-win32-x64', node: 'win32_x64/koffi.node' });
  assert.equal(speechTarget('win32', 'arm64'), null);
  assert.equal(speechTarget('linux', 'armv7l'), null);
});

test('an app with its own library passes', async (t) => {
  assert.deepEqual(await run(packed(t, 'darwin', ARM64, MAC)), [`  • dictation: transcribe-cpp ${LIBRARY_VERSION} (darwin-arm64-metal)`]);
  assert.equal((await run(packed(t, 'win32', X64, WINDOWS))).length, 1);
});

test('an app without its library, or with a part missing, stops the build and says how to get it', async (t) => {
  await assert.rejects(run(packed(t, 'linux', ARM64, {})), (err) => {
    assert.match(err.message, /@transcribe-cpp\/linux-arm64-cpu-vulkan\/libtranscribe\.so/);
    assert.ok(err.message.includes(`npm install --no-save --force @transcribe-cpp/linux-arm64-cpu-vulkan@${LIBRARY_VERSION} @koromix/koffi-linux-arm64@3.`), err.message);
    assert.match(err.message, /AXIBOARD_SKIP_SPEECH=1/);
    return true;
  });
  const { '@koromix/koffi-darwin-arm64/darwin_arm64/koffi.node': gone, ...rest } = MAC;
  assert.equal(gone, '');
  await assert.rejects(run(packed(t, 'darwin', ARM64, rest)), /lacks .*koffi\.node/);
});

test('a native part of another version than the library stops the build', async (t) => {
  const context = packed(t, 'darwin', ARM64, { ...MAC, '@transcribe-cpp/darwin-arm64-metal/contract.json': contract('0.5.9') });
  await assert.rejects(run(context), /0\.5\.9/);
});

test('an app that carries the library of another system stops the build', async (t) => {
  await assert.rejects(run(packed(t, 'darwin', ARM64, { ...MAC, ...WINDOWS })), /another system.*win32-x64-cpu-vulkan/s);
  await assert.rejects(run(packed(t, 'win32', ARM64, WINDOWS)), /another system.*win32-x64-cpu-vulkan/s);
});

test('an arch with no name is said by its number', async (t) => {
  assert.match((await run(packed(t, 'linux', 9, {})))[0], /no library for linux-9/);
});

test('Windows on Arm is built without dictation', async (t) => {
  assert.deepEqual(await run(packed(t, 'win32', ARM64, {})), ['  • dictation: no library for win32-arm64; the app there has none']);
});

test('a build may go without the library on purpose', async (t) => {
  const lines = await run(packed(t, 'linux', ARM64, {}), { env: { AXIBOARD_SKIP_SPEECH: '1' } });
  assert.deepEqual(lines, ['  • dictation not checked (AXIBOARD_SKIP_SPEECH=1): this app may have none']);
});

test('a newer library and a model that moved are said, and stop nothing', async (t) => {
  const told = { latest: async () => '99.0.0', problems: async () => ['a.gguf: https://example.org/a answers HTTP 404'] };
  const context = packed(t, 'darwin', ARM64, MAC);
  const lines = await run(context, told);
  assert.match(lines[1], /^ {2}• transcribe-cpp 99\.0\.0 is out, the app carries /);
  assert.match(lines[2], /^ {2}• a speech model is not where src\/main\/speech\/catalog\.ts says: a\.gguf: .*404$/);
  const inActions = await run(context, { ...told, env: { GITHUB_ACTIONS: 'true' } });
  assert.deepEqual(
    inActions.slice(1).map((line) => line.slice(0, 11)),
    ['::warning::', '::warning::'],
  );
  assert.equal((await run(context, { latest: async () => LIBRARY_VERSION })).length, 1);
});

test('the network is asked once for all the apps of a build', async (t) => {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    throw new Error('offline');
  };
  t.after(() => {
    globalThis.fetch = real;
  });
  const context = packed(t, 'darwin', ARM64, MAC);
  const lines = [];
  await afterPack(context, {
    env: {},
    log: (line) => {
      lines.push(line);
    },
  });
  const first = asked.length;
  assert.equal(first, 1 + modelFiles().length);
  assert.equal(lines.length, 1 + modelFiles().length, 'each address that does not answer is said, and a library that cannot be asked about is not');
  await afterPack(context, { env: {}, log: () => {} });
  assert.equal(asked.length, first);
});

test('the latest library is what npm says, and nothing when it cannot be read', async (t) => {
  const { origin } = await serve(t, {
    '/good': { body: '{"version":"1.2.3"}' },
    '/odd': { body: '{"version":"next"}' },
    '/none': { body: '{}' },
    '/gone': { status: 404 },
    '/broken': { body: '<html>' },
  });
  assert.equal(await latestLibrary(`${origin}/good`), '1.2.3');
  for (const at of ['odd', 'none', 'gone', 'broken']) assert.equal(await latestLibrary(`${origin}/${at}`), null, at);
});

test("the files asked about are every engine's and the voice detector, each once", () => {
  const files = modelFiles();
  assert.ok(files.some((file) => file.name.startsWith('silero')) && files.some((file) => file.name.startsWith('Qwen3')));
  assert.equal(new Set(files.map((file) => file.address)).size, files.length);
  for (const file of files) assert.match(file.address, /^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}\//);
});

test('an address is asked without downloading it, and has to give the file of the catalog', async (t) => {
  const file = { name: 'model.gguf', bytes: 10, sha256: 'a'.repeat(64) };
  const good = { 'x-linked-size': '10', 'x-linked-etag': `"${file.sha256}"` };
  const { origin, asked } = await serve(t, {
    '/moved': { status: 302, headers: { ...good, location: '/elsewhere' } },
    '/here': { headers: good },
    '/gone': { status: 404 },
    '/size': { status: 302, headers: { ...good, 'x-linked-size': '11' } },
    '/hash': { status: 302, headers: { ...good, 'x-linked-etag': `"${'b'.repeat(64)}"` } },
    '/silent': { status: 302 },
  });
  const at = (name) => ({ ...file, address: `${origin}/${name}` });
  assert.deepEqual(await addressProblems([at('moved'), at('here')]), []);
  assert.deepEqual(asked, ['HEAD /moved', 'HEAD /here']);
  assert.deepEqual(await addressProblems([at('gone'), at('size'), at('hash'), at('silent')]), [`model.gguf: ${origin}/gone answers HTTP 404`, `model.gguf: ${origin}/size is another file now`, `model.gguf: ${origin}/hash is another file now`, `model.gguf: ${origin}/silent is another file now`]);
  const [closed] = await addressProblems([{ ...file, address: 'http://127.0.0.1:1/model.gguf' }]);
  assert.match(closed, /^model\.gguf: http:\/\/127\.0\.0\.1:1\/model\.gguf does not answer \(.+\)$/);
});

test("a build for another system keeps that system's library: electron-builder's ${platform} is the one it runs on", () => {
  assert.doesNotMatch(JSON.stringify(pkg.build), /\$\{platform}/);
  for (const [system, platform] of [
    ['mac', 'darwin'],
    ['win', 'win32'],
    ['linux', 'linux'],
  ]) {
    assert.deepEqual(
      pkg.build[system].files.filter((pattern) => pattern.startsWith('!')),
      [`!node_modules/@transcribe-cpp/!(${platform}-\${arch}-*){,/**}`, `!node_modules/@koromix/!(koffi-${platform}-\${arch}){,/**}`],
    );
  }
});

test("the licence text of koffi's native part is koffi's own, and is there for every computer the app is built on or for", () => {
  const { texts } = require('../scripts/third-party-extra');
  const { version } = require('../package-lock.json').packages['node_modules/koffi'];
  const own = fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'koffi', 'LICENSE.txt'), 'utf8');
  assert.match(own, /^MIT License[\s\S]*Niels Martign/);
  for (const system of ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64']) assert.equal(texts[`@koromix/koffi-${system}@${version}`], own);
});
