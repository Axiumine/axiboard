// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation (src/main/installation): how the checks run (service.ts), the versions read without
// stopping the app (versions.ts), the commands to copy (commands.ts), what a page and a phone may ask (ipc.ts,
// remote-installation.ts), and the words of both apps (shared/src/installation.ts). What each part says is in
// installation-parts.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { Installation } = require(paths.file('src/main/installation/service'));
const { locateAside, readVersion, versionIn } = require(paths.file('src/main/installation/versions'));
const commands = require(paths.file('src/main/installation/commands'));
const { copyText, installationSummary, stateLabel } = require(paths.file('shared/src/installation'));

const MAC = { platform: 'darwin', arch: 'arm64', home: '/Users/ann' };
const LINUX = { platform: 'linux', arch: 'x64', home: '/home/ann' };
const WINDOWS = { platform: 'win32', arch: 'x64', home: 'C:\\Users\\ann' };
const OK = { state: 'ok', text: 'Fine.' };

/** A check that waits until it is told what to answer. */
function held() {
  const part = {
    runs: 0,
    answer: () => {},
    check: () => {
      part.runs += 1;
      return new Promise((resolve) => {
        part.answer = () => resolve(OK);
      });
    },
  };
  return part;
}
const part = (id, check) => ({ id, label: id.toUpperCase(), check });
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

function installation(parts, options = {}) {
  const warned = [];
  return {
    warned,
    service: new Installation({
      parts,
      log: {
        warn: (...args) => {
          warned.push(args);
        },
      },
      ...options,
    }),
  };
}

test('listing the parts checks none of them, and one that is not there has no answer', async () => {
  let runs = 0;
  const { service } = installation([
    part('a', () => {
      runs += 1;
      return OK;
    }),
  ]);
  assert.deepEqual(service.parts(), [{ id: 'a', label: 'A' }]);
  assert.equal(runs, 0);
  assert.equal(service.check('b'), null);
  assert.equal(service.check(undefined), null);
  assert.deepEqual(await service.check('a'), { id: 'a', label: 'A', ...OK });
  assert.deepEqual([runs, (await service.check('a')).state, runs], [1, 'ok', 2], 'and each later question checks again');
});

test('a few run at once, and two who ask for the same part get one answer', async () => {
  const checks = [held(), held(), held()];
  const { service } = installation(
    checks.map((one, at) => part(String(at), one.check)),
    { atOnce: 2 },
  );
  const answers = [service.check('0'), service.check('1'), service.check('2')];
  assert.equal(service.check('0'), answers[0]);
  await settled();
  assert.deepEqual(
    checks.map((one) => one.runs),
    [1, 1, 0],
    'the third waits for its turn',
  );
  checks[1].answer();
  await answers[1];
  await settled();
  assert.deepEqual(
    checks.map((one) => one.runs),
    [1, 1, 1],
    'and does not wait for the first',
  );
  checks[0].answer();
  checks[2].answer();
  assert.deepEqual(
    (await Promise.all(answers)).map((row) => row.id),
    ['0', '1', '2'],
  );
});

test('one that never answers is given up after its time, which does not count its wait for a turn', async () => {
  const { service } = installation([part('hangs', () => new Promise(() => {})), part('quick', () => OK)], { atOnce: 1, limitMs: 40 });
  const [hangs, quick] = await Promise.all([service.check('hangs'), service.check('quick')]);
  assert.equal(hangs.state, 'unknown');
  assert.match(hangs.text, /did not answer in time/);
  assert.equal(quick.state, 'ok');
});

test('one that fails says so without its error, which goes to the log', async () => {
  const { service, warned } = installation([
    part('a', () => {
      throw new Error('/Users/ann/secret');
    }),
  ]);
  const row = await service.check('a');
  assert.deepEqual(row, { id: 'a', label: 'A', state: 'unknown', text: 'It could not be checked. The log says why.' });
  assert.match(String(warned[0][1]), /secret/);
});

test("the version is the last one printed, after what the shell's own files say", () => {
  assert.equal(versionIn('Welcome to fish 3.7.1\n2.1.4 (Claude Code)\n'), '2.1.4');
  assert.equal(versionIn('no version here'), undefined);
  assert.equal(versionIn(null), undefined);
});

test('a program is asked its version; one that fails or is not there has none', { skip: process.platform === 'win32' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-installation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const program = (name, script) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return file;
  };
  assert.deepEqual(await readVersion(program('works', 'echo "tool $1 1.2.3"')), { text: 'tool --version 1.2.3\n', isLate: false });
  assert.deepEqual(await readVersion(program('fails', 'echo 1.2.3; exit 3')), { text: null, isLate: false });
  assert.deepEqual(await readVersion(path.join(dir, 'missing')), { text: null, isLate: false });
  assert.deepEqual(await readVersion(program('hangs', 'exec sleep 30'), 60), { text: null, isLate: true });
});

