// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the check of the installation says of each part (src/main/installation/agents.ts, hosting.ts, programs.ts,
// places.ts): in order, to be put right, optional, or not for this computer, with the command to copy; and that no
// answer has a token, an account, an address or a folder of the user, however the programs answer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { installationParts } = require(paths.file('src/main/installation/parts'));

const GB = 1024 ** 3;
const HOME = '/Users/ottavia';
const SECRETS = ['ottavia', 'gho_secret', '100.64.0.1', 'acme'];
const ran = (stdout, code = 0, more = {}) => ({ code, stdout, stderr: '', timedOut: false, cancelled: false, ...more });
const VERSIONS = { claude: '2.1.4 (Claude Code)', codex: 'codex-cli 0.177.4', opencode: '2.6.7' };
const GH_SIGNED_IN = 'github.com\n  ✓ Logged in to github.com account ottavia (keyring)\n  - Token: gho_secret\n';

/** A locator as the app's: it runs `file` for its version, goes on when that fails, and answers `found` when it does not. */
const locator = (file, found) => (exec) => {
  try {
    exec(file);
    return found;
  } catch {
    return null;
  }
};

/** A computer where all is in order; `changes` are what a test makes different. */
function computerWith(changes = {}) {
  return {
    computer: { platform: 'darwin', arch: 'arm64', home: HOME },
    exists: () => false,
    shell: () => ({ path: '/bin/zsh', isWsl: false }),
    run: async ({ cli }) => ran(VERSIONS[cli]),
    env: {},
    isCliEnabled: () => true,
    find: () => null,
    codexAuthMode: () => 'chatgpt',
    locateGh: () => ({ path: '/opt/homebrew/bin/gh', source: 'installed' }),
    runGh: async ([first]) => (first === 'auth' ? ran(GH_SIGNED_IN) : ran('gh version 2.94.0 (2026-11-01)')),
    locateGlab: () => ({ path: `${HOME}/clients/acme/bin/glab`, source: 'bundled' }),
    runGlab: async () => ran('glab 1.80.1 (abc)'),
    glabHosts: async () => ({ ok: true, glab: null, hosts: [{ host: 'git.acme.example', signedIn: true, tokenSource: 'keyring', error: null }] }),
    read: async (file) => ({ text: { cbm: 'codebase-memory-mcp 0.13.0', hc: 'herdr-core 0.1.23', mq: 'git-mq 0.4.0' }[file] ?? null, isLate: false }),
    locateCbm: locator('cbm', { version: '0.13.0', ok: true }),
    locateHc: locator('hc', { version: '0.1.23', source: 'bundled' }),
    engine: () => ({ isWanted: true, isRunning: true, hasFailed: false }),
    locateGitMq: () => 'mq',
    bundledGitMq: () => 'mq',
    gitMqInstall: 'cargo install git-mq',
    hasSpeechLibrary: () => true,
    speechAtRest: () => ({ engines: [{ id: 'one', name: 'One', state: 'ready', totalBytes: 1e9, error: null }], used: 'one' }),
    freeSpeechBytes: () => 50 * GB,
    choices: () => ({ engine: 'one', isAlwaysListening: false, model: 'qwen3.5:4b', isModelChosen: false }),
    microphoneAccess: () => 'granted',
    ollama: { running: async () => ({ version: '0.31.2', models: [] }), abilitiesOf: async () => ({ callsTools: true }) },
    screen: { turnedOn: () => ({ looks: true, acts: true }), isThere: () => true, isForThisMac: () => true, isWhole: async () => true },
    phoneAccess: () => ({ enabled: true, running: true, port: 47200, paired: 2 }),
    dataDir: os.tmpdir(),
    freeBytesOf: () => 50 * GB,
    ...changes,
  };
}

