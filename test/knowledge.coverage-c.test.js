// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts, one file one graph: the block kept in .cbmignore (new, stale,
// without an end, a link, a folder, tracked by git), where a new .cbmignore is
// kept out of git, and the repositories found inside a folder.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { knowledge, setup, listed } = require('../testing/knowledge-rig');
const { waitUntil } = require('../testing/wait-until');

const START = '# axiboard:managed start (folders with a code graph of their own; kept by Axiboard)';
const END = '# axiboard:managed end';
const isRoot = process.getuid?.() === 0;

const roots = [];
/** A folder of its own under the temp dir, removed after the test. */
function tempDir() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-c-')));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** A project with `outer` and `inner` (inside it) attached; the inner one has a graph. */
function nested({ runGit, innerIndexed = true, extra = {} } = {}) {
  const dir = tempDir();
  const outer = path.join(dir, 'outer');
  const inner = path.join(outer, 'in[ner] ');
  fs.mkdirSync(inner, { recursive: true });
  const rig = setup({
    projects: { p1: [outer, inner] },
    handlers: { list_projects: listed(), index_repository: () => ({ state: 'succeeded' }), check_index_coverage: () => ({ scopes: [] }) },
    over: { runGit, ...extra },
  });
  rig.db.setSetting('knowledge:p1', { enabled: true, names: { [outer]: 'outer', [inner]: 'inner' }, indexed: { [outer]: true, ...(innerIndexed ? { [inner]: true } : {}) } });
  return { ...rig, dir, outer, inner };
}

const index = (rig) => knowledge.index('p1', rig.outer, { wait: true });

// --- the block ---

test('a folder with a graph inside gets the block in a new .cbmignore, with the characters git reads as its own escaped', async () => {
  const rig = nested();
  await index(rig);
  assert.equal(fs.readFileSync(path.join(rig.outer, '.cbmignore'), 'utf8'), `${START}\n/in\\[ner\\]\\ /\n${END}\n`);
});

test('a .cbmignore that is not UTF-8 gets the block with the bytes of its own rules as they were', async () => {
  const rig = nested();
  const file = path.join(rig.outer, '.cbmignore');
  write(file, Buffer.from('r\xe9sum\xe9/\n', 'latin1'));
  await index(rig);
  assert.deepEqual(fs.readFileSync(file), Buffer.from(`r\xe9sum\xe9/\n\n${START}\n/in\\[ner\\]\\ /\n${END}\n`, 'latin1'));
});

test('the block goes after the rules of the user, replaces an old one, and is the last thing in the file', async () => {
  const rig = nested();
  const file = path.join(rig.outer, '.cbmignore');
  write(file, `*.log\n\n${START}\n/old/\n${END}\n`);
  await index(rig);
  assert.equal(fs.readFileSync(file, 'utf8'), `*.log\n\n${START}\n/in\\[ner\\]\\ /\n${END}\n`);
  // The same again: nothing to change.
  const before = fs.statSync(file).mtimeMs;
  await index(rig);
  assert.equal(fs.statSync(file).mtimeMs, before);
});

test('a block without its end is taken to the end of the file', async () => {
  const rig = nested();
  const file = path.join(rig.outer, '.cbmignore');
  write(file, `keep-me\n${START}\n/stale/\n/more/`);
  await index(rig);
  assert.equal(fs.readFileSync(file, 'utf8'), `keep-me\n\n${START}\n/in\\[ner\\]\\ /\n${END}\n`);
});

test('the block goes when nothing is left out, and the file with it when it held nothing else', async () => {
  const kept = nested({ innerIndexed: false });
  const file = path.join(kept.outer, '.cbmignore');
  write(file, `*.log\n${START}\n/old/\n${END}\n`);
  await index(kept);
  assert.equal(fs.readFileSync(file, 'utf8'), '*.log\n');
  const emptied = nested({ innerIndexed: false });
  const alone = path.join(emptied.outer, '.cbmignore');
  write(alone, `${START}\n/old/\n${END}\n`);
  await index(emptied);
  assert.equal(fs.existsSync(alone), false);
  const none = nested({ innerIndexed: false });
  await index(none);
  assert.equal(fs.existsSync(path.join(none.outer, '.cbmignore')), false);
});

test('a .cbmignore that is a link is left alone, and the overlap is what is reported', async () => {
  const rig = nested();
  const target = path.join(rig.dir, 'shared-rules');
  write(target, '*.tmp\n');
  fs.symlinkSync(target, path.join(rig.outer, '.cbmignore'));
  await index(rig);
  assert.equal(fs.readFileSync(target, 'utf8'), '*.tmp\n');
  const without = nested({ innerIndexed: false });
  fs.symlinkSync(target, path.join(without.outer, '.cbmignore'));
  await index(without);
  assert.equal(fs.readFileSync(target, 'utf8'), '*.tmp\n');
});

