// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Move to the repository…" (src/main/agents/memory-move.ts): a memory written in a CLAUDE.md or AGENTS.md only after
// the user saw the change, never outside the folder, and never over what changed since.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryWorld, folderWith, write } = require('./helpers/agent-memory-world');

const { movePreview, moveMemory, withNote } = require(paths.file('src/main/agents/memory-move.ts'));

const REPO = 'example.com/fernwood/shop';
const read = (folder, name) => fs.readFileSync(path.join(folder, name), 'utf8');

function setup(t, files = {}, more = { projectId: 'shop' }) {
  const folder = folderWith(t, files);
  const { memories } = memoryWorld({ repositories: [{ key: REPO, projectIds: ['shop'] }] });
  const deps = { memories, foldersOf: () => [folder], repositoryFolders: () => [folder], projectIds: () => ['shop', 'api'] };
  const entry = memories.add('a', { text: 'Run the tests twice.', ...more });
  return { folder, memories, deps, entry };
}
const noteFile = (folder, name = 'CLAUDE.md') => path.join(folder, name);

test('a note goes at the end of the Notes section, or in a new one', () => {
  assert.equal(withNote('', 'n'), '## Notes\n\n- n\n');
  assert.equal(withNote('# Title\n\ntext\n', 'n'), '# Title\n\ntext\n\n## Notes\n\n- n\n');
  assert.equal(withNote('## Notes\n\n- a\n\n## Other\n', 'n'), '## Notes\n\n- a\n- n\n\n## Other\n');
  assert.equal(withNote('## Notes\n\n\n# Other\n', 'n'), '## Notes\n\n- n\n\n\n# Other\n');
  assert.equal(withNote('## Notes', 'n'), '## Notes\n\n- n\n');
  assert.equal(withNote('## Notes\n- a\n<!-- axiboard:managed -->\nx\n', 'n'), '## Notes\n- a\n- n\n<!-- axiboard:managed -->\nx\n');
});

test('a title inside a block of code is not a title', () => {
  const inside = '## Notes\n\n```sh\n# build\nmake\n```\n\n## Next\n';
  assert.equal(withNote(inside, 'n'), '## Notes\n\n```sh\n# build\nmake\n```\n- n\n\n## Next\n');
  const example = '```md\n## Notes\n```\n';
  assert.equal(withNote(example, 'n'), '```md\n## Notes\n```\n\n## Notes\n\n- n\n');
  // A longer fence is closed only by one as long, with nothing after it; backticks further on are code in a line.
  assert.equal(withNote('````\n```\n````sh\n````\n## Notes\n', 'n'), '````\n```\n````sh\n````\n## Notes\n\n- n\n');
  assert.equal(withNote('``` `a` ```\n## Notes\n', 'n'), '``` `a` ```\n## Notes\n\n- n\n');
  assert.equal(withNote('~~~ `a`\n## Notes\n~~~\n', 'n'), '~~~ `a`\n## Notes\n~~~\n\n## Notes\n\n- n\n');
});

test('with a fence that is never closed the note goes before it', () => {
  assert.equal(withNote('text\n```\ncode\n', 'n'), 'text\n\n## Notes\n\n- n\n\n```\ncode\n');
  assert.equal(withNote('```\ncode\n', 'n'), '## Notes\n\n- n\n\n```\ncode\n');
  assert.equal(withNote('## Notes\n- a\n```\ncode\n', 'n'), '## Notes\n- a\n- n\n```\ncode\n');
});

test('a file with the line ends of Windows keeps them', () => {
  assert.equal(withNote('## Notes\r\n\r\n- a\r\n', 'n'), '## Notes\r\n\r\n- a\r\n- n\r\n');
  assert.equal(withNote('# T\r\ntext\r\n', 'n'), '# T\r\ntext\r\n\r\n## Notes\r\n\r\n- n\r\n');
});

test('the user sees the change, and on yes the file is written and the private entry goes', (t) => {
  const { folder, deps, entry, memories } = setup(t, { 'AGENTS.md': '# Shop\n' });
  const preview = movePreview(deps, entry.id, null);
  assert.equal(preview.file, noteFile(folder, 'AGENTS.md'));
  assert.deepEqual(preview.targets, [{ file: preview.file, label: `${path.basename(folder)}/AGENTS.md` }]);
  assert.equal(preview.before, '# Shop\n');
  assert.equal(preview.after, '# Shop\n\n## Notes\n\n- Run the tests twice.\n');
  assert.equal(read(folder, 'AGENTS.md'), '# Shop\n');
  moveMemory(deps, entry.id, preview.file, preview.before);
  assert.equal(read(folder, 'AGENTS.md'), preview.after);
  assert.deepEqual(memories.list('a'), []);
});