const partOf = (id, changes) => installationParts(computerWith(changes)).find((part) => part.id === id);
/** What a part says; whatever it says, none of the secrets is in it. */
async function check(id, changes) {
  const answer = await partOf(id, changes).check();
  for (const secret of SECRETS) assert.ok(!JSON.stringify(answer).includes(secret), `${id} tells ${secret}: ${JSON.stringify(answer)}`);
  return answer;
}
const on = (platform, arch = 'x64') => ({ computer: { platform, arch, home: platform === 'win32' ? 'C:\\Users\\ottavia' : HOME } });

test('a computer where all is in order says so of every part, with nothing to copy', async () => {
  const ids = installationParts(computerWith()).map((part) => part.id);
  assert.deepEqual(ids, ['claude', 'codex', 'opencode', 'gh', 'glab', 'cbm', 'herdr-core', 'git-mq', 'dictation', 'microphone', 'ollama', 'screen', 'phone-access', 'data-folder']);
  const answers = await Promise.all(ids.map((id) => check(id)));
  // Only the program that sees the screen can tell what macOS lets it do, and nothing is started to ask it.
  assert.deepEqual(
    answers.map(({ state, command }) => [state, command]),
    ids.map((id) => [id === 'screen' ? 'unknown' : 'ok', undefined]),
  );
  assert.deepEqual(
    answers.map(({ version }) => version),
    ['2.1.4', '0.177.4', '2.6.7', '2.94.0', '1.80.1', '0.13.0', '0.1.23', '0.4.0', undefined, undefined, '0.31.2', undefined, undefined, undefined],
  );
  assert.deepEqual(
    answers.map(({ source }) => source),
    [undefined, undefined, undefined, 'installed', 'app', 'installed', 'app', 'app', undefined, undefined, 'installed', 'app', undefined, undefined],
  );
});

test('Axiboard Server lists no part of what it does not have: dictation, the microphone, voice commands and the screen', () => {
  const ids = installationParts(computerWith({ isServer: true })).map((part) => part.id);
  assert.deepEqual(ids, ['claude', 'codex', 'opencode', 'gh', 'glab', 'cbm', 'herdr-core', 'git-mq', 'phone-access', 'data-folder']);
});

test("an agent's program is only asked its version, as a session names it to the shell it starts in", async () => {
  const specs = [];
  const shell = () => ({ path: '/bin/bash', args: ['--rcfile'], isWsl: false });
  await check('claude', {
    shell,
    env: { LANG: 'C' },
    run: async (spec) => {
      specs.push(spec);
      return ran('2.1.4');
    },
  });
  assert.equal(specs.length, 1);
  const { typed, cwd, env, launch, timeoutMs } = specs[0];
  assert.deepEqual({ typed, cwd, env, launch }, { typed: 'claude --version', cwd: HOME, env: { LANG: 'C' }, launch: { shell: '/bin/bash', extraArgs: ['--rcfile'] } });
  assert.ok(timeoutMs > 0);
});

test("an agent's program that is turned off is no problem, and is not run", async () => {
  const run = () => {
    throw new Error('it was run');
  };
  assert.deepEqual(await check('codex', { run, isCliEnabled: (cli) => cli !== 'codex' }), { state: 'optional', text: 'Turned off under CLI Agents.' });
  assert.equal((await check('claude', { run, shell: () => ({ path: 'wsl.exe', args: [], isWsl: true }) })).state, 'unknown');
});

/** What `claude` says when the shell ends with `code`. */
const failing = (code, changes = {}, more = {}) => check('claude', { run: async () => ran('', code, more), ...changes });
const inShell = (file) => ({ shell: () => ({ path: file, isWsl: false }) });

test("an agent's program the shell does not find: not there, or in a folder it does not look in", async () => {
  const missing = await failing(127);
  assert.equal(missing.state, 'fix');
  assert.match(missing.text, /^Not found\..*turn it off/);
  assert.match(missing.command, /claude\.ai\/install\.sh/);
  const elsewhere = await failing(127, { find: () => `${HOME}/.local/bin/claude` });
  assert.equal(elsewhere.state, 'fix');
  assert.match(elsewhere.text, /on this computer, but your shell does not find it/);
  assert.match(elsewhere.command, /PATH="\$PATH:\$HOME\/\.local\/bin"/);
  for (const dir of [`${HOME}/acme/bin`, `${HOME}/.nvm/versions/node/v22.1.0/bin`]) {
    assert.match((await failing(127, { find: () => `${dir}/claude` })).command, /install\.sh/, `${dir} is not put in PATH`);
  }
});