test('a .cbmignore that cannot be read is left alone', async () => {
  const rig = nested();
  fs.mkdirSync(path.join(rig.outer, '.cbmignore'));
  await index(rig);
  assert.equal(fs.statSync(path.join(rig.outer, '.cbmignore')).isDirectory(), true);
});

test("a .cbmignore that git tracks is the team's: it is not written, with or without something to leave out", async () => {
  const asked = [];
  const runGit = async (cwd, args) => {
    asked.push(args[0]);
    return args[0] === 'ls-files' ? 'x' : null;
  };
  const rig = nested({ runGit });
  fs.mkdirSync(path.join(rig.outer, '.git'));
  write(path.join(rig.outer, '.cbmignore'), '*.log\n');
  await index(rig);
  assert.equal(fs.readFileSync(path.join(rig.outer, '.cbmignore'), 'utf8'), '*.log\n');
  const without = nested({ runGit, innerIndexed: false });
  fs.mkdirSync(path.join(without.outer, '.git'));
  write(path.join(without.outer, '.cbmignore'), `${START}\n/x/\n${END}\n`);
  await index(without);
  assert.equal(fs.readFileSync(path.join(without.outer, '.cbmignore'), 'utf8'), `${START}\n/x/\n${END}\n`);
  assert.ok(asked.includes('ls-files'));
});

// --- a new .cbmignore in a repository ---

/** A git that answers by what is asked: `answers` by the first argument. */
const git = (answers) => async (cwd, args) => (typeof answers[args[0]] === 'function' ? answers[args[0]](args) : (answers[args[0]] ?? null));

test('a .cbmignore made in a repository is kept out of its changes through info/exclude', async () => {
  const rig = nested({ runGit: git({ 'check-ignore': null, 'rev-parse': '.git/info/exclude\n' }) });
  fs.mkdirSync(path.join(rig.outer, '.git'));
  await index(rig);
  const exclude = path.join(rig.outer, '.git', 'info', 'exclude');
  assert.equal(fs.readFileSync(exclude, 'utf8'), '# codebase-memory-mcp rules, kept by Axiboard\n/.cbmignore\n');
  const second = nested({ runGit: git({ 'check-ignore': null, 'rev-parse': '.git/info/exclude' }) });
  write(path.join(second.outer, '.git', 'info', 'exclude'), '*.swp');
  await index(second);
  assert.equal(fs.readFileSync(path.join(second.outer, '.git', 'info', 'exclude'), 'utf8'), '*.swp\n# codebase-memory-mcp rules, kept by Axiboard\n/.cbmignore\n');
});

test('nothing is added to info/exclude when git already ignores the file, has no such file, or already lists it', async () => {
  const cases = [
    ['ignored already', git({ 'check-ignore': '', 'rev-parse': '.git/info/exclude' }), null],
    ['no exclude path', git({ 'check-ignore': null, 'rev-parse': '  ' }), null],
    ['git said nothing', git({ 'check-ignore': null, 'rev-parse': null }), null],
    ['listed with a slash', git({ 'check-ignore': null, 'rev-parse': '.git/info/exclude' }), 'a\n/.cbmignore\n'],
    ['listed plain', git({ 'check-ignore': null, 'rev-parse': '.git/info/exclude' }), '.cbmignore'],
  ];
  for (const [label, runGit, existing] of cases) {
    const rig = nested({ runGit });
    const exclude = path.join(rig.outer, '.git', 'info', 'exclude');
    if (existing !== null) write(exclude, existing);
    else fs.mkdirSync(path.join(rig.outer, '.git'));
    await index(rig);
    assert.equal(fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : null, existing, label);
    assert.ok(fs.existsSync(path.join(rig.outer, '.cbmignore')), label);
  }
});

test('a git that fails while the file is kept out of the changes does not stop the index', async () => {
  const rig = nested({
    runGit: async (cwd, args) => {
      if (args[0] === 'check-ignore') throw new Error('git crashed');
      return null;
    },
  });
  fs.mkdirSync(path.join(rig.outer, '.git'));
  const job = (await index(rig)).job;
  assert.equal(job.state, 'succeeded');
  assert.ok(fs.existsSync(path.join(rig.outer, '.cbmignore')));
});

