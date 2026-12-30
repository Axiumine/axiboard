// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Characterization of schedule-runner: pins the output of parseFrontmatter,
// cronMatches and scanSchedules today, so the TypeScript port keeps it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const runner = require(srcPaths.file('schedule-runner'));

test('schedule-runner exports the same names', () => {
  assert.deepEqual(Object.keys(runner), ['parseFrontmatter', 'cronMatches', 'scanSchedules']);
});

test('parseFrontmatter: no frontmatter gives the trimmed body', () => {
  assert.deepEqual(runner.parseFrontmatter('  hello\n'), { meta: {}, body: 'hello' });
});

test('parseFrontmatter: flat keys, nested keys, comments and the body', () => {
  const text = '---\nname: Daily\ncron: 0 9 * * 1-5\ncli:\n  model: opus\n  # skipped: yes\n  effort: high\nenabled: false\n---\n\nDo it.\n';
  assert.deepEqual(runner.parseFrontmatter(text), {
    meta: { name: 'Daily', cron: '0 9 * * 1-5', enabled: 'false', cli: { model: 'opus', effort: 'high' } },
    body: 'Do it.',
  });
});

test('parseFrontmatter: a key named as a part of every object is a name as any other, and changes no object of the app', () => {
  const { meta } = runner.parseFrontmatter('---\n__proto__:\n  polluted: yes\nconstructor:\n  polluted: yes\ncli:\n  __proto__: x\nname: n\n---\nbody');
  assert.equal(Reflect.get({}, 'polluted'), undefined);
  assert.equal(Reflect.get(Object, 'polluted'), undefined);
  assert.equal(Object.getPrototypeOf(meta), Object.prototype);
  assert.deepEqual(Object.keys(meta), ['name', '__proto__', 'constructor', 'cli']);
  assert.deepEqual(Object.entries(meta.cli), [['__proto__', 'x']]);
});

test('parseFrontmatter: an empty key with no nested lines leaves no entry', () => {
  assert.deepEqual(runner.parseFrontmatter('---\nempty:\nname: x\n---\nbody'), { meta: { name: 'x' }, body: 'body' });
});

test('parseFrontmatter: a line with a line break left in it, or with no key, adds nothing', () => {
  const text = '---\nname: x\r\ncron: daily\ncli:\n :no key\n  model: opus\r\n  effort: high\n: nothing\nplain\n---\nbody';
  assert.deepEqual(runner.parseFrontmatter(text), { meta: { cron: 'daily', cli: { effort: 'high' } }, body: 'body' });
});

test('cronMatches: fields, ranges, lists, steps and bad input', () => {
  const at = new Date(2026, 0, 5, 9, 30); // Monday 5 Jan 2026 09:30
  assert.equal(runner.cronMatches('* * * * *', at), true);
  assert.equal(runner.cronMatches('30 9 * * *', at), true);
  assert.equal(runner.cronMatches('31 9 * * *', at), false);
  assert.equal(runner.cronMatches('*/15 * * * *', at), true);
  assert.equal(runner.cronMatches('*/7 * * * *', at), false);
  assert.equal(runner.cronMatches('0,30 8-10 * * 1-5', at), true);
  assert.equal(runner.cronMatches('30 9 5 1 1', at), true);
  assert.equal(runner.cronMatches('30 9 6 1 *', at), false);
  assert.equal(runner.cronMatches('30 9 * 2 *', at), false);
  assert.equal(runner.cronMatches('30 9 * * 0,6', at), false);
  assert.equal(runner.cronMatches('  30   9 * * *  ', at), true);
  assert.equal(runner.cronMatches('30 9 * *', at), false);
  assert.equal(runner.cronMatches('30 9 * * * *', at), false);
});

test('scanSchedules reads schedule-*.md of every project under ~/.claude/projects', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sched-char-'));
  try {
    const project = path.join(home, 'work', 'demo');
    const commands = path.join(project, '.claude', 'commands');
    fs.mkdirSync(commands, { recursive: true });
    fs.writeFileSync(path.join(commands, 'schedule-daily.md'), '---\nname: Daily\ncron: 0 9 * * *\ncli:\n  model: opus\n---\nRun the report.\n');
    fs.writeFileSync(path.join(commands, 'schedule-off.md'), '---\ncron: 0 1 * * *\nenabled: false\nslug: custom\n---\nOff.\n');
    fs.writeFileSync(path.join(commands, 'schedule-nocron.md'), '---\nname: x\n---\nNo cron.\n');
    fs.writeFileSync(path.join(commands, 'schedule-nobody.md'), '---\ncron: * * * * *\n---\n');
    fs.writeFileSync(path.join(commands, 'other.md'), '---\ncron: * * * * *\n---\nNot a schedule.\n');
    const folder = path.join(home, '.claude', 'projects', '-work-demo');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 's.jsonl'), 'not json\n' + JSON.stringify({ cwd: project }) + '\n');
    // A folder whose transcripts name no cwd is skipped.
    fs.mkdirSync(path.join(home, '.claude', 'projects', '-nowhere'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'projects', '-nowhere', 'a.jsonl'), '{}\n');
    fs.writeFileSync(path.join(home, '.claude', 'projects', 'loose-file.txt'), 'x');

    const script = `const r = require(${JSON.stringify(srcPaths.file('schedule-runner'))});
      const out = r.scanSchedules().sort((a, b) => a.file.localeCompare(b.file));
      process.stdout.write(JSON.stringify(out));`;
    const res = spawnSync(process.execPath, ['-e', script], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout), [
      {
        file: 'schedule-daily.md',
        filePath: path.join(commands, 'schedule-daily.md'),
        projectPath: project,
        folder: '-work-demo',
        name: 'Daily',
        cron: '0 9 * * *',
        enabled: true,
        slug: 'daily',
        cli: { model: 'opus' },
        prompt: 'Run the report.',
      },
      {
        file: 'schedule-off.md',
        filePath: path.join(commands, 'schedule-off.md'),
        projectPath: project,
        folder: '-work-demo',
        name: 'schedule-off.md',
        cron: '0 1 * * *',
        enabled: false,
        slug: 'custom',
        cli: {},
        prompt: 'Off.',
      },
    ]);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('scanSchedules returns [] when there is no projects folder', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sched-char-'));
  try {
    const script = `const r = require(${JSON.stringify(srcPaths.file('schedule-runner'))});
      process.stdout.write(JSON.stringify(r.scanSchedules()));`;
    const res = spawnSync(process.execPath, ['-e', script], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, '[]');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
