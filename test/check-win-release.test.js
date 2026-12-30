// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a signed Windows release must be (scripts/check-win-release.mjs): every program, installer and uninstaller signed
// with a timestamp, ours by the publisher, and the apps asking that publisher of their updates.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const load = () => import('../scripts/check-win-release.mjs');
const PUBLISHER = 'Example Publisher';
const GOOD = { status: 'Valid', name: PUBLISHER, stamped: true };

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'win-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file, content = 'MZ program') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** What electron-builder writes for Windows, with a feed. */
function built(t, { update = `publisherName:\n  - ${PUBLISHER}\n`, feed = true } = {}) {
  const dist = temp(t);
  write(path.join(dist, 'App-1.2.3-x64.exe'), 'MZ installer');
  write(path.join(dist, 'App-1.2.3-x64.exe.blockmap'), 'map');
  const app = path.join(dist, 'win-unpacked');
  write(path.join(app, 'App.exe'));
  write(path.join(app, 'ffmpeg.dll'));
  write(path.join(app, 'LICENSE'), 'text');
  write(path.join(app, 'resources', 'elevate.exe'));
  write(path.join(app, 'resources', 'bin', 'gh.exe'));
  write(path.join(app, 'resources', 'app.asar.unpacked', 'pty', 'mac.node'), 'not a Windows one');
  if (update !== null) write(path.join(app, 'resources', 'app-update.yml'), update);
  if (feed) write(path.join(dist, 'latest.yml'), 'version: 1.2.3\n');
  write(path.join(dist, 'linux-unpacked', 'other.exe'));
  return { dist, app };
}

/** A 7-Zip that takes `names` out of each installer, and says `failure` when there is one. */
const extractor = ({ names = ['Uninstall App.exe'], failure = null } = {}) => {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    for (const name of names) fs.writeFileSync(path.join(args[2].slice(2), name), 'MZ uninstaller');
    if (failure) throw failure;
    return { stdout: '', stderr: '' };
  };
  return { calls, run };
};

/** Signatures by the name of each file: ours by the publisher, gh by its maker, unless `changed` says otherwise. */
const signatures = (changed = {}) => {
  const asked = [];
  const read = async (files) => {
    asked.push(...files);
    return files.flatMap((file) => {
      const name = path.basename(file);
      const usual = name === 'gh.exe' ? { ...GOOD, name: 'GitHub, Inc.' } : GOOD;
      return name in changed && changed[name] === null ? [] : [{ path: file, ...usual, ...changed[name] }];
    });
  };
  return { asked, read };
};

async function problems(dist, { zip = extractor(), sigs = signatures(), env = {} } = {}) {
  const { releaseProblems } = await load();
  return releaseProblems(dist, PUBLISHER, { env, run: zip.run, findZip: async () => '7z.exe', signatures: sigs.read });
}

test('a build whose files are all signed, ours by the publisher, has no problem', async (t) => {
  const { dist, app } = built(t);
  const zip = extractor({ failure: new Error('There are data after the end of archive') });
  const sigs = signatures();
  assert.deepEqual(await problems(dist, { zip, sigs, env: { RUNNER_TEMP: temp(t) } }), []);
  const [[program, ...args]] = zip.calls;
  assert.equal(program, '7z.exe');
  assert.deepEqual([args[0], args[1], args[3], args[4], args[5]], ['e', path.join(dist, 'App-1.2.3-x64.exe'), '-y', '-r', 'Uninstall *.exe']);
  const uninstaller = path.join(args[2].slice(2), 'Uninstall App.exe');
  assert.deepEqual(
    sigs.asked.toSorted((a, b) => a.localeCompare(b)),
    [path.join(dist, 'App-1.2.3-x64.exe'), uninstaller, ...['App.exe', 'ffmpeg.dll', 'resources/elevate.exe', 'resources/bin/gh.exe'].map((name) => path.join(app, name))].toSorted((a, b) => a.localeCompare(b)),
  );
  assert.equal(fs.existsSync(uninstaller), false);
});

test('a file without a signature, without a timestamp or signed by another is a problem', async (t) => {
  const { dist } = built(t);
  const sigs = signatures({
    'ffmpeg.dll': { status: 'NotSigned' },
    'gh.exe': { stamped: false },
    'App.exe': { name: 'Another' },
    'elevate.exe': null,
    'Uninstall App.exe': { name: 'Another' },
    'App-1.2.3-x64.exe': { status: 'HashMismatch' },
  });
  const found = await problems(dist, { sigs });
  const has = (pattern) =>
    assert.ok(
      found.some((problem) => pattern.test(problem)),
      `${pattern} in ${found.join('\n')}`,
    );
  assert.equal(found.length, 6);
  has(/ffmpeg\.dll is not validly signed: NotSigned$/);
  has(/gh\.exe is signed with no timestamp/);
  has(/win-unpacked[\\/]App\.exe is signed by "Another", not by "Example Publisher"$/);
  has(/elevate\.exe: Windows said nothing of its signature$/);
  has(/^the uninstaller of .*App-1\.2\.3-x64\.exe is signed by "Another"/);
  has(/App-1\.2\.3-x64\.exe is not validly signed: HashMismatch$/);
});

