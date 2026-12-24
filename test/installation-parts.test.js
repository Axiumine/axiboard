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
  try { exec(file); return found; } catch { return null; }
};

/** A computer where all is in order; `changes` are what a test makes different. */
function computerWith(changes = {}) {
  return {
    computer: { platform: 'darwin', arch: 'arm64', home: HOME },
    shell: () => ({ path: '/bin/zsh', isWsl: false }),
    run: async ({ binary }) => ran(VERSIONS[binary]),
    env: {},
    isCliEnabled: () => true,
    find: () => null,
    codexAuthMode: () => 'chatgpt',
    locateGh: () => ({ path: '/opt/homebrew/bin/gh', source: 'installed' }),
    runGh: async ([first]) => (first === 'auth' ? ran(GH_SIGNED_IN) : ran('gh version 2.94.0 (2026-11-01)')),
    locateGlab: () => ({ path: `${HOME}/clients/acme/bin/glab`, source: 'bundled' }),
    runGlab: async () => ran('glab 1.80.1 (abc)'),
    glabHosts: async () => ({ ok: true, glab: null, hosts: [{ host: 'git.acme.example', signedIn: true, tokenSource: 'keyring', error: null }] }),
    read: async file => ({ cbm: 'codebase-memory-mcp 0.13.0', hc: 'herdr-core 0.1.23', mq: 'git-mq 0.4.0' })[file] ?? null,
    locateCbm: locator('cbm', { version: '0.13.0', ok: true }),
    locateHc: locator('hc', { version: '0.1.23', source: 'bundled' }),
    engine: () => ({ isWanted: true, isRunning: true, hasFailed: false }),
    locateGitMq: () => ({ path: 'mq', isBundled: true }),
    gitMqInstall: 'cargo install git-mq',
    phoneAccess: () => ({ enabled: true, running: true, port: 47200, paired: 2 }),
    dataDir: os.tmpdir(),
    freeBytesOf: () => 50 * GB,
    ...changes,
  };
}

const partOf = (id, changes) => installationParts(computerWith(changes)).find(part => part.id === id);
/** What a part says; whatever it says, none of the secrets is in it. */
async function check(id, changes) {
  const answer = await partOf(id, changes).check();
  for (const secret of SECRETS) assert.ok(!JSON.stringify(answer).includes(secret), `${id} tells ${secret}: ${JSON.stringify(answer)}`);
  return answer;
}
const on = (platform, arch = 'x64') => ({ computer: { platform, arch, home: platform === 'win32' ? 'C:\\Users\\ottavia' : HOME } });

test('a computer where all is in order says so of every part, with nothing to copy', async () => {
  const ids = installationParts(computerWith()).map(part => part.id);
  assert.deepEqual(ids, ['claude', 'codex', 'opencode', 'gh', 'glab', 'cbm', 'herdr-core', 'git-mq', 'phone-access', 'data-folder']);
  const answers = await Promise.all(ids.map(id => check(id)));
  assert.deepEqual(answers.map(({ state, command }) => [state, command]), ids.map(() => ['ok', undefined]));
  assert.deepEqual(answers.map(({ version }) => version), ['2.1.4', '0.177.4', '2.6.7', '2.94.0', '1.80.1', '0.13.0', '0.1.23', '0.4.0', undefined, undefined]);
  assert.deepEqual(answers.map(({ source }) => source), [undefined, undefined, undefined, 'installed', 'app', 'installed', 'app', 'app', undefined, undefined]);
});

test('an agent\'s program is only asked its version, from the shell a session starts in', async () => {
  const specs = [];
  const shell = () => ({ path: '/bin/bash', args: ['--rcfile'], isWsl: false });
  await check('claude', { shell, env: { LANG: 'C' }, run: async (spec) => { specs.push(spec); return ran('2.1.4'); } });
  assert.equal(specs.length, 1);
  const { binary, args, cwd, env, launch, timeoutMs } = specs[0];
  assert.deepEqual({ binary, args, cwd, env, launch }, { binary: 'claude', args: ['--version'], cwd: HOME, env: { LANG: 'C' }, launch: { shell: '/bin/bash', extraArgs: ['--rcfile'] } });
  assert.ok(timeoutMs > 0);
});

test('an agent\'s program that is turned off is no problem, and is not run', async () => {
  const run = () => { throw new Error('it was run'); };
  assert.deepEqual(await check('codex', { run, isCliEnabled: cli => cli !== 'codex' }), { state: 'optional', text: 'Turned off under CLI Agents.' });
  assert.equal((await check('claude', { run, shell: () => ({ path: 'wsl.exe', args: [], isWsl: true }) })).state, 'unavailable');
});

test('why an agent\'s program does not start', async () => {
  const failing = (code, more) => ({ run: async () => ran('', code, more) });
  const missing = await check('claude', failing(127));
  assert.match(missing.text, /^Not installed\..*turn it off/);
  assert.match(missing.command, /claude\.ai\/install\.sh/);
  const elsewhere = await check('claude', { ...failing(127), find: () => `${HOME}/.local/bin/claude` });
  assert.match(elsewhere.text, /folder your shell does not look in/);
  assert.match(elsewhere.command, /\$HOME\/\.local\/bin/);
  assert.match((await check('claude', { ...failing(127), find: () => `${HOME}/acme/bin/claude` })).command, /install\.sh/, 'a folder of the user is not named');
  const broken = await check('claude', failing(1));
  assert.match(broken.text, /does not start/);
  assert.match((await check('claude', { run: async () => ran('hello') })).text, /does not start/, 'nor does one that says no version');
  assert.match((await check('claude', { ...on('win32'), ...failing(1) })).text, /^Not installed/, 'the shells of Windows have no code for it');
  assert.match((await check('claude', { ...on('win32'), ...failing(1), find: () => 'C:\\Users\\ottavia\\claude.cmd' })).text, /does not start/);
  const late = await check('claude', failing(-1, { timedOut: true }));
  assert.match(late.text, /within 10 seconds/);
  assert.deepEqual([missing, elsewhere, broken, late].map(({ state }) => state), ['fix', 'fix', 'fix', 'fix']);
});