test("an agent's program that fails, in a shell that says when it finds none and in one that does not", async () => {
  const broken = await failing(1);
  assert.equal(broken.state, 'fix');
  assert.match(broken.text, /^Your shell finds it, but it does not start/);
  assert.match((await failing(127, { ...on('win32'), ...inShell('C:\\Program Files\\Git\\bin\\bash.exe') })).text, /^Not found/);
  for (const shell of ['C:\\Windows\\System32\\cmd.exe', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'powershell.exe', '/opt/homebrew/bin/nu']) {
    const silent = await failing(1, inShell(shell));
    assert.equal(silent.state, 'fix');
    assert.match(silent.text, /^Your shell did not start it/, shell);
    assert.match((await failing(1, { ...inShell(shell), find: () => `${HOME}/.local/bin/claude` })).text, /^It is on this computer, but your shell did not start it/, shell);
  }
});

test("what cannot be told of an agent's program is not called a problem", async () => {
  const late = await failing(-1, {}, { timedOut: true });
  assert.match(late.text, /within 10 seconds/);
  const stopped = await failing(-1);
  assert.match(stopped.text, /shell stopped/);
  const wordless = await check('claude', { run: async () => ran('hello') });
  assert.match(wordless.text, /starts.*did not say its version/);
  assert.deepEqual(
    [late, stopped, wordless].map(({ state, command }) => [state, command]),
    Array(3).fill(['unknown', undefined]),
  );
});

test('Codex without a sign-in in its own file is in order: it may be signed in in another way', async () => {
  const { state, text, command } = await check('codex', { codexAuthMode: () => null });
  assert.deepEqual([state, command], ['ok', undefined]);
  assert.match(text, /signed in cannot be seen from here/);
});

test('OpenCode: the first one is not read, and one before 2.4.1 has no tools of Axiboard', async () => {
  const opencode = (version) => check('opencode', { run: async () => ran(version) });
  const first = await opencode('1.14.3');
  assert.deepEqual([first.state, first.version], ['fix', '1.14.3']);
  assert.match(first.text, /OpenCode 2/);
  assert.match(first.command, /opencode\.ai\/install/);
  for (const version of ['2.0.0', '2.4.0']) {
    const early = await opencode(version);
    assert.deepEqual([early.state, early.command], ['ok', undefined]);
    assert.match(early.text, /tools.*2\.4\.1/, version);
  }
  for (const version of ['2.4.1', '2.10.0', '3.0.0']) assert.equal((await opencode(version)).text, 'Sessions can start with it.', version);
});

