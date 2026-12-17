// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a CLI run out of sight for a session starts (src/main/app/cli-run-context.ts),
// for the prompt improver and the installs in the background: the session's
// folder, its project's environment, its shell and its Claude account.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const paths = require('../testing/paths');

const { createCliRunContext } = require(paths.file('src/main/app/cli-run-context'));

function setup(changes = {}) {
  const warnings = [];
  const asked = [];
  const deps = {
    activeSessions: new Map([['tmp', { realSessionId: 'real' }], ['shell', {}]]),
    claudeAccounts: { ids: () => ['main'], has: id => id === 'work', configDir: id => `/accounts/${id}` },
    claudeAccountPrefix: (shell, dir) => `${shell}:${dir} `,
    cleanPtyEnv: { PATH: '/bin' },
    commandCatalog: { forSession: () => ({ version: { session: '2.1.0', installed: '2.0.0' }, entries: [{ id: 'one' }] }) },
    commandCatalogContext: (id, hint) => ({ runtime: hint || 'claude', isPlainTerminal: id === 'shell', projectPath: id === 'nowhere' ? null : '/work/shop' }),
    effectiveShellProfileId: folder => `profile of ${folder}`,
    getCachedSession: id => (id === 'real' ? { runtime: 'codex' } : null),
    getMeta: id => (id === 'real' ? { projectId: 'p1' } : null),
    isTokenVar: name => name === 'AXIBOARD_MCP_TOKEN',
    isWslShell: shell => shell.includes('wsl'),
    log: { warn: (...args) => warnings.push(args.join(' ')) },
    ownedSession: () => null,
    projects: {
      envFilesFor: async (id, folder) => [`${id}:${folder}/local.sh`],
      launchContext: () => ({ addDirs: ['/work/lib'], env: { SHOP: '1', AXIBOARD_MCP_TOKEN: 'secret' } }),
      claudeAccountOf: () => 'work',
    },
    transcripts: { recent: async (row, messages) => { asked.push([row, messages]); return { entries: ['turn'], complete: false }; } },
    resolveShell: id => ({ path: id === 'auto' ? '/bin/auto' : '/bin/zsh', args: ['-x'] }),
    ...changes,
  };
  return { contextOf: createCliRunContext(() => deps), warnings, asked, deps };
}

test("a project's session: its folder, files, variables, shell and commands", async () => {
  const { contextOf, asked } = setup();
  const { readEntries, ...context } = await contextOf('tmp', 'codex');
  assert.deepEqual(context, {
    runtime: 'codex', isPlainTerminal: false, projectPath: '/work/shop', project: 'shop', version: '2.1.0', entries: [{ id: 'one' }],
    launch: { shell: '/bin/zsh', extraArgs: ['-x'], envFiles: ['p1:/work/shop/local.sh'], accountPrefix: '' },
    env: { PATH: '/bin', SHOP: '1' },
  });
  assert.deepEqual(await readEntries(), ['turn']);
  assert.deepEqual(asked, [[{ runtime: 'codex' }, 100]], 'the last hundred messages are enough for the turns the improver reads');
});

test('a session that just got its id still has the project it was started in', async () => {
  const { contextOf } = setup({ getMeta: id => (id === 'tmp' ? { projectId: 'p2' } : { projectId: null }) });
  assert.deepEqual((await contextOf('tmp', null)).launch.envFiles, ['p2:/work/shop/local.sh']);
});

test('a session of no project, in no folder, with a CLI nobody asked about', async () => {
  const { contextOf } = setup({ commandCatalog: { forSession: () => null }, resolveShell: () => ({ path: '/bin/sh' }) });
  const context = await contextOf('nowhere', null);
  assert.equal(context.projectPath, os.homedir());
  assert.deepEqual([context.version, context.entries, context.readEntries], ['', [], undefined]);
  assert.deepEqual(context.launch, { shell: '/bin/sh', extraArgs: [], envFiles: [], accountPrefix: '' });
  assert.deepEqual(context.env, { PATH: '/bin' });
});

test('a plain terminal has its folder and shell, and no commands', async () => {
  const { contextOf } = setup();
  const context = await contextOf('shell', 'claude');
  assert.deepEqual([context.isPlainTerminal, context.projectPath, context.launch.shell, context.entries], [true, '/work/shop', '/bin/zsh', []]);
});

test('the version installed when the session does not say its own, and no variables of a project with no attached folder', async () => {
  const projects = { ...setup().deps.projects, launchContext: () => ({ addDirs: [], env: { SHOP: '1' } }) };
  const { contextOf } = setup({ projects, commandCatalog: { forSession: () => ({ version: { installed: '2.0.0' }, entries: [] }) } });
  const context = await contextOf('tmp', null);
  assert.equal(context.version, '2.0.0');
  assert.deepEqual(context.env, { PATH: '/bin' });
});

test('an attached folder without variables adds none', async () => {
  const projects = { ...setup().deps.projects, launchContext: () => ({ addDirs: ['/work/lib'] }) };
  assert.deepEqual((await setup({ projects }).contextOf('tmp', null)).env, { PATH: '/bin' });
});

test('with several Claude accounts, the one of the session, else of its project', async () => {
  const claudeAccounts = { ids: () => ['main', 'work'], has: id => ['main', 'work'].includes(id), configDir: id => `/accounts/${id}` };
  const prefixOf = async changes => (await setup({ claudeAccounts, ...changes }).contextOf('tmp', null)).launch.accountPrefix;
  assert.equal(await prefixOf({}), '/bin/zsh:/accounts/work ');
  assert.equal(await prefixOf({ ownedSession: () => ({ claudeAccount: 'main' }) }), '/bin/zsh:/accounts/main ');
  assert.equal(await prefixOf({ ownedSession: () => ({ claudeAccount: 'gone' }) }), '');
  assert.equal(await prefixOf({ getMeta: () => null }), '');
});

test("a shell inside WSL cannot run the CLI out of sight: the computer's own does", async () => {
  const { contextOf } = setup({ resolveShell: id => ({ path: id === 'auto' ? 'C:\\pwsh.exe' : 'C:\\wsl.exe' }) });
  assert.equal((await contextOf('tmp', null)).launch.shell, 'C:\\pwsh.exe');
});

test('what cannot be read is left out, with a warning', async () => {
  const fail = (what) => () => { throw new Error(what); };
  const { contextOf, warnings } = setup({
    commandCatalog: { forSession: fail('no catalog') },
    projects: { envFilesFor: async () => fail('no files')(), launchContext: fail('no launch'), claudeAccountOf: () => null },
  });
  const context = await contextOf('tmp', null);
  assert.deepEqual([context.entries, context.launch.envFiles, context.env], [[], [], { PATH: '/bin' }]);
  assert.deepEqual(warnings, ['[cli-run] env files no files', '[cli-run] launch context no launch', '[cli-run] catalog no catalog']);
});