test('a locator that reads versions itself is given those read before', async () => {
  const read = [];
  const said = (file) => ({ text: { old: '0.1.0', good: '1.0.0' }[file] ?? null, isLate: false });
  const readFake = async (file) => {
    read.push(file);
    return said(file);
  };
  const locate =
    (...files) =>
    (exec) => {
      for (const file of files) {
        try {
          const version = exec(file);
          if (version === '1.0.0') return { file, version };
        } catch {
          /* the next one, as the app's locators do */
        }
      }
      return null;
    };
  assert.deepEqual(await locateAside(locate('broken', 'old', 'good'), readFake), { found: { file: 'good', version: '1.0.0' }, said: ['broken', 'old', 'good'].map(said) });
  assert.deepEqual(read, ['broken', 'old', 'good'], 'each is asked once');
  assert.deepEqual(await locateAside(locate('old'), readFake), { found: null, said: [said('old')] });
  assert.deepEqual(await locateAside(() => null), { found: null, said: [] });
});

test('each system has its own command to install a program, or none', () => {
  assert.equal(commands.installCommand('gh', MAC), 'brew install gh');
  assert.equal(commands.installCommand('gh', WINDOWS), 'winget install --id GitHub.cli');
  assert.equal(commands.installCommand('gh', LINUX), undefined);
  assert.match(commands.installCommand('opencode', WINDOWS), /@opencode\/cli/);
  assert.deepEqual(commands.withInstall(OK, 'glab', LINUX), OK);
  assert.deepEqual(commands.withInstall(OK, 'glab', MAC), { ...OK, command: 'brew install glab' });
});

test("a sign-in names the app's own copy, but never a folder of the user", () => {
  const signIn = (file, computer, isBundled = true) => commands.signInCommand('gh', { path: file, isBundled }, computer);
  assert.equal(signIn('/opt/homebrew/bin/gh', MAC, false), 'gh auth login');
  assert.equal(signIn('/Applications/Axiboard.app/Contents/Resources/bin/gh', MAC), '"/Applications/Axiboard.app/Contents/Resources/bin/gh" auth login');
  assert.equal(signIn('/Users/ann/Applications/Axiboard.app/Contents/Resources/bin/gh', MAC), '"$HOME/Applications/Axiboard.app/Contents/Resources/bin/gh" auth login');
  assert.equal(signIn('C:\\Users\\ann\\AppData\\Local\\Programs\\axiboard\\resources\\bin\\gh.exe', WINDOWS), '& "$HOME\\AppData\\Local\\Programs\\axiboard\\resources\\bin\\gh.exe" auth login');
  assert.equal(signIn('/Users/ann/clients/acme/Axiboard.app/bin/gh', MAC), 'brew install gh\ngh auth login');
  assert.equal(signIn('/home/ann/clients/acme/bin/gh', LINUX), 'gh auth login');
  assert.equal(signIn('/opt/$(rm)/gh', LINUX), 'gh auth login', 'nor a path a shell would read otherwise');
  assert.equal(signIn('/opt/Axiboard/resources/bin/gh', LINUX), '"/opt/Axiboard/resources/bin/gh" auth login');
  assert.equal(signIn('C:\\Program Files\\Axiboard\\resources\\bin\\gh.exe', WINDOWS), '& "C:\\Program Files\\Axiboard\\resources\\bin\\gh.exe" auth login');
  for (const file of ['/Volumes/acme/Axiboard.app/Contents/Resources/bin/gh', '/Applications/acme/Axiboard.app/Contents/Resources/bin/gh', '/Users/bob/Axiboard.app/bin/gh']) {
    assert.equal(signIn(file, MAC), 'brew install gh\ngh auth login', `${file} is not where apps go`);
  }
  assert.equal(signIn('/tmp/.mount_Axiboa/resources/bin/gh', LINUX), 'gh auth login');
  assert.equal(signIn('D:\\acme\\resources\\bin\\gh.exe', WINDOWS), 'winget install --id GitHub.cli\ngh auth login');
});