test('the plan backup folder of a project stays out of its graph, and a folder whose rules cannot be written is only warned about', async () => {
  const warned = [];
  const rig = nested({ innerIndexed: false, extra: { log: { warn: (...a) => warned.push(a) } } });
  fs.mkdirSync(path.join(rig.outer, '.axiboard-backup'));
  await index(rig);
  assert.equal(fs.readFileSync(path.join(rig.outer, '.cbmignore'), 'utf8'), `${START}\n/.axiboard-backup/\n${END}\n`);
  if (!isRoot) {
    const locked = nested({ extra: { log: { warn: (...a) => warned.push(a) } } });
    fs.chmodSync(locked.outer, 0o500);
    try {
      await knowledge.index('p1', locked.outer, { wait: true });
    } finally {
      fs.chmodSync(locked.outer, 0o700);
    }
    assert.ok(warned.some((w) => w[0] === '[knowledge] could not update .cbmignore'));
  }
});

test('reconcileExclusions rewrites the block of every indexed folder, reads again the ones that changed, and names the project that has a name', async () => {
  const rig = nested();
  const reads = [];
  rig.client.handlers.index_repository = (args) => {
    reads.push(args.repo_path);
    return { state: 'succeeded' };
  };
  const result = await knowledge.reconcileExclusions();
  assert.deepEqual(result, { ok: true, refreshed: [rig.outer] });
  assert.equal(fs.readFileSync(path.join(rig.outer, '.cbmignore'), 'utf8'), `${START}\n/in\\[ner\\]\\ /\n${END}\n`);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(reads.includes(rig.outer));
  assert.ok(rig.events.some((e) => e.reason === 'exclusions' && e.folderPath === rig.outer));
  assert.deepEqual(await knowledge.reconcileExclusions(), { ok: true, refreshed: [] });
});

test('reconcileExclusions asks the first project when none of them has named the folder, and warns about one it cannot write', async () => {
  const warned = [];
  const rig = nested({ extra: { log: { warn: (...a) => warned.push(a) } } });
  rig.db.setSetting('knowledge:p1', { enabled: true, indexed: { [rig.outer]: true, [rig.inner]: true } });
  await knowledge.reconcileExclusions();
  assert.equal(fs.existsSync(path.join(rig.outer, '.cbmignore')), true);
  await waitUntil(() => rig.client.calls.some((c) => c.tool === 'index_repository'));
  assert.equal(
    rig.client.calls.some((c) => c.tool === 'index_repository' && c.args.repo_path === rig.outer),
    true,
  );
  assert.equal(knowledge.settingsFor('p1').names[rig.outer], 'outer', 'the folder was named for the first project');
  if (!isRoot) {
    const locked = nested({ extra: { log: { warn: (...a) => warned.push(a) } } });
    write(path.join(locked.outer, '.cbmignore'), `${START}\n/old/\n${END}\n`);
    fs.chmodSync(path.join(locked.outer, '.cbmignore'), 0o400);
    fs.chmodSync(locked.outer, 0o500);
    try {
      await knowledge.reconcileExclusions();
    } finally {
      fs.chmodSync(locked.outer, 0o700);
    }
    assert.ok(warned.some((w) => w[0] === '[knowledge] could not update .cbmignore' && w[1] === locked.outer));
  }
});

test('without a git of its own to ask, the module runs the git program, and what it prints or fails with is read as text', async () => {
  const real = childProcess.execFile;
  const runs = [];
  const answers = {
    'check-ignore': [new Error('exit 1')],
    'rev-parse': [null, '.git/info/exclude\n'],
  };
  childProcess.execFile = (bin, args, options, callback) => {
    runs.push([bin, args[0], options.cwd]);
    // The first rev-parse prints the path; the later ones print nothing at all.
    const answer = args[0] === 'rev-parse' && runs.filter((r) => r[1] === 'rev-parse').length > 1 ? [null, undefined] : answers[args[0]];
    callback(...answer);
  };
  try {
    const rig = nested({ runGit: undefined });
    fs.mkdirSync(path.join(rig.outer, '.git'));
    await index(rig);
    assert.deepEqual(
      runs.slice(0, 2).map((r) => r.slice(0, 2).join(' ')),
      ['git check-ignore', 'git rev-parse'],
    );
    assert.ok(runs.every((r) => r[2] === rig.outer));
    assert.equal(fs.readFileSync(path.join(rig.outer, '.git', 'info', 'exclude'), 'utf8'), '# codebase-memory-mcp rules, kept by Axiboard\n/.cbmignore\n');
    // A git that prints nothing: no common dir is known, no submodule either.
    assert.deepEqual((await knowledge.findModules(rig.outer)).modules, []);
  } finally {
    childProcess.execFile = real;
  }
});
