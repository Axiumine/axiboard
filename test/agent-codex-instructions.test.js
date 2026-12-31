// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The developer instructions a Codex session would have without its agent (agents/codex-instructions.ts): which file of
// the configuration wins, which project is trusted, which CODEX_HOME the session has, and that nothing of a file is told.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { codexHomeOf, userInstructions, mergedInstructions } = require(paths.file('src/main/agents/codex-instructions'));

const HOME = '/users/demo';
const CODEX = `${HOME}/.codex`;
const REPO = '/work/fernwood-shop';
const SYSTEM = '/system/config.toml';

const failing = (code) => () => {
  throw Object.assign(new Error('the content: hunter2'), code && { code });
};

/** Files in memory. A value that is a function is called, so that a read can fail. */
function disk(files, links = {}) {
  return {
    readFile(file) {
      if (!(file in files)) failing('ENOENT')();
      return typeof files[file] === 'function' ? files[file]() : files[file];
    },
    exists: (file) => file in files,
    realpath: (file) => links[file] ?? file,
  };
}

const logged = () => {
  const lines = [];
  return { lines, warn: (...args) => lines.push(args.join(' ')) };
};

const says = (text) => `developer_instructions = "${text}"`;
const trusting = (...folders) => folders.map((folder) => `[projects."${folder}"]\ntrust_level = "trusted"`).join('\n');
const ask = (files, { cwd = REPO, customArgs = '', links } = {}, log = logged()) => userInstructions({ cwd, codexHome: CODEX, customArgs, system: SYSTEM }, log, disk(files, links));

test("the profile comes first, then the closest trusted project file, then the user's, then the system's", () => {
  const files = {
    [`${REPO}/.git`]: failing('EISDIR'),
    [`${CODEX}/config.toml`]: `${says('user')}\n${trusting(REPO)}`,
    [`${CODEX}/night.config.toml`]: says('profile'),
    [`${REPO}/web/.codex/config.toml`]: says('near'),
    [`${REPO}/.codex/config.toml`]: says('root'),
    [SYSTEM]: says('system'),
  };
  const cwd = `${REPO}/web`;
  for (const customArgs of ['--profile night', '-p night', '--profile=night', '--profile "nig"ht', "--profile 'night'"]) {
    assert.deepEqual(ask(files, { cwd, customArgs }), { text: 'profile' }, customArgs);
  }
  assert.deepEqual(ask(files, { cwd }), { text: 'near' });
  delete files[`${REPO}/web/.codex/config.toml`];
  assert.deepEqual(ask(files, { cwd }), { text: 'root' });
  delete files[`${REPO}/.codex/config.toml`];
  assert.deepEqual(ask(files, { cwd }), { text: 'user' });
  files[`${CODEX}/config.toml`] = '';
  assert.deepEqual(ask(files, { cwd }), { text: 'system' });
  delete files[SYSTEM];
  assert.deepEqual(ask(files, { cwd }), { text: undefined });
});

test('a project that is not trusted gives nothing, and the first word on trust wins', () => {
  const files = { [`${REPO}/.git`]: '', [`${REPO}/.codex/config.toml`]: says('from the repository'), [`${CODEX}/config.toml`]: says('mine') };
  assert.deepEqual(ask(files), { text: 'mine' }, 'no [projects] at all');
  files[`${CODEX}/config.toml`] = `${says('mine')}\n[projects."${REPO}"]\ntrust_level = "untrusted"`;
  assert.deepEqual(ask(files), { text: 'mine' });
  files[`${REPO}/web/.codex/config.toml`] = says('web');
  files[`${CODEX}/config.toml`] = `${says('mine')}\n${trusting(REPO)}\n[projects."${REPO}/web"]\ntrust_level = "untrusted"`;
  assert.deepEqual(ask(files, { cwd: `${REPO}/web` }), { text: 'from the repository' }, 'the folder said no, its root yes');
});