test('the commands for the data folder, the port and the PATH', () => {
  assert.equal(commands.dataFolderInShell('/Users/ann/.axiboard', MAC), '"$HOME/.axiboard"');
  assert.equal(commands.dataFolderInShell('C:\\Users\\ann\\.axiboard-test', WINDOWS), '"$HOME\\.axiboard-test"');
  assert.equal(commands.dataFolderInShell('/Volumes/acme/data', MAC), '"${AXIBOARD_DATA_DIR:?}"');
  assert.equal(commands.dataFolderInShell('D:\\acme', WINDOWS), '"$env:AXIBOARD_DATA_DIR"');
  assert.equal(commands.writableCommand('"d"', LINUX), 'chmod u+rwx "d"');
  assert.match(commands.writableCommand('"d"', WINDOWS), /^icacls "d" \/grant "\$\{env:USERNAME}:/);
  assert.equal(commands.roomCommand('"d"', MAC), 'du -sh "d"/* | sort -h');
  assert.equal(commands.roomCommand('"d"', WINDOWS), undefined);
  assert.deepEqual(
    [MAC, LINUX, WINDOWS].map((computer) => commands.portCommand(47200, computer)),
    ['lsof -nP -iTCP:47200 -sTCP:LISTEN', "ss -ltnp 'sport = :47200'", 'netstat -ano | findstr :47200'],
  );
});

test('a folder is put at the end of PATH, in the file the shell reads, and only one that holds programs alone', () => {
  const pathIn = (dir, shell, computer, files = []) => commands.pathCommand(dir, shell, computer, (file) => files.includes(path.posix.basename(file)));
  const LINE = 'echo \'export PATH="$PATH:$HOME/.local/bin"\' >> ';
  assert.equal(pathIn('/Users/ann/.local/bin', '/bin/zsh', MAC), `${LINE}"\${ZDOTDIR:-$HOME}/.zshrc"`);
  assert.equal(pathIn('/home/ann/.local/bin', '/bin/bash', LINUX), `${LINE}~/.bashrc`);
  const inBash = (files) => pathIn('/Users/ann/.local/bin', '/bin/bash', MAC, files);
  assert.equal(inBash([]), `${LINE}~/.bash_profile`);
  assert.equal(inBash(['.profile']), `${LINE}~/.profile`, 'a new .bash_profile would hide it');
  assert.equal(inBash(['.profile', '.bash_login']), `${LINE}~/.bash_login`);
  assert.equal(inBash(['.profile', '.bash_profile']), `${LINE}~/.bash_profile`);
  for (const dir of ['.nvm/versions/node/v22.1.0/bin', '.volta/bin', '.asdf/shims', '.local/share/mise/shims', '.local/share/fnm/aliases/default/bin', 'clients/bin']) {
    assert.equal(pathIn(`/Users/ann/${dir}`, '/bin/zsh', MAC), undefined, dir);
  }
  for (const [dir, shell, computer] of [
    ['/Users/ann/.local/bin', '/usr/bin/fish', MAC],
    ['/opt/tool/bin', '/bin/zsh', MAC],
    ['C:\\Users\\ann\\.local\\bin', 'zsh', WINDOWS],
  ]) {
    assert.equal(pathIn(dir, shell, computer), undefined, `${dir} with ${shell}`);
  }
});

test('the words: a copy, a state and all of it at a glance', () => {
  assert.equal(copyText({ version: '2.94.0', source: 'app' }), '2.94.0, comes with Axiboard');
  assert.equal(copyText({ source: 'installed' }), 'installed on the computer');
  assert.equal(copyText({}), '');
  assert.equal(copyText({ version: '1.0.0', source: 'moon' }), '1.0.0', 'one a newer computer sends');
  assert.deepEqual(['ok', 'fix', 'unknown', 'optional', 'unavailable', 'later'].map(stateLabel), ['In order', 'Needs attention', 'Not known', 'Optional', 'Not on this computer', 'later']);
  const rows = [
    { id: 'a', label: 'A', ...OK },
    { id: 'b', label: 'B', state: 'fix', text: '' },
    { id: 'c', label: 'C', state: 'fix', text: '' },
  ];
  assert.equal(installationSummary([], 3), 'Checking… 0 of 3.');
  assert.equal(installationSummary(rows.slice(0, 2), 3), 'Checking… 2 of 3. 1 thing needs attention: B.');
  assert.equal(installationSummary(rows, 3), '2 things need attention: B, C.');
  assert.equal(installationSummary(rows.slice(0, 1), 1), 'Everything is in order.');
  const unknown = { id: 'd', label: 'D', state: 'unknown', text: '' };
  assert.equal(installationSummary([rows[0], unknown], 2), 'No problem found. Not known: D.');
  assert.equal(installationSummary([...rows, unknown], 4), '2 things need attention: B, C. Not known: D.');
  assert.equal(installationSummary([unknown], 2), 'Checking… 1 of 2.');
});

test('a row says whether it is being checked, and the summary counts what is not', () => {
  const { notChecked, partStateText, summaryOfParts } = require(paths.file('shared/src/installation'));
  const row = { id: 'a', label: 'A', state: 'ok', text: 'Fine.' };
  assert.equal(partStateText(row, true), 'Checking…');
  assert.equal(partStateText(row, false), 'In order');
  assert.equal(partStateText(undefined, false), 'Not checked');
  assert.equal(summaryOfParts([{ row, isWaiting: false }]), 'Everything is in order.');
  assert.equal(
    summaryOfParts([
      { row, isWaiting: true },
      { row: undefined, isWaiting: false },
    ]),
    'Checking… 0 of 2.',
  );
  assert.equal(notChecked('Timed out.'), 'Not everything could be checked. Timed out.');
});
