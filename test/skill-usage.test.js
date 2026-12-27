// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The use of the user's own skills for the Commands window (skill-usage.ts):
// Claude Code's counts, "not tracked" when they cannot be read, the files the
// scanners give and the catalog keeps to itself, and the window's own call.
const srcPaths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { skillUsageOf, readSkillCounts, useOf } = require(srcPaths.file('skill-usage'));
const { createCommandCatalog } = require(srcPaths.file('command-catalog'));
const { scanClaudeLocal } = require(srcPaths.file('claude-local-commands'));
const { scanCodexLocal } = require(srcPaths.file('codex-local-commands'));
const { scanOpencodeLocal } = require(srcPaths.file('opencode-local-commands'));
const commands = require(srcPaths.file('ipc/commands'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-usage-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const SKILL = '---\ndescription: Does it.\n---\nDo it.\n';
const mine = [
  { id: 'a', kind: 'skill', name: 'deploy', file: '/x/deploy/SKILL.md' },
  { id: 'b', kind: 'custom', name: 'tools:fix' },
  { id: 'c', kind: 'skill', name: 'xlsx', origin: 'claude.ai' },
];
const on = () => null;

function counts(t, value, folder = '') {
  const home = tempDir(t);
  write(path.join(home, folder, '.claude.json'), JSON.stringify(value));
  return home;
}

test('each entry gets its count and last use, none means not used, and a synced skill counts under both names', (t) => {
  const home = counts(t, { skillUsage: { deploy: { usageCount: 12, lastUsedAt: 5000 }, xlsx: { usageCount: 1, lastUsedAt: 10 }, 'anthropic-skills:xlsx': { usageCount: 2, lastUsedAt: 20 } } });
  assert.deepEqual(skillUsageOf({}, { getSetting: on, ownEntries: () => mine, env: {}, home }), {
    a: { file: '/x/deploy/SKILL.md', used: { count: 12, lastUsedAt: 5000 } },
    b: { used: { count: 0 } },
    c: { used: { count: 3, lastUsedAt: 20 } },
  });
});

test('a .claude.json that is missing, broken, without counts or of another format leaves all not tracked', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, '.claude.json');
  assert.equal(readSkillCounts(file), null);
  for (const text of ['{', '{}', '{"skillUsage":[]}', '{"skillUsage":{"deploy":{"times":3}}}', 'null']) {
    write(file, text);
    assert.equal(readSkillCounts(file), null, text);
  }
  write(file, '{"skillUsage":{}}');
  assert.deepEqual(readSkillCounts(file), {});
  assert.deepEqual(skillUsageOf({}, { getSetting: on, ownEntries: () => [mine[1]], env: {}, home: path.join(dir, 'none') }), { b: {} });
});

test('one entry that cannot be read is not tracked, the others keep theirs', () => {
  assert.equal(useOf({ deploy: { usageCount: -1 } }, ['deploy']), undefined);
  assert.equal(useOf({ deploy: 4 }, ['deploy']), undefined);
  assert.deepEqual(useOf({ deploy: { usageCount: 2, lastUsedAt: 'x' } }, ['deploy']), { count: 2 });
});

test("the counts are the ones of the session's account", (t) => {
  const home = counts(t, { skillUsage: { deploy: { usageCount: 1 } } });
  const other = counts(t, { skillUsage: { deploy: { usageCount: 7 } } });
  const used = (context, env) => skillUsageOf(context, { getSetting: on, ownEntries: () => [mine[0]], env, home }).a.used.count;
  assert.equal(used({}, {}), 1);
  assert.equal(used({}, { CLAUDE_CONFIG_DIR: other }), 7);
  assert.equal(used({ configDir: other }, {}), 7);
  // The default account of a session, whatever the app's own environment says.
  assert.equal(used({ configDir: null }, { CLAUDE_CONFIG_DIR: other }), 1);
});

test('Codex and OpenCode keep no count: the file only', (t) => {
  const home = counts(t, { skillUsage: { deploy: { usageCount: 1 } } });
  assert.deepEqual(skillUsageOf({ runtime: 'codex' }, { getSetting: on, ownEntries: () => [mine[0]], env: {}, home }), { a: { file: '/x/deploy/SKILL.md' } });
});

test('turned off, nothing is read', () => {
  const ownEntries = () => assert.fail('the folders were read');
  assert.equal(skillUsageOf({}, { getSetting: () => ({ skillUsage: false }), ownEntries }), null);
});

test('the catalog, which a phone reads too, has no path; ownEntries has them', (t) => {
  const root = tempDir(t);
  const file = path.join(root, '.claude', 'skills', 'deploy', 'SKILL.md');
  write(file, SKILL);
  const catalog = createCommandCatalog({
    loadSnapshot: () => ({ clis: { claude: { entries: [] } } }),
    localScanners: { claude: ({ cwd }) => scanClaudeLocal({ cwd, home: path.join(root, 'home'), env: {} }) },
  });
  const context = { projectPath: root };
  const sent = catalog.forSession(context);
  assert.equal(sent.entries.length, 1);
  assert.equal(JSON.stringify(sent).includes(root), false);
  assert.deepEqual(
    catalog.ownEntries(context).map((e) => e.file),
    [file],
  );
  assert.deepEqual(catalog.ownEntries({ ...context, isPlainTerminal: true }), []);
  assert.equal(catalog.ownEntries({ ...context, runtime: 'claude' }).length, 1);
  // A CLI with no scanner of its own has none.
  assert.deepEqual(catalog.ownEntries({ ...context, runtime: 'other' }), []);
});

