// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-local-commands.ts where test/command-local-scan.test.js does not go: the helpers other modules use, folders
// and files that are not what they should be, plugins with odd manifests, MCP servers of odd shapes, and the limits.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const local = require(srcPaths.file('claude-local-commands'));
const { scanClaudeLocal, readFrontmatter, boolField } = local;
const { repoOf } = require(srcPaths.file('local-command-files'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-local-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const skill = (fields, body = 'Do the thing.') =>
  `---\n${Object.entries(fields)
    .map(([k, v]) => [k, v].join(': '))
    .join('\n')}\n---\n\n${body}\n`;
const byName = (entries) => Object.fromEntries(entries.map((e) => [e.name, e]));

/** A home with ~/.claude, and a repository with the session's folder in it. */
function layout(t) {
  const root = tempDir(t);
  const home = path.join(root, 'home');
  const repo = path.join(root, 'shop');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  return { root, home, repo, cwd: repo, config: path.join(home, '.claude') };
}

test('readHead gives what it read even when the file cannot be closed, and null when it cannot be opened', () => {
  const opened = {
    openSync: () => 3,
    readSync: (fd, buffer) => buffer.write('head'),
    closeSync: () => {
      throw new Error('cannot close');
    },
  };
  assert.equal(local.readHead('/x', opened), 'head');
  assert.equal(
    local.readHead('/x', {
      ...opened,
      openSync: () => {
        throw new Error('ENOENT');
      },
    }),
    null,
  );
});

test('listDir lists a folder and gives nothing for one that is not there', (t) => {
  const dir = tempDir(t);
  write(path.join(dir, 'a.txt'), 'a');
  assert.deepEqual(
    local.listDir(dir, fs).map((d) => d.name),
    ['a.txt'],
  );
  assert.deepEqual(local.listDir(path.join(dir, 'none'), fs), []);
});

test('frontmatter: nothing in, nothing out; plain lines are read only when asked; a number that is not a flag is no answer', () => {
  for (const nothing of [null, undefined, '']) assert.deepEqual(readFrontmatter(nothing), { data: {}, body: '' });
  assert.deepEqual(readFrontmatter('---\nonly words\n---\nbody'), { data: {}, body: 'body' });
  const broken = '---\nname: [unclosed\nargument-hint: [FILES=<paths>]\n---\nbody';
  assert.deepEqual(readFrontmatter(broken).data, {});
  assert.deepEqual(readFrontmatter(broken, { lenient: true }).data, { name: '[unclosed', 'argument-hint': '[FILES=<paths>]' });
  assert.equal(boolField(2), undefined);
  assert.equal(boolField(Number.NaN), undefined);
  assert.equal(boolField(null), undefined);
});

test('describe: the description, else the first line that is not a heading, else No description', () => {
  assert.equal(local.describe({ description: 'Does it.  Then more.' }, ''), 'Does it. Then more.');
  assert.equal(local.describe({}, '# Title\n\n- Lists things in the repo.\n'), 'Lists things in the repo.');
  assert.equal(local.describe({}, '# Only a title\n\n'), 'No description.');
  assert.equal(local.describe({ description: 7 }, ''), 'No description.');
});

test('repoOf: a .git file that names no gitdir, an empty one, a submodule, and a folder with no repository above it', (t) => {
  const root = tempDir(t);
  write(path.join(root, 'empty', '.git'), '');
  write(path.join(root, 'junk', '.git'), 'not a pointer\n');
  write(path.join(root, 'sub', '.git'), `gitdir: ${path.join(root, 'super', '.git', 'modules', 'sub')}\n`);
  assert.deepEqual(repoOf(path.join(root, 'empty')), { root: path.join(root, 'empty'), mainRoot: null });
  assert.deepEqual(repoOf(path.join(root, 'junk')), { root: path.join(root, 'junk'), mainRoot: null });
  assert.deepEqual(repoOf(path.join(root, 'sub')), { root: path.join(root, 'sub'), mainRoot: null });
  const nothing = {
    statSync: () => {
      throw new Error('ENOENT');
    },
  };
  assert.deepEqual(repoOf(path.join(root, 'a', 'b'), nothing), { root: null, mainRoot: null });
});

test('projectDirs: the folder alone with no repository, nothing with no folder, and every folder up to the root of the repository', (t) => {
  const { repo } = layout(t);
  const deep = path.join(repo, 'a', 'b');
  fs.mkdirSync(deep, { recursive: true });
  assert.deepEqual(local.projectDirs(null, fs), []);
  assert.deepEqual(local.projectDirs(deep, fs), [deep, path.join(repo, 'a'), repo]);
  assert.deepEqual(
    local.projectDirs(deep, {
      statSync: () => {
        throw new Error('ENOENT');
      },
    }),
    [deep],
  );
});

test("enabledPlugins reads the user's settings, then the project's two files, later ones over earlier ones", (t) => {
  const { root, config } = layout(t);
  const project = path.join(root, 'proj');
  write(path.join(config, 'settings.json'), JSON.stringify({ enabledPlugins: { 'a@m': true, 'b@m': true } }));
  write(path.join(project, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'b@m': false } }));
  write(path.join(project, '.claude', 'settings.local.json'), '{ not json');
  assert.deepEqual(local.enabledPlugins({ configDir: config, projectDir: null, fsImpl: fs }), { 'a@m': true, 'b@m': true });
  assert.deepEqual(local.enabledPlugins({ configDir: config, projectDir: project, fsImpl: fs }), { 'a@m': true, 'b@m': false });
});

