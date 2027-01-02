// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts: schedules and the schedules of earlier versions.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

// --- Scheduled tasks ---

test('createSchedule: a project schedule lives under its track, a folder schedule under its cwd', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'Digest' });
    const a = projects.createSchedule({ name: 'Morning', prompt: 'do it', projectId: project.id, trackId: track.id, every: 'day', atHour: 9, atMinute: 0 });
    assert.equal(a.error, undefined);
    assert.equal(a.schedule.trackId, track.id);
    assert.equal(a.schedule.cwd, null, 'project schedules store no cwd');
    assert.equal(a.schedule.enabled, true);
    const b = projects.createSchedule({ name: 'Folder', prompt: 'do it', cwd: t.root, every: '15m' });
    assert.equal(b.error, undefined);
    assert.equal(b.schedule.projectId, null);
    assert.equal(b.schedule.cwd, t.root);
    // Only the project's own schedules ride on its node.
    const node = projects.buildProjectTree(false).projects.find((p) => p.id === project.id);
    assert.deepEqual(
      node.schedules.map((s) => s.name),
      ['Morning'],
    );
    assert.equal(projects.listSchedules().length, 2);
  } finally {
    t.cleanup();
  }
});

test('createSchedule rejects what it cannot run', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    assert.match(projects.createSchedule({ prompt: 'x', projectId: project.id, every: 'day' }).error, /name/i);
    assert.match(projects.createSchedule({ name: 'x', projectId: project.id, every: 'day' }).error, /prompt/i);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: project.id, every: 'fortnight' }).error, /when/i);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: project.id, every: 'day', atHour: 25 }).error, /atHour/);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: project.id, trackId: 'nope', every: 'day' }).error, /Track/);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: 'nope', every: 'day' }).error, /Project/);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', every: 'day' }).error, /folder/i);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', cwd: '/definitely/not/here', every: 'day' }).error, /Not a directory/);
  } finally {
    t.cleanup();
  }
});

test('updateSchedule: timing fields are replaced as a set, a folder schedule has no track, cron is one-way', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { schedule } = projects.createSchedule({ name: 'Weekly', prompt: 'x', projectId: project.id, every: 'week', atHour: 10, atMinute: 30, weekday: 5 });
    const moved = projects.updateSchedule(schedule.id, { every: '15m' });
    assert.equal(moved.schedule.every, '15m');
    assert.equal(moved.schedule.atHour, null, 'old timing does not linger');
    assert.equal(moved.schedule.weekday, null);
    const folder = projects.createSchedule({ name: 'F', prompt: 'x', cwd: t.root, every: 'hour' });
    assert.match(projects.updateSchedule(folder.schedule.id, { trackId: 'any' }).error, /folder schedule/);
    // An imported cron keeps its string until a preset replaces it.
    t.db.rows.schedules.push({ id: 'legacy', name: 'L', projectId: null, trackId: null, cwd: t.root, prompt: 'x', every: 'cron', cron: '*/5 * * * *', enabled: 1, catchUp: 0, created: '2026-09-01T00:00:00.000Z' });
    assert.equal(projects.updateSchedule('legacy', { name: 'Legacy' }).schedule.cron, '*/5 * * * *');
    const replaced = projects.updateSchedule('legacy', { every: 'hour', atMinute: 5 });
    assert.equal(replaced.schedule.cron, null);
    assert.equal(replaced.schedule.every, 'hour');
    assert.equal(projects.updateSchedule('missing', { name: 'x' }).error, 'Schedule not found');
    const before = t.notifications();
    projects.updateSchedule(schedule.id, {});
    assert.equal(t.notifications(), before, 'an empty patch is a no-op');
  } finally {
    t.cleanup();
  }
});