test('Codex without a sign-in', async () => {
  assert.deepEqual(await check('codex', { codexAuthMode: () => null }), { state: 'fix', version: '0.177.4', text: 'Not signed in.', command: 'codex login' });
});

test('gh: missing, silent, broken, and how it is signed in', async () => {
  const gh = (auth, version = ran('gh version 2.94.0')) => ({ runGh: async ([first]) => (first === 'auth' ? auth : version) });
  assert.deepEqual(await check('gh', { locateGh: () => null }), { state: 'optional', text: 'Not installed. Pull requests, issues, Actions and the software factory need it.', command: 'brew install gh' });
  assert.match((await check('gh', { runGh: async () => { throw new Error('gh did not answer'); } })).text, /within 10 seconds/);
  assert.match((await check('gh', gh(ran(''), ran('', 1)))).text, /does not start/);
  assert.match((await check('gh', gh(ran(''), ran('?')))).text, /does not start/);
  const never = await check('gh', gh(ran('', 1, { stderr: 'You are not logged into any GitHub hosts. To log in, run: gh auth login' })));
  assert.deepEqual([never.state, never.command, never.version], ['fix', 'gh auth login', '2.94.0']);
  assert.match(never.text, /^Not signed in\./);
  const refused = await check('gh', gh(ran('', 1, { stderr: 'X Failed to log in to github.com account ottavia (keyring)\n- The token in keyring is invalid.' })));
  assert.deepEqual([refused.state, refused.command], ['fix', 'gh auth login']);
  assert.match(refused.text, /does not work/);
  assert.equal((await check('gh', gh(ran(GH_SIGNED_IN, 1, { stderr: 'X Failed to log in to git.acme.example' })))).state, 'ok', 'one account that works is enough');
  const silent = await check('gh', { runGh: ([first]) => (first === 'auth' ? Promise.reject(new Error('gh did not answer')) : Promise.resolve(ran('gh version 2.94.0'))) });
  assert.match(silent.text, /does not work/);
});

test('glab: a sign-in is for who has projects on GitLab, and one that is over is a problem', async () => {
  const hosts = (...list) => ({ glabHosts: async () => ({ ok: true, glab: null, hosts: list }) });
  assert.equal((await check('glab', { locateGlab: () => null })).state, 'optional');
  const never = await check('glab', hosts({ host: 'gitlab.com', signedIn: false, tokenSource: null, error: null }));
  assert.deepEqual([never.state, never.command], ['optional', 'brew install glab\nglab auth login'], 'the app\'s own copy is in a folder of the user here');
  assert.equal((await check('glab', hosts({ host: 'gitlab.com', signedIn: false, tokenSource: 'keyring', error: '401' }))).state, 'fix');
  assert.equal((await check('glab', { glabHosts: async () => ({ error: 'no', code: 'glab-failed' }) })).state, 'fix');
});

test('codebase-memory-mcp: missing, too old, broken', async () => {
  const missing = await check('cbm', { locateCbm: () => null });
  assert.equal(missing.state, 'optional');
  assert.match(missing.command, /install\.sh/);
  const old = await check('cbm', { locateCbm: locator('cbm', { version: '0.9.0', ok: false }) });
  assert.deepEqual([old.state, old.version, old.command], ['fix', '0.9.0', 'codebase-memory-mcp update']);
  assert.match((await check('cbm', { locateCbm: locator('gone', null) })).text, /does not start/);
});

test('herdr-core: whether the sessions are in it, and why they are not', async () => {
  const engine = (now) => ({ engine: () => ({ isWanted: true, isRunning: false, hasFailed: false, ...now }) });
  assert.equal((await check('herdr-core', on('win32', 'arm64'))).state, 'unavailable');
  assert.equal((await check('herdr-core', { ...engine({ isWanted: false }), locateHc: () => { throw new Error('it was looked for'); } })).state, 'optional');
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
  assert.deepEqual([(await check('git-mq', { locateGitMq: () => ({ path: 'gone', isBundled: false }) }))].map(({ state, source }) => [state, source]), [['fix', 'installed']]);
  assert.equal((await check('git-mq', { locateGitMq: () => ({ path: 'mq', isBundled: false }) })).source, 'installed');
});

test('the access from the phone: off, on another program\'s port, or not listening', async () => {
  const access = now => ({ phoneAccess: () => ({ enabled: true, running: false, port: 47200, paired: 0, ...now }) });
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
  assert.match(low.command, /^du -sh "\$\{AXIBOARD_DATA_DIR:\?\}"/);
  assert.equal((await check('data-folder', { ...on('win32'), dataDir: dir, freeBytesOf: () => 0 })).command, undefined);
  const closed = await check('data-folder', { dataDir: path.join(dir, 'gone') });
  assert.equal(closed.state, 'fix');
  assert.match(closed.command, /^chmod u\+rwx /);
});