test('a skills folder holds only skills: a file and a folder with no SKILL.md are passed, a link to a skill is not', (t) => {
  const { root, home, cwd, config } = layout(t);
  write(path.join(config, 'skills', 'README.md'), 'not a skill');
  fs.mkdirSync(path.join(config, 'skills', 'empty'), { recursive: true });
  write(path.join(root, 'elsewhere', 'linked', 'SKILL.md'), skill({ description: 'Reached by a link' }));
  fs.symlinkSync(path.join(root, 'elsewhere', 'linked'), path.join(config, 'skills', 'linked'));
  assert.deepEqual(
    scanClaudeLocal({ cwd, home, env: {} }).map((e) => [e.name, e.description]),
    [['linked', 'Reached by a link']],
  );
});

test('command files: at most four folders deep, not a reserved name, not a file that cannot be read, not one turned off', (t) => {
  const { root, home, cwd, config } = layout(t);
  const commands = path.join(config, 'commands');
  write(path.join(commands, 'a', 'b', 'c', 'd', 'ok.md'), skill({ description: 'Four deep' }));
  write(path.join(commands, 'a', 'b', 'c', 'd', 'e', 'deep.md'), skill({ description: 'Five deep' }));
  write(path.join(commands, 'synced.md'), 'reserved');
  write(path.join(commands, 'Anthropic-Skills.md'), 'reserved too');
  fs.symlinkSync(path.join(root, 'nowhere.md'), path.join(commands, 'ghost.md'));
  write(path.join(commands, 'hidden.md'), skill({ 'user-invocable': 'no', description: 'Only for Claude' }));
  write(path.join(commands, 'plain.md'), 'Just a command.');
  assert.deepEqual(
    scanClaudeLocal({ cwd, home, env: {} })
      .map((e) => e.name)
      .sort(),
    ['a:b:c:d:ok', 'plain'],
  );
});

