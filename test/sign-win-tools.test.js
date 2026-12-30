// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs of the Windows signing (scripts/sign-win-tools.mjs): pinned downloads, checked before they are unpacked,
// kept in a folder that goes with the process.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const common = require('../scripts/after-pack-common.js');

const load = () => import('../scripts/sign-win-tools.mjs');

const PINS = {
  signtool: { url: 'https://example.test/signtool.nupkg', file: 'bin/x64/signtool.exe' },
  dlib: { url: 'https://example.test/dlib.nupkg', file: 'bin/x64/Dlib.dll' },
  dotnet: { url: 'https://example.test/dotnet.zip', file: 'dotnet.exe' },
  sevenZip: { url: 'https://example.test/seven.msi', file: '7z.exe' },
};
const content = (url) => Buffer.from(`content of ${url}`);
for (const pin of Object.values(PINS)) pin.sha256 = createHash('sha256').update(content(pin.url)).digest('hex');

/** What each archive holds. */
const HOLDS = { signtool: [PINS.signtool.file], dlib: [PINS.dlib.file], dotnet: [PINS.dotnet.file], sevenZip: ['Files/7-Zip/7z.exe'] };

/** A tar and an msiexec that lay out `holds`; every call is kept. */
function unpacker(holds = HOLDS) {
  const calls = [];
  const run = async (file, args, options) => {
    calls.push({ file, args, options });
    const dir = args[0] === '-xf' ? args[3] : args[3].slice('TARGETDIR="'.length, -1);
    for (const name of holds[path.basename(dir)] ?? []) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), 'a program');
    }
    return { stdout: '', stderr: '' };
  };
  return { calls, run };
}

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sign-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const quiet = () => {};
const deps = (t, more = {}) => ({ env: { RUNNER_TEMP: temp(t) }, pins: PINS, fetchFile: async (url) => content(url), sleep: async () => {}, log: quiet, ...more });

test('every tool is a file of its maker over https, pinned by its SHA-256', async () => {
  const { TOOLS } = await load();
  assert.deepEqual(Object.keys(TOOLS), ['signtool', 'dlib', 'dotnet', 'sevenZip']);
  for (const { url, sha256, file } of Object.values(TOOLS)) {
    assert.match(url, /^https:\/\/(api\.nuget\.org|builds\.dotnet\.microsoft\.com|github\.com\/ip7z\/7zip)\//);
    assert.match(sha256, /^[0-9a-f]{64}$/);
    assert.ok(file);
  }
});

test('SignTool, the dlib and .NET are downloaded, unpacked with tar and found', async (t) => {
  const { signingTools } = await load();
  const { calls, run } = unpacker();
  const given = deps(t, { run });
  const tools = await signingTools(given);
  const folder = path.dirname(calls[0].args[3]);
  assert.equal(path.dirname(folder), given.env.RUNNER_TEMP);
  assert.deepEqual(tools, { signtool: path.join(folder, 'signtool/bin/x64/signtool.exe'), dlib: path.join(folder, 'dlib/bin/x64/Dlib.dll'), dotnet: path.join(folder, 'dotnet') });
  assert.deepEqual(
    calls.map(({ file, args }) => [file, ...args]),
    ['signtool.nupkg', 'dlib.nupkg', 'dotnet.zip'].map((archive) => {
      const [name] = archive.split('.');
      return [common.tarCommand(), '-xf', path.join(folder, archive), '-C', path.join(folder, name)];
    }),
  );
  assert.equal(fs.readFileSync(path.join(folder, 'dlib.nupkg'), 'utf8'), 'content of https://example.test/dlib.nupkg');
});

test('7-Zip is laid out by an administrative install of its msi, and found wherever that puts it', async (t) => {
  const { sevenZip } = await load();
  for (const root of [undefined, 'D:\\Win']) {
    const { calls, run } = unpacker();
    const given = deps(t, { run });
    given.env.SystemRoot = root;
    const program = await sevenZip(given);
    const [{ file, args, options }] = calls;
    const dir = args[3].slice('TARGETDIR="'.length, -1);
    assert.equal(program, path.join(dir, 'Files/7-Zip/7z.exe'));
    assert.equal(file, path.join(root ?? 'C:\\Windows', 'System32', 'msiexec.exe'));
    assert.deepEqual(args, ['/a', `"${dir}.msi"`, '/qn', `TARGETDIR="${dir}"`]);
    assert.deepEqual(options, { windowsVerbatimArguments: true });
  }
});

test('a download that is not the pinned file stops, and nothing of it is unpacked', async (t) => {
  const { signingTools } = await load();
  const { calls, run } = unpacker();
  await assert.rejects(signingTools(deps(t, { run, fetchFile: async () => Buffer.from('another file') })), /signtool: https:\/\/example\.test\/signtool\.nupkg is not the pinned file: its SHA-256 differs/);
  assert.deepEqual(calls, []);
});

test('an archive without its program stops', async (t) => {
  const { signingTools, sevenZip } = await load();
  await assert.rejects(signingTools(deps(t, { run: unpacker({}).run })), /signtool: .* holds no bin\/x64\/signtool\.exe/);
  await assert.rejects(sevenZip(deps(t, { run: unpacker({}).run })), /sevenZip: .* holds no 7z\.exe/);
});

test('a download that fails is asked for again', async (t) => {
  const { sevenZip } = await load();
  const waits = [];
  let failures = 1;
  const fetchFile = async (url) => {
    if (failures-- > 0) throw new Error('HTTP 503');
    return content(url);
  };
  await sevenZip(deps(t, { run: unpacker().run, fetchFile, sleep: async (ms) => waits.push(ms) }));
  assert.deepEqual(waits, [15_000]);
});

test('the folders of the downloads are removed when the process ends', async () => {
  const { sevenZip } = await load();
  const { run } = unpacker();
  const program = await sevenZip({ env: {}, pins: PINS, fetchFile: async (url) => content(url), run, log: quiet });
  assert.ok(program.startsWith(path.join(os.tmpdir(), 'axiboard-signing-')));
  const remove = process.listeners('exit').find((listener) => listener.name === 'removeFolders');
  assert.ok(remove);
  remove();
  assert.equal(fs.existsSync(program), false);
});

test('a task is tried three times, and the last error is the one given', async () => {
  const { retry } = await load();
  assert.equal(await retry(async () => 'first time'), 'first time');
  const waits = [];
  const lines = [];
  let tries = 0;
  const task = async () => {
    tries += 1;
    throw new Error(`no ${tries}`);
  };
  await assert.rejects(retry(task, { sleep: async (ms) => waits.push(ms), log: (line) => lines.push(line) }), /^Error: no 3$/);
  assert.deepEqual(waits, [15_000, 45_000]);
  assert.deepEqual(lines, ['  \u2022 failed, another attempt in 15 s: no 1', '  \u2022 failed, another attempt in 45 s: no 2']);
});

test('a program runs with no shell and gives what it wrote', async () => {
  const { runProgram } = await load();
  assert.deepEqual(await runProgram(process.execPath, ['-e', 'process.stdout.write("$HOME")'], {}), { stdout: '$HOME', stderr: '' });
});
