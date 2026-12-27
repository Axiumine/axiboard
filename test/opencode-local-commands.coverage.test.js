// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/opencode-local-commands.ts that test/command-docs-opencode.test.js leaves out: files and entries
// the scan skips, the several forms of a command in a config, config files that are not objects, the default folders (a
// temporary HOME), and the cap of the list.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scanOpencodeLocal } = require(srcPaths.file('opencode-local-commands'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-local-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const byId = (entries) => Object.fromEntries(entries.map((entry) => [entry.id, entry]));

test('command files: hidden ones, other files, unreadable ones, unsafe names and too deep folders are left out', (t) => {
  const home = tempDir(t);
  const commands = path.join(home, '.config', 'opencode', 'commands');
  write(path.join(commands, 'kept.md'), '---\ndescription: Kept\nagent: 7\n---\n');
  write(path.join(commands, '.hidden.md'), 'Hidden.');
  write(path.join(commands, 'notes.txt'), 'Not a command.');
  write(path.join(commands, 'node_modules', 'inner.md'), 'Inside node_modules.');
  write(path.join(commands, 'with space.md'), 'An unsafe name.');
  write(path.join(commands, 'a', 'b', 'c', 'd', 'e', 'f.md'), 'Too deep.');
  write(path.join(commands, 'a', 'b', 'c', 'd', 'ok.md'), 'Deep enough.');
  fs.symlinkSync(path.join(home, 'missing'), path.join(commands, 'dangling.md'));
  const entries = byId(scanOpencodeLocal({ home, env: {} }));
  assert.deepEqual(Object.keys(entries).sort(), ['opencode:custom:a-b-c-d-ok', 'opencode:custom:kept']);
  assert.equal(entries['opencode:custom:kept'].outputBehavior, undefined, 'an agent that is not a word is not named');
  assert.equal(entries['opencode:custom:a-b-c-d-ok'].command, '/a/b/c/d/ok');
});

test('commands in a config: both keys, a description or the first line of the template, and what is not a command', (t) => {
  const root = tempDir(t);
  const home = path.join(root, 'home');
  const cwd = path.join(root, 'app');
  fs.mkdirSync(cwd, { recursive: true });
  write(
    path.join(home, '.config', 'opencode', 'opencode.json'),
    JSON.stringify({
      commands: {
        described: { description: '  Described  ', template: 'ignored' },
        templated: { description: '  ', template: '\n\nFirst line\nSecond' },
        blank: { template: '\n  \n' },
        bare: {},
        numbered: { description: 5, template: 5 },
        nothing: null,
        text: 'not an object',
        'bad name': { description: 'Unsafe' },
      },
    }),
  );
  write(path.join(cwd, 'opencode.json'), JSON.stringify({ command: { singular: { description: 'From the other key' } } }));
  write(path.join(cwd, '.opencode', 'opencode.jsonc'), '[1, 2]');
  write(path.join(cwd, 'opencode.jsonc'), '{ broken');
  const entries = byId(scanOpencodeLocal({ cwd, home, env: {} }));
  const commands = Object.keys(entries)
    .filter((id) => id.startsWith('opencode:custom:'))
    .sort();
  assert.deepEqual(commands, ['opencode:custom:bare', 'opencode:custom:blank', 'opencode:custom:described', 'opencode:custom:numbered', 'opencode:custom:singular', 'opencode:custom:templated']);
  assert.equal(entries['opencode:custom:described'].description, 'Described');
  assert.equal(entries['opencode:custom:templated'].description, 'First line');
  assert.equal(entries['opencode:custom:singular'].description, 'From the other key');
  for (const id of ['bare', 'blank', 'numbered']) assert.equal(entries[`opencode:custom:${id}`].description, 'No description.');
  assert.equal(entries['opencode:custom:singular'].origin, 'opencode.json');
});

test('MCP servers: remote by default, local with a command, plain without either, and a config without servers', (t) => {
  const home = tempDir(t);
  write(
    path.join(home, '.config', 'opencode', 'opencode.json'),
    JSON.stringify({
      mcp: { servers: { plain: {}, bare: { url: 'https://a.example.com' }, kept: { type: 'sse', url: 'https://b.example.com' }, local: { command: ['run', 'it'] }, odd: { command: 'run' }, text: 'x' } },
    }),
  );
  write(path.join(home, '.config', 'opencode', 'opencode.jsonc'), JSON.stringify({ mcp: 'none' }));
  const cwd = path.join(home, 'app');
  write(path.join(cwd, 'opencode.json'), JSON.stringify({ mcp: {} }));
  const entries = byId(scanOpencodeLocal({ cwd, home, env: {} }));
  assert.equal(entries['opencode:mcp:plain'].description, 'MCP server.');
  assert.equal(entries['opencode:mcp:bare'].description, 'MCP server: remote https://a.example.com.');
  assert.equal(entries['opencode:mcp:kept'].description, 'MCP server: sse https://b.example.com.');
  assert.equal(entries['opencode:mcp:local'].description, 'MCP server: local: run it.');
  assert.equal(entries['opencode:mcp:odd'].description, 'MCP server.');
  assert.equal(entries['opencode:mcp:text'], undefined);
});