test('gh: missing, silent, broken, and how it is signed in', async () => {
  const gh = (auth, version = ran('gh version 2.94.0')) => ({ runGh: async ([first]) => (first === 'auth' ? auth : version) });
  assert.deepEqual(await check('gh', { locateGh: () => null }), { state: 'optional', text: 'Not installed. Pull requests, issues, Actions and the software factory need it.', command: 'brew install gh' });
  const late = await check('gh', {
    runGh: async () => {
      throw new Error('gh did not answer within 10 s');
    },
  });
  assert.deepEqual([late.state, late.command], ['unknown', undefined]);
  assert.match(late.text, /within 10 seconds/);
  const barred = await check('gh', {
    runGh: async () => {
      throw new Error('spawn EACCES');
    },
  });
  assert.equal(barred.state, 'fix');
  assert.match(barred.text, /does not start/);
  assert.match((await check('gh', gh(ran(''), ran('', 1)))).text, /does not start/);
  assert.match((await check('gh', gh(ran(''), ran('?')))).text, /does not start/);
  const never = await check('gh', gh(ran('', 1, { stderr: 'You are not logged into any GitHub hosts. To log in, run: gh auth login' })));
  assert.deepEqual([never.state, never.command, never.version], ['fix', 'gh auth login', '2.94.0']);
  assert.match(never.text, /^Not signed in\./);
  const refused = await check('gh', gh(ran('', 1, { stderr: 'X Failed to log in to github.com account ottavia (keyring)\n- The token in keyring is invalid.' })));
  assert.deepEqual([refused.state, refused.command], ['fix', 'gh auth login']);
  assert.match(refused.text, /does not work/);
  assert.equal((await check('gh', gh(ran(GH_SIGNED_IN, 1, { stderr: 'X Failed to log in to git.acme.example' })))).state, 'ok', 'one account that works is enough');
  const silent = await check('gh', { runGh: ([first]) => (first === 'auth' ? Promise.reject(new Error('gh did not answer within 10 s')) : Promise.resolve(ran('gh version 2.94.0'))) });
  const offline = await check('gh', gh(ran('', 1, { stderr: 'X Timeout trying to log in to github.com account ottavia (keyring)' })));
  for (const one of [silent, offline]) {
    assert.deepEqual([one.state, one.version, one.command], ['unknown', '2.94.0', undefined]);
    assert.match(one.text, /could not be checked/);
  }
});

test('glab: a sign-in is for who has projects on GitLab, and one that is over is a problem', async () => {
  const hosts = (...list) => ({ glabHosts: async () => ({ ok: true, glab: null, hosts: list }) });
  assert.equal((await check('glab', { locateGlab: () => null })).state, 'optional');
  const never = await check('glab', hosts({ host: 'gitlab.com', signedIn: false, tokenSource: null, error: null }));
  assert.deepEqual([never.state, never.command], ['optional', 'brew install glab\nglab auth login'], "the app's own copy is in a folder of the user here");
  assert.equal((await check('glab', hosts({ host: 'gitlab.com', signedIn: false, tokenSource: 'keyring', error: '401' }))).state, 'fix');
  assert.equal((await check('glab', hosts({ host: 'gitlab.com', signedIn: false, tokenSource: 'keyring', error: null }))).state, 'fix', 'nor one glab gives no reason for');
  assert.equal((await check('glab', hosts({ host: 'git.acme.example', signedIn: false, tokenSource: 'keyring', error: 'dial tcp: lookup git.acme.example: no such host' }))).state, 'unknown');
  const limits = [];
  assert.equal(
    (
      await check('glab', {
        glabHosts: async ({ timeoutMs }) => {
          limits.push(timeoutMs);
          return { error: 'no', code: 'glab-failed' };
        },
      })
    ).state,
    'unknown',
  );
  assert.deepEqual(limits, [10_000], 'it ends before the check does');
});

test('codebase-memory-mcp: missing, too old, broken', async () => {
  const missing = await check('cbm', { locateCbm: () => null });
  assert.equal(missing.state, 'optional');
  assert.match(missing.command, /install\.sh/);
  const old = await check('cbm', { locateCbm: locator('cbm', { version: '0.9.0', ok: false }) });
  assert.deepEqual([old.state, old.version, old.command], ['fix', '0.9.0', missing.command], 'its own update command only names the installer');
  assert.match((await check('cbm', { locateCbm: locator('gone', null) })).text, /does not start/);
});

/** Every program of the test takes too long to say its version. */
const LATE = { read: async () => ({ text: null, isLate: true }) };

test('a program that is late with its version is not called broken', async () => {
  for (const id of ['cbm', 'herdr-core', 'git-mq']) {
    const { state, text, command } = await check(id, { ...LATE, engine: () => ({ isWanted: true, isRunning: false, hasFailed: false }) });
    assert.deepEqual([state, command], ['unknown', undefined], id);
    assert.match(text, /within 10 seconds/, id);
  }
  assert.deepEqual(await check('herdr-core', LATE), { state: 'ok', text: 'Sessions keep running when Axiboard quits.' }, 'the sessions are in it: that is known');
});