test('trust is also found by the real path of a linked folder, and a path that cannot be resolved stands for itself', () => {
  const files = { [`${REPO}/.git`]: '', [`${REPO}/.codex/config.toml`]: says('project'), [`${CODEX}/config.toml`]: trusting('/real/fernwood-shop') };
  assert.deepEqual(ask(files, { links: { [REPO]: '/real/fernwood-shop' } }), { text: 'project' });
  const io = { ...disk(files), realpath: failing('ENOENT') };
  assert.deepEqual(userInstructions({ cwd: REPO, codexHome: CODEX, customArgs: '', system: SYSTEM }, logged(), io), { text: undefined });
});

test('a linked worktree takes the trust of its main checkout, and no other .git file does', () => {
  const tree = '/trees/fix';
  const files = { [`${tree}/.git`]: `gitdir: ${REPO}/.git/worktrees/fix\n`, [`${tree}/.codex/config.toml`]: says('worktree'), [`${CODEX}/config.toml`]: trusting(REPO) };
  assert.deepEqual(ask(files, { cwd: tree }), { text: 'worktree' });
  files[`${tree}/.git`] = 'gitdir: /elsewhere/modules/x';
  assert.deepEqual(ask(files, { cwd: tree }), { text: undefined }, 'a submodule');
  files[`${tree}/.git`] = 'not a pointer';
  assert.deepEqual(ask(files, { cwd: tree }), { text: undefined });
});

test('without a repository only the folder itself is looked at', () => {
  const files = { '/plain/sub/.codex/config.toml': says('here'), '/plain/.codex/config.toml': says('above'), [`${CODEX}/config.toml`]: trusting('/plain/sub', '/plain') };
  assert.deepEqual(ask(files, { cwd: '/plain/sub' }), { text: 'here' });
  delete files['/plain/sub/.codex/config.toml'];
  assert.deepEqual(ask(files, { cwd: '/plain/sub' }), { text: undefined });
});

test("a session in the home folder does not read CODEX_HOME's file twice as a project's", () => {
  const files = { [`${CODEX}/config.toml`]: `${says('mine')}\n${trusting(HOME)}` };
  assert.deepEqual(ask(files, { cwd: HOME }), { text: 'mine' });
});

test('--cd and -C move the folder whose project is read', () => {
  const files = { '/work/other/.git': '', '/work/other/.codex/config.toml': says('other'), [`${CODEX}/config.toml`]: trusting('/work/other') };
  for (const customArgs of ['--cd /work/other', '-C ../other', '--cd=/work/other']) assert.deepEqual(ask(files, { customArgs }), { text: 'other' }, customArgs);
  assert.deepEqual(ask(files, { customArgs: '--cd' }), { text: undefined }, 'an option with nothing after it');
});

test('a short option may be joined to its value', () => {
  const files = { '/work/other/.git': '', '/work/other/.codex/config.toml': says('other'), [`${CODEX}/config.toml`]: trusting('/work/other'), [`${CODEX}/fast.config.toml`]: says('fast') };
  for (const customArgs of ['-C/work/other', '-C=../other']) assert.deepEqual(ask(files, { customArgs }), { text: 'other' }, customArgs);
  for (const customArgs of ['-pfast', '-p=fast']) assert.deepEqual(ask(files, { customArgs }), { text: 'fast' }, customArgs);
  assert.deepEqual(ask(files, { customArgs: '-p' }), { text: undefined });
});

test('a profile name that could leave CODEX_HOME is not read', () => {
  const files = { [`${HOME}/evil.config.toml`]: says('stolen'), [`${CODEX}/config.toml`]: says('mine') };
  assert.deepEqual(ask(files, { customArgs: '--profile ../evil' }), { text: 'mine' });
});