test('a folder with neither file gets a CLAUDE.md, and one made meanwhile is not written over', (t) => {
  const { folder, deps, entry, memories } = setup(t, {});
  const preview = movePreview(deps, entry.id, null);
  assert.deepEqual([preview.file, preview.before], [noteFile(folder), '']);
  write(folder, { 'CLAUDE.md': 'theirs\n' });
  assert.throws(() => moveMemory(deps, entry.id, preview.file, preview.before), /changed since/);
  assert.equal(read(folder, 'CLAUDE.md'), 'theirs\n');
  assert.equal(memories.list('a').length, 1);
  fs.rmSync(preview.file);
  moveMemory(deps, entry.id, preview.file, preview.before);
  assert.equal(read(folder, 'CLAUDE.md'), '## Notes\n\n- Run the tests twice.\n');
});

test('a file that is not UTF-8 is not written to: its bytes stay', (t) => {
  const { folder, deps, entry, memories } = setup(t, {});
  const latin1 = Buffer.from('caf\xe9\n', 'latin1');
  fs.writeFileSync(noteFile(folder), latin1);
  assert.throws(() => movePreview(deps, entry.id, null), /not UTF-8 text/);
  assert.deepEqual(fs.readFileSync(noteFile(folder)), latin1);
  assert.equal(memories.list('a').length, 1);
});

test('only a memory in use moves, and only to a file that is offered', (t) => {
  const { folder, deps, entry, memories } = setup(t, { 'CLAUDE.md': '' });
  const waiting = memories.propose({ profileId: 'a', projectId: 'shop', sessionId: 's' }, { text: 'waiting' });
  assert.throws(() => movePreview(deps, waiting.id, null), /Accept this memory/);
  assert.throws(() => movePreview(deps, entry.id, path.join(folder, '..', 'CLAUDE.md')), /no folder/);
  assert.throws(() => moveMemory(deps, entry.id, path.join(folder, 'package.json'), ''), /no folder/);
  assert.throws(() => movePreview({ ...deps, foldersOf: () => [path.join(folder, 'gone')] }, entry.id, null), /no folder/);
});

test('a link to nothing or out of the folder is refused and nothing is made', (t) => {
  const outside = folderWith(t, { 'theirs.md': 'x' });
  const { folder, deps, entry, memories } = setup(t);
  const file = noteFile(folder);
  for (const [target, message] of [
    [path.join(outside, 'missing.md'), /not there/],
    [path.join(folder, 'missing.md'), /not there/],
    [path.join(outside, 'theirs.md'), /outside its folder/],
  ]) {
    fs.symlinkSync(target, file);
    assert.throws(() => movePreview(deps, entry.id, null), message);
    assert.throws(() => moveMemory(deps, entry.id, file, ''), message);
    fs.rmSync(file);
  }
  assert.equal(fs.existsSync(path.join(outside, 'missing.md')), false);
  assert.equal(read(outside, 'theirs.md'), 'x');
  assert.equal(memories.list('a').length, 1);
});

test('a link inside the folder is written through, and stays a link', (t) => {
  const { folder, deps, entry } = setup(t, { 'AGENTS.md': 'a\n' });
  fs.symlinkSync('AGENTS.md', noteFile(folder));
  const preview = movePreview(deps, entry.id, noteFile(folder));
  moveMemory(deps, entry.id, preview.file, preview.before);
  assert.equal(fs.lstatSync(noteFile(folder)).isSymbolicLink(), true);
  assert.match(read(folder, 'AGENTS.md'), /^a\n\n## Notes\n/);
});

test('the file proposed is one that can be written; a folder or a file that is too long cannot', (t) => {
  const { folder, deps, entry } = setup(t, { 'CLAUDE.md/': '', 'AGENTS.md': '' });
  assert.equal(movePreview(deps, entry.id, null).file, noteFile(folder, 'AGENTS.md'));
  assert.throws(() => movePreview(deps, entry.id, noteFile(folder)), /not a file/);
  write(folder, { 'AGENTS.md': 'x'.repeat(512 * 1024 + 1) });
  assert.throws(() => movePreview(deps, entry.id, null), /too long/);
});

test('an error of the disk is not taken for a file that cannot be written', (t) => {
  const { deps, entry } = setup(t, { 'CLAUDE.md': '' });
  t.mock.method(fs, 'statSync', () => {
    throw Object.assign(new Error('EIO'), { code: 'EIO' });
  });
  assert.throws(() => movePreview(deps, entry.id, null), /EIO/);
});

test('a repository’s entry is written in its folders, one that holds everywhere in any project’s', (t) => {
  const one = setup(t, { 'CLAUDE.md': '' }, { repository: REPO });
  assert.equal(movePreview(one.deps, one.entry.id, null).file, noteFile(one.folder));
  const other = setup(t, { 'CLAUDE.md': '' }, {});
  // Both projects have the folder: its file is offered once.
  assert.equal(movePreview(other.deps, other.entry.id, null).targets.length, 1);
});

test('two folders with one name are told apart by their whole paths', (t) => {
  const base = folderWith(t, { 'one/shop/CLAUDE.md': '', 'two/shop/CLAUDE.md': '' });
  const { deps, entry } = setup(t);
  const folders = [path.join(base, 'one/shop'), path.join(base, 'two/shop')];
  const { targets } = movePreview({ ...deps, foldersOf: () => folders }, entry.id, null);
  assert.deepEqual(
    targets.map((one) => one.label),
    folders.map((folder) => noteFile(folder)),
  );
});