test('herdr-core: whether the sessions are in it, and why they are not', async () => {
  const engine = (now) => ({ engine: () => ({ isWanted: true, isRunning: false, hasFailed: false, ...now }) });
  assert.equal((await check('herdr-core', on('win32', 'arm64'))).state, 'unavailable');
  assert.equal(
    (
      await check('herdr-core', {
        ...engine({ isWanted: false }),
        locateHc: () => {
          throw new Error('it was looked for');
        },
      })
    ).state,
    'optional',
  );
  assert.match((await check('herdr-core', engine({ hasFailed: true }))).text, /did not start.*log/);
  const waiting = await check('herdr-core', { ...engine({}), locateHc: locator('hc', { version: '0.1.23', source: 'installed' }) });
  assert.deepEqual([waiting.state, waiting.source], ['fix', 'installed']);
  assert.match(waiting.text, /Restart Axiboard/);
  assert.match((await check('herdr-core', { ...engine({}), locateHc: locator('hc', null) })).text, /^Too old/);
  assert.match((await check('herdr-core', { ...engine({}), locateHc: locator('gone', null) })).text, /does not start/);
  const missing = await check('herdr-core', { ...engine({}), locateHc: () => null });
  assert.match(missing.text, /^Not found/);
  assert.match(missing.command, /herdr\.dev/);
});

test('git-mq: not on Windows, and optional elsewhere', async () => {
  assert.equal((await check('git-mq', on('win32'))).state, 'unavailable');
  assert.deepEqual((await check('git-mq', { locateGitMq: () => null })).command, 'cargo install git-mq');
  assert.deepEqual(
    [await check('git-mq', { locateGitMq: () => 'gone' })].map(({ state, source }) => [state, source]),
    [['fix', 'installed']],
  );
  assert.equal((await check('git-mq', { bundledGitMq: () => null })).source, 'installed');
  const own = await check('git-mq', { locateGitMq: () => 'gone', bundledGitMq: () => 'gone' });
  assert.deepEqual([own.state, own.source, own.command], ['fix', 'app', undefined], 'the app runs its own copy first, whatever else is installed');
  assert.match(own.text, /Installing Axiboard again/);
});

test("the access from the phone: off, on another program's port, or not listening", async () => {
  const access = (now) => ({ phoneAccess: () => ({ enabled: true, running: false, port: 47200, paired: 0, ...now }) });
  assert.equal((await check('phone-access', access({ enabled: false }))).state, 'optional');
  const taken = await check('phone-access', access({ error: 'Port 47200 is already in use' }));
  assert.deepEqual([taken.state, taken.command], ['fix', 'lsof -nP -iTCP:47200 -sTCP:LISTEN']);
  const other = await check('phone-access', access({ error: 'listen EADDRNOTAVAIL: 100.64.0.1:47200' }));
  assert.deepEqual([other.state, other.command], ['fix', undefined]);
  assert.equal((await check('phone-access', access({ error: null }))).state, 'fix');
});

test('the data folder: whether it can be written in, and the room on its disk', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-installation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.match((await check('data-folder', { dataDir: dir })).text, /Free on its disk: 50\.0 GB/);
  assert.deepEqual(fs.readdirSync(dir), [], 'the file it tried with is gone');
  const low = await check('data-folder', { dataDir: dir, freeBytesOf: () => 512 * 1024 ** 2 });
  assert.equal(low.state, 'fix');
  assert.match(low.text, /512 MB left/);
  assert.match(low.command, /^du -sh "\$\{AXIBOARD_DATA_DIR:\?}"/);
  assert.equal((await check('data-folder', { ...on('win32'), dataDir: dir, freeBytesOf: () => 0 })).command, undefined);
  const closed = await check('data-folder', { dataDir: path.join(dir, 'gone') });
  assert.equal(closed.state, 'fix');
  assert.match(closed.command, /^chmod u\+rwx /);
});