test('dueSchedules: fires at the minute, skips off, done project, done track, and a run still going', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'T' });
    const mk = (name, extra) => projects.createSchedule({ name, prompt: 'x', projectId: project.id, every: 'day', atHour: 9, atMinute: 0, ...extra }).schedule;
    const general = mk('general');
    const inTrack = mk('in track', { trackId: track.id });
    const off = mk('off', { enabled: false });
    const nine = new Date(2026, 8, 9, 9, 0, 0);
    const names = (ids) => ids.map((id) => t.db.getSchedule(id).name).sort();
    assert.deepEqual(names(projects.dueSchedules(nine)), ['general', 'in track']);
    assert.deepEqual(projects.dueSchedules(new Date(2026, 8, 9, 9, 1, 0)), [], 'not at 9:01');
    assert.equal(projects.schedulePausedReason(t.db.getSchedule(off.id)), 'off');
    projects.updateTrack(track.id, { status: 'done' });
    assert.deepEqual(names(projects.dueSchedules(nine)), ['general'], 'a done track pauses its schedule');
    assert.equal(projects.schedulePausedReason(t.db.getSchedule(inTrack.id)), 'track done');
    projects.updateTrack(track.id, { status: 'active' });
    projects.updateProject(project.id, { status: 'done' });
    assert.deepEqual(projects.dueSchedules(nine), [], 'a done project pauses all of them');
    projects.updateProject(project.id, { status: 'active' });
    // Reopening resumed them with nothing stored.
    assert.deepEqual(names(projects.dueSchedules(nine)), ['general', 'in track']);
    projects.recordScheduleRun(general.id, 'sess-1');
    assert.deepEqual(names(projects.dueSchedules(nine, (id) => id === 'sess-1')), ['in track'], 'still working: skipped');
    assert.deepEqual(names(projects.dueSchedules(nine, () => false)), ['general', 'in track'], 'finished: fires again');
    assert.deepEqual(t.db.rows.meta.get('sess-1').scheduleId, general.id, 'the session remembers its schedule');
  } finally {
    t.cleanup();
  }
});

test('resolveScheduleLaunch runs where the track starts, and a folder schedule in its folder', async () => {
  const t = setup();
  try {
    const sub = path.join(t.root, 'sub');
    fs.mkdirSync(sub);
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'T', cwd: path.join(project.root), cli: 'codex' });
    const s = projects.createSchedule({ name: 'x', prompt: 'go', projectId: project.id, trackId: track.id, every: 'hour' }).schedule;
    const launch = projects.resolveScheduleLaunch(s.id);
    assert.equal(launch.target.projectPath, project.root);
    assert.equal(launch.target.projectId, project.id);
    assert.equal(launch.target.trackId, track.id);
    assert.equal(launch.runtime, 'codex', 'the track CLI unless the schedule names one');
    const own = projects.createSchedule({ name: 'y', prompt: 'go', projectId: project.id, trackId: track.id, every: 'hour', cli: 'claude' }).schedule;
    assert.equal(projects.resolveScheduleLaunch(own.id).runtime, 'claude');
    const f = projects.createSchedule({ name: 'f', prompt: 'go', cwd: sub, every: 'hour' }).schedule;
    const fl = projects.resolveScheduleLaunch(f.id);
    assert.equal(fl.target.projectPath, sub);
    assert.equal(fl.target.projectId, null);
    assert.equal(projects.resolveScheduleLaunch('missing').error, 'Schedule not found');
  } finally {
    t.cleanup();
  }
});

test('schedule configuration stays per CLI while inherited project folders and track CLIs move', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Configured schedules' });
    const sub = path.join(project.root, 'working');
    fs.mkdirSync(sub);
    const { track } = projects.createTrack(project.id, { name: 'Run', cli: 'claude' });
    const sessionConfig = { claude: { permissionMode: null, chrome: false }, codex: { codexModel: 'saved-model' } };
    const { schedule } = projects.createSchedule({ name: 'Configured', prompt: 'Do it', every: 'hour', projectId: project.id, trackId: track.id, sessionConfig });
    assert.deepEqual(schedule.sessionConfig, sessionConfig);
    let launch = projects.resolveScheduleLaunch(schedule.id);
    assert.equal(launch.target.projectPath, project.root);
    assert.equal(launch.runtime, 'claude');
    projects.updateProject(project.id, { defaultCwd: sub });
    launch = projects.resolveScheduleLaunch(schedule.id);
    assert.equal(launch.target.projectPath, sub, 'track without a cwd follows the project default');
    projects.updateTrack(track.id, { cwd: project.root, cli: 'codex' });
    launch = projects.resolveScheduleLaunch(schedule.id);
    assert.equal(launch.target.projectPath, project.root);
    assert.equal(launch.runtime, 'codex');
    assert.deepEqual(launch.schedule.sessionConfig, sessionConfig, 'a CLI change preserves both sets of custom settings');
    const preview = projects.resolveScheduleContext({ projectId: project.id, trackId: track.id });
    assert.deepEqual(preview.target, launch.target);
    assert.equal(preview.runtime, launch.runtime);
    const updated = projects.updateSchedule(schedule.id, { sessionConfig: { codex: sessionConfig.codex } });
    assert.deepEqual(updated.schedule.sessionConfig, { codex: sessionConfig.codex }, 'resetting Claude keeps Codex choices');
    assert.match(projects.updateSchedule(schedule.id, { sessionConfig: { codex: { permissionMode: 'plan' } } }).error, /Unsupported codex setting/);
    assert.match(projects.updateSchedule(schedule.id, { sessionConfig: { claude: { chrome: 'false' } } }).error, /on or off/);
    assert.match(projects.updateSchedule(schedule.id, { sessionConfig: { claude: { runtime: 'codex' } } }).error, /Unsupported/);
    assert.deepEqual(projects.updateSchedule(schedule.id, { name: 'Renamed' }).schedule.sessionConfig, { codex: sessionConfig.codex });
  } finally {
    t.cleanup();
  }
});