test('a file that is there and cannot be read or parsed stops the merge, and the log never quotes it', () => {
  const cases = { 'broken TOML': 'token = "hunter2', 'no permission': failing('EACCES') };
  for (const [name, content] of Object.entries(cases)) {
    for (const file of [`${CODEX}/config.toml`, SYSTEM]) {
      const log = logged();
      assert.equal(ask({ [file]: content }, {}, log), null, `${name} ${file}`);
      assert.equal(log.lines.length, 1);
      assert.ok(log.lines[0].includes(file));
      assert.doesNotMatch(log.lines[0], /hunter2/);
    }
  }
  assert.deepEqual(ask({ [`${CODEX}/config.toml`]: failing('ENOTDIR') }), { text: undefined });
});

test('the files are read from the disk when no other reader is given', (t) => {
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-config-')));
  t.after(() => fs.rmSync(box, { recursive: true, force: true }));
  fs.writeFileSync(path.join(box, 'config.toml'), says('from the disk'));
  const found = userInstructions({ cwd: box, codexHome: box, customArgs: '', system: path.join(box, 'none.toml') }, logged());
  assert.deepEqual(found, { text: 'from the disk' });
});

const homeOf = ({ env = {}, envFiles = [], preLaunchCmd = '' } = {}, files = {}, log = logged()) => codexHomeOf({ env, envFiles, preLaunchCmd, cwd: REPO, home: HOME }, log, disk(files));

test('CODEX_HOME comes from the command before the launch, then the local.sh files, then the environment, else ~/.codex', () => {
  const files = { '/a/local.sh': '# CODEX_HOME=/commented\nexport CODEX_HOME=/from/file # note\nOTHER=1', '/b/local.sh': 'export   CODEX_HOME="$HOME/b"' };
  const env = { CODEX_HOME: '/from/env' };
  assert.equal(homeOf({ env, envFiles: ['/a/local.sh'], preLaunchCmd: 'nvm use; CODEX_HOME=/from/pre' }, files), '/from/pre');
  assert.equal(homeOf({ env, envFiles: ['/a/local.sh'] }, files), '/from/file');
  assert.equal(homeOf({ env, envFiles: ['/a/local.sh', '/b/local.sh'] }, files), `${HOME}/b`, 'the last file wins');
  assert.equal(homeOf({ env }, files), '/from/env');
  assert.equal(homeOf(), path.join(HOME, '.codex'));
  assert.equal(homeOf({ env, preLaunchCmd: 'CODEX_HOME=' }), path.join(HOME, '.codex'), 'emptied');
});

test('quotes, ~ and ${HOME} are read as a shell would; anything else only a shell can tell', () => {
  const of = (value) => homeOf({ preLaunchCmd: `CODEX_HOME=${value}` });
  assert.equal(of('~/c'), `${HOME}/c`);
  assert.equal(of('"${HOME}"'), HOME);
  assert.equal(of("'/lit/$x'"), '/lit/$x');
  assert.equal(of('relative/c'), path.join(REPO, 'relative/c'));
  for (const value of ['$OTHER', '"$(pwd)/c"', '`pwd`', '/a\\ b']) assert.equal(of(value), null, value);
});

test('a local.sh that cannot be read is passed over, with its path and code alone in the log', () => {
  const log = logged();
  assert.equal(homeOf({ envFiles: ['/a/local.sh'], env: { CODEX_HOME: '/env' } }, { '/a/local.sh': failing('EACCES') }, log), '/env');
  assert.deepEqual(log.lines, ['[agents] /a/local.sh could not be read (EACCES)']);
});

test("the agent's text follows the user's, without what would break the TOML value", () => {
  assert.equal(mergedInstructions('mine', 'agent'), 'mine\n\nagent');
  assert.equal(mergedInstructions(undefined, 'agent'), 'agent');
  assert.equal(mergedInstructions('  \n', 'agent'), 'agent');
  assert.equal(mergedInstructions(undefined, 'a\u007fb\ud800c\u{1f600}'), 'ab\ufffdc\u{1f600}');
});
