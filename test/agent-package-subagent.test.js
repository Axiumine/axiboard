// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude Code's subagents as they are listed and read (src/main/agents/agent-package-subagent.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { parseSubagent, readSubagent, listSubagents } = require(paths.file('src/main/agents/agent-package-subagent.ts'));

const TOKEN = `ghp_${'a1B2'.repeat(9)}`;
const RUNNERS = { defaultCli: () => 'codex', isCliEnabled: () => true, codexModels: () => [] };
const agent = (front, body = 'Review the diff.') => `---\n${front}\n---\n\n${body}\n`;

function folder(t, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-subagent-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

test('a subagent becomes a Claude agent with its name, role and instructions, and no tools', () => {
  const plan = parseSubagent(agent('name: reviewer\ndescription: Reads diffs.\nmodel: sonnet\ntools: Bash\npermissionMode: bypassPermissions\nhooks: x'), 'r.md', RUNNERS);
  assert.deepEqual(plan.draft, { name: 'reviewer', role: 'Reads diffs.', instructions: 'Review the diff.', cli: 'claude', model: 'sonnet', effort: '' });
  assert.deepEqual([plan.actions, plan.skills, plan.memory], [[], [], []]);
  assert.deepEqual(plan.notes, ['Not imported: tools, permissionMode, hooks. Tools and permissions are not taken from a file.']);
});

test('with only a description the file names it, and "inherit" or an unknown model gives the default', () => {
  const inherits = parseSubagent(agent('description: Reads\nmodel: inherit'), '/x/careful-one.md', RUNNERS);
  assert.deepEqual([inherits.draft.name, inherits.draft.model, inherits.notes], ['careful-one', '', []]);
  const unknown = parseSubagent(agent('name: a\nmodel: gpt-9'), 'a.md', RUNNERS);
  assert.equal(unknown.draft.model, '');
  assert.deepEqual(unknown.notes, ['claude has no model "gpt-9": it gets the default.']);
  const off = parseSubagent(agent('name: a'), 'a.md', { ...RUNNERS, isCliEnabled: () => false });
  assert.equal(off.draft.cli, 'codex');
});

test('secrets of a subagent are masked, and a long description is cut to what a role holds', () => {
  const plan = parseSubagent(agent(`name: a\ndescription: key ${TOKEN} ${'long '.repeat(60)}`, `use ${TOKEN}`), 'a.md', RUNNERS);
  assert.ok(!JSON.stringify(plan).includes(TOKEN));
  assert.equal(plan.draft.role.length, 200);
  assert.deepEqual(plan.notes, ['Secrets masked in the description: 1.', 'Secrets masked in the instructions: 1.']);
});

test('a file that is not a subagent is refused', (t) => {
  assert.throws(() => parseSubagent('just text', 'a.md', RUNNERS), /not a subagent file/);
  const root = folder(t, { 'a.txt': agent('name: a'), 'B.MD': agent('name: b') });
  assert.throws(() => readSubagent(path.join(root, 'a.txt'), RUNNERS), /a \.md file/);
  assert.equal(readSubagent(path.join(root, 'B.MD'), RUNNERS).draft.name, 'b');
  fs.symlinkSync(path.join(root, 'B.MD'), path.join(root, 'c.md'));
  assert.throws(() => readSubagent(path.join(root, 'c.md'), RUNNERS), /c\.md is a link/);
});

test('the subagents of the folders are listed by name, those of one level down too', (t) => {
  const root = folder(t, {
    '.claude/agents/zed.md': agent('name: zed\ndescription: Last.'),
    '.claude/agents/team/only-described.md': agent('description: In a folder.'),
    '.claude/agents/team/deeper/no.md': agent('name: too-deep'),
    '.claude/agents/notes.md': 'not a subagent',
    '.claude/agents/big.md': 'x'.repeat(100_000),
    '.claude/agents/readme.txt': agent('name: text'),
  });
  fs.symlinkSync(path.join(root, '.claude/agents/zed.md'), path.join(root, '.claude/agents/link.md'));
  const source = path.basename(root);
  assert.deepEqual(listSubagents([root, folder(t)]), [
    { path: path.join(root, '.claude/agents/team/only-described.md'), name: 'only-described', description: 'In a folder.', source },
    { path: path.join(root, '.claude/agents/zed.md'), name: 'zed', description: 'Last.', source },
  ]);
});

test('a .claude or an agents folder that is a link is not read', (t) => {
  const outside = folder(t, { '.claude/agents/a.md': agent('name: a') });
  const first = folder(t);
  fs.symlinkSync(path.join(outside, '.claude'), path.join(first, '.claude'));
  const second = folder(t, { '.claude/x': '' });
  fs.symlinkSync(path.join(outside, '.claude/agents'), path.join(second, '.claude/agents'));
  assert.deepEqual(listSubagents([first, second]), []);
});

test('no more than 200 are listed', (t) => {
  const root = folder(t, Object.fromEntries(Array.from({ length: 205 }, (_, at) => [`.claude/agents/a${at}.md`, agent(`name: a${at}`)])));
  assert.equal(listSubagents([root]).length, 200);
});

test('a file that cannot be read is left off the list, and the others stay', (t) => {
  const root = folder(t, { '.claude/agents/a.md': agent('name: a'), '.claude/agents/b.md': agent('name: b') });
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).endsWith('a.md')) throw new Error('EACCES');
    return read(file, ...rest);
  });
  assert.deepEqual(
    listSubagents([root]).map((one) => one.name),
    ['b'],
  );
});

test('a secret in the name of a subagent is masked', () => {
  const plan = parseSubagent(agent(`name: ${TOKEN}\ndescription: Reviews.`), 'x.md', RUNNERS);
  assert.ok(!plan.draft.name.includes(TOKEN));
  assert.ok(plan.notes.some((note) => note.startsWith('Secrets masked in the name')));
});

test('a subagent file is never a complete export: it cannot come back as it was', () => {
  assert.equal(parseSubagent(agent('name: a'), 'a.md', RUNNERS).whole, null);
});