test('deleting a track moves its schedules to General; deleting the project removes them', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'T' });
    const s = projects.createSchedule({ name: 'x', prompt: 'go', projectId: project.id, trackId: track.id, every: 'hour' }).schedule;
    projects.deleteTrack(track.id);
    assert.equal(t.db.getSchedule(s.id).trackId, null);
    assert.equal(projects.deleteSchedule('missing').error, 'Schedule not found');
    assert.equal(projects.deleteSchedule(s.id).ok, true);
    assert.equal(t.db.getSchedule(s.id), null);
  } finally {
    t.cleanup();
  }
});

test('importLegacySchedules: one folder schedule per file, pointing at the file, once', async () => {
  const t = setup();
  try {
    const scanned = [
      { filePath: path.join(t.root, '.claude/commands/schedule-hn.md'), projectPath: t.root, name: 'HN', cron: '*/5 * * * *', enabled: false },
      { filePath: path.join(t.root, '.claude/commands/schedule-hourly.md'), projectPath: t.root, name: 'Hourly', cron: '0 * * * *', enabled: true },
      { filePath: '/gone/.claude/commands/schedule-x.md', projectPath: '/gone', name: 'Gone', cron: '0 * * * *', enabled: true },
    ];
    assert.equal(projects.importLegacySchedules(scanned), 2, 'a folder that no longer exists is skipped');
    const rows = projects.listSchedules();
    const hn = rows.find((r) => r.name === 'HN');
    assert.equal(hn.every, 'cron');
    assert.equal(hn.cron, '*/5 * * * *', 'no preset fits: the cron is kept');
    assert.equal(hn.enabled, false, 'a disabled file imports as off');
    assert.equal(hn.projectId, null);
    assert.equal(hn.cwd, t.root);
    assert.equal(hn.sourceFile, scanned[0].filePath);
    assert.match(hn.prompt, /Read that file/);
    assert.ok(hn.prompt.includes(scanned[0].filePath));
    const hourly = rows.find((r) => r.name === 'Hourly');
    assert.equal(hourly.every, 'hour', 'a cron a preset fits becomes that preset');
    assert.equal(hourly.atMinute, 0);
    assert.equal(hourly.cron, null);
    assert.equal(projects.importLegacySchedules(scanned), 0, 'never twice');
    assert.equal(projects.listSchedules().length, 2);
    assert.equal(projects.deleteSchedule(hn.id).ok, true);
    assert.equal(projects.importLegacySchedules(scanned), 0, 'deleted schedules do not return');
    assert.equal(projects.listSchedules().length, 1);
  } finally {
    t.cleanup();
  }
});

test('legacy schedules retry after empty and partial scans without repeating successful imports', () => {
  const t = setup();
  try {
    // A build that used the global flag may have recorded an incomplete scan.
    t.db.setSetting('schedules_imported_from_files', { at: '2026-09-01T00:00:00Z', count: 0 });
    assert.equal(projects.importLegacySchedules([]), 0);
    const offline = path.join(t.root, 'offline');
    const scanned = [
      { filePath: path.join(t.root, 'schedule-ready.md'), projectPath: t.root, cron: '0 * * * *' },
      { filePath: path.join(offline, 'schedule-later.md'), projectPath: offline, cron: '0 9 * * *' },
    ];
    assert.equal(projects.importLegacySchedules([...scanned, scanned[0]]), 1, 'duplicates in one scan import once');
    const ready = projects.listSchedules()[0];
    projects.updateSchedule(ready.id, { name: 'Edited task', enabled: false });
    fs.mkdirSync(offline);
    // The next launch discovers the previously unavailable folder.
    projects.init({ db: t.db, log: { info() {}, error() {} } });
    assert.equal(projects.importLegacySchedules(scanned), 1);
    assert.equal(projects.listSchedules().length, 2);
    assert.equal(t.db.getSchedule(ready.id).name, 'Edited task');
    assert.equal(t.db.getSchedule(ready.id).enabled, 0);
    assert.equal(projects.importLegacySchedules(scanned), 0);
  } finally {
    t.cleanup();
  }
});