test('without arguments the scan reads the HOME and the XDG_CONFIG_HOME of the process', (t) => {
  const root = tempDir(t);
  const home = path.join(root, 'home');
  const xdg = path.join(root, 'xdg');
  write(path.join(xdg, 'opencode', 'commands', 'from-xdg.md'), 'From XDG.');
  write(path.join(home, '.config', 'opencode', 'commands', 'from-home.md'), 'From HOME.');
  write(path.join(home, '.claude', 'skills', 'a-skill', 'SKILL.md'), 'A skill.');
  const saved = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.XDG_CONFIG_HOME;
  assert.deepEqual(Object.keys(byId(scanOpencodeLocal())).sort(), ['opencode:custom:from-home', 'opencode:skill:a-skill']);
  process.env.XDG_CONFIG_HOME = xdg;
  assert.deepEqual(Object.keys(byId(scanOpencodeLocal())).sort(), ['opencode:custom:from-xdg', 'opencode:skill:a-skill']);
});

test('skills: hidden and node_modules folders, a nested folder with a SKILL.md, and names that are not safe are left out', (t) => {
  const home = tempDir(t);
  const skills = path.join(home, '.agents', 'skills');
  write(path.join(skills, '.hidden', 'SKILL.md'), 'Hidden.');
  write(path.join(skills, 'node_modules', 'SKILL.md'), 'Inside node_modules.');
  write(path.join(skills, '.dot.md'), 'A hidden flat one.');
  write(path.join(skills, 'with space.md'), 'An unsafe flat one.');
  write(path.join(skills, 'notes.txt'), 'Not a skill.');
  write(path.join(skills, 'with space', 'SKILL.md'), 'An unsafe folder.');
  write(path.join(skills, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'SKILL.md'), 'Too deep.');
  write(path.join(skills, 'ok', 'SKILL.md'), 'Fine.');
  const ids = Object.keys(byId(scanOpencodeLocal({ home, env: {} }))).sort();
  assert.deepEqual(ids, ['opencode:skill:ok']);
});

test('the list stops at 400 entries: commands first, then skills, then servers', (t) => {
  const home = tempDir(t);
  const commands = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`c${i}`, { description: `Command ${i}` }]));
  write(path.join(home, '.config', 'opencode', 'opencode.json'), JSON.stringify({ commands, mcp: { servers: { db: { url: 'https://x.example.com' } } } }));
  write(path.join(home, '.claude', 'skills', 'late', 'SKILL.md'), 'Late.');
  const entries = scanOpencodeLocal({ home, env: {} });
  assert.equal(entries.length, 400);
  assert.ok(entries.every((entry) => entry.kind === 'custom'));
  // The skills fill what the commands left, and the servers what is left after them.
  const fewer = Object.fromEntries(Array.from({ length: 399 }, (_, i) => [`c${i}`, { description: `Command ${i}` }]));
  write(path.join(home, '.config', 'opencode', 'opencode.json'), JSON.stringify({ commands: fewer, mcp: { servers: { db: { url: 'https://x.example.com' } } } }));
  const kinds = scanOpencodeLocal({ home, env: {} }).map((entry) => entry.kind);
  assert.equal(kinds.length, 400);
  assert.equal(kinds.at(-1), 'skill');
  write(path.join(home, '.claude', 'skills', 'late', 'SKILL.md'), '');
  fs.rmSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'opencode', 'opencode.json'), JSON.stringify({ commands: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`c${i}`, {}])), mcp: { servers: { db: { url: 'https://x.example.com' } } } }));
  assert.equal(scanOpencodeLocal({ home, env: {} }).length, 400);
});

test('commands written as a list are named by their place', (t) => {
  const home = tempDir(t);
  write(path.join(home, '.config', 'opencode', 'opencode.json'), JSON.stringify({ command: [{ template: 'Run it' }] }));
  const entries = scanOpencodeLocal({ home, env: {} });
  assert.deepEqual(
    entries.map((entry) => [entry.command, entry.description]),
    [['/0', 'Run it']],
  );
});