test('an installer that does not give one uninstaller, or an app without its programs, is a problem', async (t) => {
  const { dist, app } = built(t);
  fs.rmSync(path.join(app, 'App.exe'));
  fs.rmSync(path.join(app, 'resources', 'elevate.exe'));
  const zip = extractor({ names: [], failure: new Error('Cannot open the file as archive') });
  assert.deepEqual(await problems(dist, { zip }), [`${path.join(dist, 'App-1.2.3-x64.exe')}: 0 uninstallers came out of it, not one. Cannot open the file as archive`, `${app} has no program of its own`, `${path.join(app, 'resources', 'elevate.exe')} is missing`]);
});

test('a folder without installers or apps is a problem, and nothing is downloaded or asked', async (t) => {
  const { releaseProblems } = await load();
  const dist = temp(t);
  const never = async () => assert.fail('asked');
  assert.deepEqual(await releaseProblems(dist, PUBLISHER, { env: {}, run: never, findZip: never, signatures: never }), [`No installer in ${dist}`, `No unpacked app in ${dist}`]);
});

test('where there is a feed, each app must ask the publisher of its updates', async (t) => {
  const named = built(t, { update: `publisherName: ${PUBLISHER}\n` });
  assert.deepEqual(await problems(named.dist), []);
  for (const update of ['provider: github\n', 'publisherName:\n  - Another\n']) {
    const { dist, app } = built(t, { update });
    assert.deepEqual(await problems(dist), [`${path.join(app, 'resources', 'app-update.yml')} does not name "Example Publisher" as the publisher`]);
  }
  const none = built(t, { update: null });
  assert.deepEqual(await problems(none.dist), [`${path.join(none.app, 'resources', 'app-update.yml')} is missing: the app would not update itself`]);
  assert.deepEqual(await problems(built(t, { update: null, feed: false }).dist), []);
});

test('Windows PowerShell judges the files of a list, without the module folders of PowerShell 7', async (t) => {
  const { signaturesOf } = await load();
  for (const root of [undefined, 'D:\\Win']) {
    let call;
    const run = async (file, args, options) => {
      call = { file, args, options, list: JSON.parse(fs.readFileSync(options.env.AXIBOARD_SIGNED_LIST, 'utf8')) };
      return { stdout: JSON.stringify([{ path: 'a.exe', ...GOOD }]), stderr: '' };
    };
    const env = { PSModulePath: 'seven', psmodulepath: 'seven', Path: 'kept', SystemRoot: root, ...(root ? { RUNNER_TEMP: temp(t) } : {}) };
    assert.deepEqual(await signaturesOf(['a.exe'], { env, run }), [{ path: 'a.exe', ...GOOD }]);
    assert.equal(call.file, path.join(root ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
    assert.deepEqual(call.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand']);
    const script = Buffer.from(call.args[3], 'base64').toString('utf16le');
    for (const part of ['Get-AuthenticodeSignature -LiteralPath $file', "GetNameInfo('SimpleName', $false)", 'TimeStamperCertificate', 'ConvertTo-Json -Compress']) assert.ok(script.includes(part), part);
    assert.deepEqual(call.list, ['a.exe']);
    assert.deepEqual(
      Object.keys(call.options.env).filter((name) => name.toLowerCase() === 'psmodulepath'),
      [],
    );
    assert.equal(call.options.env.Path, 'kept');
    assert.equal(fs.existsSync(call.options.env.AXIBOARD_SIGNED_LIST), false);
  }
});

test('the command reports each problem to GitHub Actions and fails', async (t) => {
  const { main, errorLine } = await load();
  assert.equal(errorLine('50%\r\nmore'), '::error::50%25%0Amore\n');
  const { dist } = built(t);
  const lines = [];
  const deps = (more = {}) => ({ write: (line) => lines.push(line), env: { WINDOWS_SIGNING_PUBLISHER: PUBLISHER }, run: extractor().run, findZip: async () => '7z.exe', signatures: signatures().read, ...more });
  assert.equal(await main([], deps()), 2);
  assert.equal(await main([dist, 'more'], deps()), 2);
  assert.deepEqual(lines.splice(0), Array(2).fill('usage: node scripts/check-win-release.mjs <folder>\n'));
  assert.equal(await main([dist], deps({ env: {} })), 1);
  assert.match(lines.splice(0).join(''), /^::error::WINDOWS_SIGNING_PUBLISHER is not set/);
  assert.equal(await main([dist], deps()), 0);
  assert.deepEqual(lines.splice(0), [`${dist}: signed by "Example Publisher" and timestamped\n`]);
  assert.equal(await main([dist], deps({ signatures: signatures({ 'App.exe': { status: 'NotSigned' } }).read })), 1);
  assert.match(lines.splice(0).join(''), /^::error::.*App\.exe is not validly signed: NotSigned\n$/);
  assert.equal(await main([path.join(dist, 'not-there')], deps()), 1);
  assert.match(lines.join(''), /^::error::ENOENT/);
});

test('run as a command, its exit status says it', () => {
  const { status, stdout } = spawnSync(process.execPath, [path.join(__dirname, '../scripts/check-win-release.mjs')], { encoding: 'utf8' });
  assert.deepEqual([status, stdout], [2, 'usage: node scripts/check-win-release.mjs <folder>\n']);
});