test('legacy CLI settings survive import, editing and launch without inheriting folder overrides', () => {
  const t = setup();
  try {
    const config = require(srcPaths.file('public/session-config'));
    const claude = require(srcPaths.file('harnesses/claude'));
    const { parseFrontmatter } = require(srcPaths.file('schedule-runner'));
    const { meta } = parseFrontmatter(`---
cron: 0 * * * *
cli:
  permission-mode: dontAsk
  allowed-tools: Read,Bash(git status:*)
  append-system-prompt: Follow the task instructions exactly.
  add-dirs: /one, /two
  model: old-model
  max-budget-usd: 2.50
---
Do the task.`);
    const source = { filePath: path.join(t.root, 'schedule-custom.md'), projectPath: t.root, ...meta };
    assert.equal(projects.importLegacySchedules([source]), 1);
    const row = projects.listSchedules()[0];
    assert.equal(row.cli, 'claude');
    const saved = row.sessionConfig.claude;
    assert.equal(saved.permissionMode, 'dontAsk');
    assert.equal(saved.allowedTools, 'Read,Bash(git status:*)');
    assert.equal(saved.appendSystemPrompt, meta.cli['append-system-prompt']);
    assert.equal(saved.addDirs, '/one, /two');
    assert.equal(saved.model, 'old-model', 'the old runner passed --model, so the model carries over');
    assert.equal(saved.effort, '', 'effort did not exist before, so it is pinned unset');
    assert.equal(saved.maxBudgetUsd, undefined, 'budget is deliberately omitted');
    const options = config.resolveOptions(
      'claude',
      {
        permissionMode: 'bypassPermissions',
        dangerouslySkipPermissions: true,
        worktree: true,
        worktreeName: 'new-default',
        chrome: true,
        mcpEmulation: true,
        preLaunchCmd: 'other-prefix',
        addDirs: '/other',
        allowedTools: 'Bash',
        appendSystemPrompt: 'other instructions',
        model: 'folder-model',
        effort: 'max',
      },
      saved,
    );
    assert.deepEqual(options, { ...saved, claudeConfigDir: '' }, "all previous launch defaults are explicitly pinned; the Claude account is the project's");
    const args = claude.buildLaunchArgs({ sessionId: 'imported', isNew: true, options: { ...options, initialPrompt: row.prompt, scheduleId: row.id } });
    assert.equal(args[args.indexOf('--model') + 1], 'old-model');
    assert.ok(!args.includes('--effort'), 'a folder effort does not reach an imported schedule');
    assert.ok(!args.includes('--print'));
    assert.ok(!args.includes('--max-budget-usd'));
    assert.ok(!args.includes('--worktree'));
    assert.ok(!args.includes('--chrome'));
    assert.ok(!args.includes('--dangerously-skip-permissions'));
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
    assert.equal(args[args.indexOf('--allowedTools') + 1], saved.allowedTools);
    assert.equal(args[args.indexOf('--append-system-prompt') + 1], saved.appendSystemPrompt);
    assert.deepEqual(args.slice(args.indexOf('--add-dir'), args.indexOf('--add-dir') + 4), ['--add-dir', '/one', '--add-dir', '/two']);
    assert.equal(args.at(-1), row.prompt);
    assert.deepEqual(projects.updateSchedule(row.id, { sessionConfig: row.sessionConfig }).schedule.sessionConfig, row.sessionConfig);
    projects.updateSchedule(row.id, { sessionConfig: { claude: { permissionMode: 'plan' } } });
    assert.equal(projects.importLegacySchedules([source]), 0);
    assert.deepEqual(projects.listSchedules()[0].sessionConfig, { claude: { permissionMode: 'plan' } });
  } finally {
    t.cleanup();
  }
});

test('legacy omitted options preserve old defaults and invalid settings retry independently', () => {
  const t = setup();
  try {
    const defaults = { filePath: path.join(t.root, 'schedule-defaults.md'), projectPath: t.root, cron: '0 * * * *' };
    const bad = { ...defaults, filePath: path.join(t.root, 'schedule-bad.md'), cli: { 'permission-mode': 'invalid' } };
    const explicitDefault = { ...defaults, filePath: path.join(t.root, 'schedule-explicit.md'), cli: { 'permission-mode': 'default' } };
    assert.equal(projects.importLegacySchedules([bad, defaults, explicitDefault]), 2);
    const row = projects.listSchedules().find((s) => s.sourceFile === defaults.filePath);
    assert.equal(row.sessionConfig.claude.permissionMode, 'acceptEdits');
    assert.equal(row.sessionConfig.claude.allowedTools, 'Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch');
    assert.equal(projects.listSchedules().find((s) => s.sourceFile === explicitDefault.filePath).sessionConfig.claude.permissionMode, 'default', 'Manual is a mode of its own');
    assert.ok(!t.db.getImportedScheduleFiles().includes(bad.filePath));
    bad.cli['permission-mode'] = 'plan';
    assert.equal(projects.importLegacySchedules([bad, defaults]), 1, 'fixed files can be retried');
  } finally {
    t.cleanup();
  }
});