test('plugins with odd records: installs that are no list, no manifest, an unsafe name, and manifest paths as one string', (t) => {
  const { root, home, cwd, config } = layout(t);
  const plugin = (name) => path.join(root, 'cache', name);
  write(path.join(plugin('bare'), 'skills', 'hello', 'SKILL.md'), skill({ description: 'From a plugin with no manifest' }));
  write(path.join(plugin('unsafe'), 'skills', 'x', 'SKILL.md'), skill({ description: 'Not shown' }));
  write(path.join(plugin('strings'), '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'strings', skills: './one', commands: './cmds' }));
  write(path.join(plugin('strings'), 'one', 'SKILL.md'), skill({ description: 'One skill folder named as a string' }));
  write(path.join(plugin('strings'), 'cmds', 'go.md'), skill({ description: 'A command folder named as a string' }));
  write(path.join(plugin('numbers'), '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'numbers', skills: 7, commands: [3, null] }));
  write(path.join(plugin('numbers'), 'skills', 'plain', 'SKILL.md'), skill({ description: 'Only the usual folders' }));
  write(path.join(plugin('hidden'), '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'hidden', skills: './one' }));
  write(path.join(plugin('hidden'), 'one', 'SKILL.md'), skill({ description: 'Not for the user to call', 'user-invocable': false }));
  write(
    path.join(config, 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      plugins: {
        'notalist@m': 'junk',
        'bare@m': [{ scope: 'user', installPath: plugin('bare') }],
        'bad name@m': [{ scope: 'user', installPath: plugin('unsafe') }],
        '@m': [{ scope: 'user', installPath: plugin('unsafe') }],
        'strings@m': [{ scope: 'user', installPath: plugin('strings') }],
        'numbers@m': [{ scope: 'user', installPath: plugin('numbers') }],
        'hidden@m': [null, { scope: 'user', installPath: plugin('hidden') }],
      },
    }),
  );
  const e = byName(scanClaudeLocal({ cwd, home, env: {} }));
  assert.deepEqual(Object.keys(e).sort(), ['bare:hello', 'numbers:plain', 'strings:go', 'strings:one']);
});

test('synced plugins: a file is not an organisation, a file is not a plugin, a manifest with no name is passed', (t) => {
  const { home, cwd, config } = layout(t);
  const synced = path.join(config, 'plugins', 'synced');
  write(path.join(synced, 'README'), 'not an organisation');
  write(path.join(synced, 'org', 'notes.txt'), 'not a plugin');
  write(path.join(synced, 'org', 'nameless', '.claude-plugin', 'plugin.json'), '{}');
  write(path.join(synced, 'org', 'nameless', 'skills', 'x', 'SKILL.md'), skill({ description: 'No name' }));
  write(path.join(synced, 'org', 'named', '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'named' }));
  write(path.join(synced, 'org', 'named', 'skills', 'y', 'SKILL.md'), skill({ description: 'Has a name' }));
  assert.deepEqual(
    scanClaudeLocal({ cwd, home, env: {} }).map((e) => e.name),
    ['named:y'],
  );
});

test('MCP servers of every shape: no spec, an empty one, a url with and without a type, a command', (t) => {
  const { home, cwd } = layout(t);
  write(
    path.join(home, '.claude.json'),
    JSON.stringify({
      mcpServers: {
        text: 'junk',
        empty: {},
        typed: { type: 'sse', url: 'https://mcp.example.com/sse' },
        plain: { url: 'https://mcp.example.com/mcp' },
        run: { command: 'node server.js' },
      },
    }),
  );
  const e = byName(scanClaudeLocal({ cwd, home, env: {} }));
  assert.equal(e.text.description, 'MCP server (user).');
  assert.equal(e.empty.description, 'MCP server (user).');
  assert.equal(e.typed.description, 'MCP server (user): sse https://mcp.example.com/sse.');
  assert.equal(e.plain.description, 'MCP server (user): http https://mcp.example.com/mcp.');
  assert.equal(e.run.description, 'MCP server (user): stdio: node server.js.');
  assert.equal(e.run.origin, '~/.claude.json');
});

test('on Windows the project of ~/.claude.json is looked up with forward slashes', (t) => {
  const { home, repo } = layout(t);
  const cwd = path.join(repo, 'we\\ird');
  fs.mkdirSync(cwd);
  write(path.join(home, '.claude.json'), JSON.stringify({ projects: { [cwd.replace(/\\/g, '/')]: { mcpServers: { win: { command: 'w' } } } } }));
  const names = () => scanClaudeLocal({ cwd, home, env: {} }).map((e) => e.name);
  assert.deepEqual(names(), []);
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  try {
    assert.deepEqual(names(), ['win']);
  } finally {
    Object.defineProperty(process, 'platform', { value: os.platform(), configurable: true });
  }
});

test("a session inside a skill's own folder shows that skill as the folder itself", (t) => {
  const { home, repo } = layout(t);
  const cwd = path.join(repo, '.claude', 'skills', 'self');
  write(path.join(cwd, 'SKILL.md'), skill({ description: 'Here' }));
  const [entry] = scanClaudeLocal({ cwd, home, env: {} });
  assert.equal(entry.name, 'self');
  assert.equal(entry.origin, '.');
});

test('an added folder whose name cannot prefix a command leaves its clashing skill out', (t) => {
  const { root, home, cwd, repo } = layout(t);
  write(path.join(repo, '.claude', 'skills', 'verify', 'SKILL.md'), skill({ description: 'Project verify' }));
  write(path.join(root, 'bad dir', '.claude', 'skills', 'verify', 'SKILL.md'), skill({ description: 'Added verify' }));
  const verify = scanClaudeLocal({ cwd, addDirs: [path.join(root, 'bad dir')], home, env: {} }).filter((e) => e.name.endsWith('verify'));
  assert.deepEqual(
    verify.map((e) => e.description),
    ['Project verify'],
  );
});

test('no more than 600 commands are listed, and no server is added after them', (t) => {
  const { home, cwd, config } = layout(t);
  for (let n = 0; n < 610; n += 1) write(path.join(config, 'skills', `s${n}`, 'SKILL.md'), skill({ description: `Skill ${n}` }));
  write(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { late: { command: 'x' } } }));
  const entries = scanClaudeLocal({ cwd, home, env: {} });
  assert.equal(entries.length, 600);
  assert.equal(
    entries.some((e) => e.kind === 'mcp'),
    false,
  );
});

test('MCP servers written as a list are listed by their place', (t) => {
  const { home, repo, cwd } = layout(t);
  write(path.join(repo, '.mcp.json'), JSON.stringify({ mcpServers: [{ command: 'first' }] }));
  const servers = scanClaudeLocal({ cwd, home, env: {} }).filter((entry) => entry.kind === 'mcp');
  assert.deepEqual(
    servers.map((entry) => [entry.name, entry.description]),
    [['0', 'MCP server (project): stdio: first.']],
  );
});