test('two names that give one id keep a use and a file each', (t) => {
  const root = tempDir(t);
  const home = path.join(root, 'home');
  for (const file of ['git/commit.md', 'git-commit.md']) write(path.join(root, '.claude', 'commands', file), SKILL);
  write(path.join(home, '.claude.json'), JSON.stringify({ skillUsage: { 'git:commit': { usageCount: 7 } } }));
  const catalog = createCommandCatalog({
    loadSnapshot: () => ({ clis: { claude: { entries: [] } } }),
    localScanners: { claude: ({ cwd }) => scanClaudeLocal({ cwd, home, env: {} }) },
  });
  const context = { projectPath: root };
  const own = catalog.ownEntries(context);
  const usage = skillUsageOf(context, { getSetting: on, ownEntries: catalog.ownEntries, env: {}, home });
  const of = (name) => usage[own.find((e) => e.name === name).id];
  assert.equal(of('git:commit').used.count, 7);
  assert.equal(of('git:commit').file, path.join(root, '.claude', 'commands', 'git', 'commit.md'));
  assert.equal(of('git-commit').used.count, 0);
  assert.equal(of('git-commit').file, path.join(root, '.claude', 'commands', 'git-commit.md'));
  // The list the window shows has the same ids.
  assert.deepEqual(
    catalog.forSession(context).entries.map((e) => e.id),
    own.map((e) => e.id),
  );
});

test('an entry a scanner gives no id is left without one', () => {
  const entries = [
    { kind: 'skill', name: 'a' },
    { kind: 'skill', name: 'b' },
  ];
  const catalog = createCommandCatalog({ localScanners: { claude: () => entries } });
  assert.deepEqual(catalog.ownEntries({ projectPath: '/work' }), entries);
});

test('every scanner says which file a skill or command comes from', (t) => {
  const root = tempDir(t);
  const home = path.join(root, 'home');
  const files = {
    claude: ['.claude/commands/fix.md', '.claude/plugins/p/SKILL.md', '.claude/plugins/q/SKILL.md'],
    codex: ['.codex/prompts/note.md', '.agents/skills/ship/SKILL.md'],
    opencode: ['.config/opencode/commands/go.md', '.config/opencode/skills/flat.md', '.config/opencode/skills/deep/SKILL.md'],
  };
  for (const file of Object.values(files).flat()) write(path.join(home, file), SKILL);
  const plugin = (name) => [{ installPath: path.join(home, '.claude', 'plugins', name) }];
  write(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'p@m': plugin('p'), 'q@m': plugin('q') } }));
  write(path.join(home, '.claude', 'plugins', 'q', 'SKILL.md'), '---\nname: q:own\n---\nDo it.\n');
  const etc = path.join(root, 'etc');
  write(path.join(etc, 'shared', 'SKILL.md'), SKILL);
  assert.ok(scanCodexLocal({ home, env: {}, etc }).some((e) => e.file === path.join(etc, 'shared', 'SKILL.md')));
  const found = (entries) => entries.filter((e) => e.file).map((e) => e.file);
  const has = (entries, wanted) => {
    for (const file of wanted) assert.ok(found(entries).includes(path.join(home, file)), file);
  };
  has(scanClaudeLocal({ home, env: {} }), files.claude);
  has(scanCodexLocal({ home, env: {}, etc: '' }), files.codex);
  has(scanOpencodeLocal({ home, env: {} }), files.opencode);
});

test("the window's call reads the session's own entries, and needs a session", () => {
  const ipc = fakeIpc();
  const asked = [];
  commands.register(ipc.ipcMain, () => ({
    commandCatalog: {
      ownEntries: (context) => {
        asked.push(context);
        return [{ id: 'a', kind: 'skill', name: 'x', file: '/x' }];
      },
    },
    commandCatalogContext: (sessionId, hint) => ({ sessionId, runtime: hint ?? 'codex' }),
    getSetting: () => null,
  }));
  assert.deepEqual(ipc.invoke('get-skill-usage', 's1', 'opencode'), { a: { file: '/x' } });
  assert.deepEqual(ipc.invoke('get-skill-usage', 's1', 4), { a: { file: '/x' } });
  assert.deepEqual(asked, [
    { sessionId: 's1', runtime: 'opencode' },
    { sessionId: 's1', runtime: 'codex' },
  ]);
  assert.equal(ipc.invoke('get-skill-usage', '', 'claude'), null);
});

test('a paired device gets the counts, never where a skill is on the computer', (t) => {
  const home = counts(t, { skillUsage: { deploy: { usageCount: 12, lastUsedAt: 5000 } } });
  commands.register(fakeIpc().ipcMain, () => ({
    commandCatalog: { ownEntries: () => mine },
    commandCatalogContext: (_sessionId, hint) => ({ runtime: hint ?? 'claude', configDir: home }),
    getSetting: () => null,
  }));
  const used = commands.skillUsageForDevice('s1', 'claude');
  assert.deepEqual(used.a, { used: { count: 12, lastUsedAt: 5000 } });
  assert.deepEqual(commands.skillUsageForDevice('s1', 'codex').a, {});
  assert.equal(commands.skillUsageForDevice('', 'claude'), null);
});
