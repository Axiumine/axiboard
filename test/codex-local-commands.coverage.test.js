// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-local-commands.ts where test/command-local-codex.test.js does not go: values of config.toml that are not
// strings, folders and files that are not skills or prompts, the system folder, and servers of odd shapes.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { scanCodexLocal, readCodexConfig, skillOff } = require(srcPaths.file('codex-local-commands'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-local-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const skill = (description, name) => ['---', ...(name ? [`name: ${name}`] : []), `description: ${description}`, '---', '', 'Instructions.', ''].join('\n');

function layout(t) {
  const root = tempDir(t);
  const home = path.join(root, 'home');
  const repo = path.join(root, 'shop');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  return { root, home, repo, codexHome: path.join(home, '.codex') };
}

test('config.toml: a value that is not quoted nor a boolean is read as written, minus its comment; no text is no config', () => {
  const config = readCodexConfig('[mcp_servers.s]\ntimeout = 30 # seconds\nretries = 3\n');
  assert.deepEqual(config.servers, { s: { timeout: '30', retries: '3' } });
  for (const nothing of [null, undefined, '']) assert.deepEqual(readCodexConfig(nothing), { skills: [], servers: {} });
});

test('skillOff: a rule matches by path or by name, and the last one that says on or off wins', () => {
  const file = path.join('/s', 'a', 'SKILL.md');
  assert.equal(skillOff([], file, 'a'), false);
  assert.equal(skillOff([{ path: file, enabled: false }], file, 'a'), true);
  assert.equal(
    skillOff(
      [
        { name: 'a', enabled: false },
        { name: 'a', enabled: true },
      ],
      file,
      'a',
    ),
    false,
  );
  assert.equal(skillOff([{ name: 'a' }, { name: 'b', enabled: false }], file, 'a'), false, 'a rule that says nothing about it, or about another skill');
});

test('a skills folder holds only skills: a file and a folder with no SKILL.md are passed, a link to a skill and a skill with no usable name are listed', (t) => {
  const { root, home, codexHome } = layout(t);
  const skills = path.join(home, '.agents', 'skills');
  write(path.join(skills, 'README.md'), 'not a skill');
  fs.mkdirSync(path.join(skills, 'empty'), { recursive: true });
  write(path.join(root, 'elsewhere', 'linked', 'SKILL.md'), skill('Reached by a link', 'linked'));
  fs.symlinkSync(path.join(root, 'elsewhere', 'linked'), path.join(skills, 'linked'));
  write(path.join(skills, 'folder-name', 'SKILL.md'), skill('Its name is its folder'));
  write(path.join(skills, 'folder-two', 'SKILL.md'), '---\nname: 7\ndescription: A number is no name\n---\nbody\n');
  assert.ok(codexHome);
  const names = scanCodexLocal({ cwd: null, home, env: {}, etc: null })
    .map((e) => e.name)
    .sort();
  assert.deepEqual(names, ['folder-name', 'folder-two', 'linked']);
});

test("a session inside a skill's own folder shows that skill as the folder itself", (t) => {
  const { home, repo } = layout(t);
  const cwd = path.join(repo, '.agents', 'skills', 'self');
  write(path.join(cwd, 'SKILL.md'), skill('Here', 'self'));
  const [entry] = scanCodexLocal({ cwd, home, env: {}, etc: null });
  assert.equal(entry.origin, '.');
});

test("the system folder is read too, as the config's", (t) => {
  const { root, home } = layout(t);
  const etc = path.join(root, 'etc-codex-skills');
  write(path.join(etc, 'audit', 'SKILL.md'), skill('From the system', 'audit'));
  const [entry] = scanCodexLocal({ cwd: null, home, env: {}, etc });
  assert.deepEqual([entry.name, entry.source, entry.origin], ['audit', 'config', `${etc}/audit`]);
});

test('prompts: a name that is not plain, a file that cannot be read, and a prompt with no hint', (t) => {
  const { home, codexHome } = layout(t);
  write(path.join(codexHome, 'prompts', 'bad name.md'), 'x');
  write(path.join(codexHome, 'prompts', 'locked.md'), 'x');
  write(path.join(codexHome, 'prompts', 'plain.md'), '---\ndescription: No hint here\n---\nbody\n');
  const openSync = (file, ...rest) => {
    if (String(file).endsWith('locked.md')) throw new Error('EACCES');
    return fs.openSync(file, ...rest);
  };
  const fsImpl = { ...fs, openSync };
  const entries = scanCodexLocal({ cwd: null, home, env: {}, fsImpl, etc: null });
  assert.deepEqual(entries.map((e) => e.name).sort(), ['prompts:plain']);
  assert.equal(
    entries.every((e) => e.inputArgs === undefined),
    true,
  );
});

test('MCP servers: an id that is not plain is left out, and a server with no url nor command has no detail', (t) => {
  const { home, codexHome } = layout(t);
  write(path.join(codexHome, 'config.toml'), '[mcp_servers."bad name"]\ncommand = "x"\n[mcp_servers.bare]\nenabled = true\n[mcp_servers.web]\nurl = "https://mcp.example.com/web"\n');
  const entries = scanCodexLocal({ cwd: null, home, env: {}, etc: null });
  assert.deepEqual(
    entries.map((e) => [e.name, e.description]),
    [
      ['bare', 'MCP server.'],
      ['web', 'MCP server: http https://mcp.example.com/web.'],
    ],
  );
});
