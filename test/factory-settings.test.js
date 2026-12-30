// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the software factory (src/common/factory/settings.ts): the
// defaults, and what any stored or sent value is turned into.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { matchesGlob } = require(paths.file('src/common/factory/escalation'));
const { autonomyOfSettings, autopilotConsent, DEFAULT_MAX_CONCURRENCY, defaultFactorySettings, defaultFolderSettings, effectiveProtectedPaths, normalizeFactorySettings, raisesAutonomy, resourceLimits } = require(paths.file('src/common/factory/settings'));
const { maxConcurrencyOf } = require(paths.file('shared/src/factory-settings'));
const { allRepositoryProtectedPaths, builtInProtectedPaths, repositoryProtectedDirs, repositoryProtectedPaths } = require(paths.file('src/common/factory/protected-paths'));

/** What normalizing nothing gives: the defaults, with the autonomy their level and autopilot stand for. */
const normalizedDefaults = () => ({ ...defaultFactorySettings(), autonomy: 'assisted' });

test('the defaults are the contract', () => {
  const settings = defaultFactorySettings();
  assert.equal(settings.enabled, false);
  assert.equal(settings.level, 'pr');
  assert.equal(settings.autopilot, false);
  assert.equal(settings.paused, undefined);
  assert.equal(settings.issueLabel, 'factory');
  assert.deepEqual(settings.trustedBots, []);
  assert.equal(settings.autonomy, undefined, 'the autonomy follows from the level and the autopilot: normalizing writes it');
  assert.equal(settings.concurrency, 3);
  assert.equal(settings.maxConcurrency, 8);
  assert.deepEqual(settings.resources, { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 });
  assert.equal(settings.gantt, true);
  assert.equal(settings.maxRounds, 3);
  assert.equal(settings.dailyJobs, 5);
  assert.equal(settings.quotaPausePercent, 80);
  assert.equal(settings.runWithoutQuota, false);
  assert.equal(settings.hours, null);
  assert.deepEqual(settings.models, { intake: 'opus', spec: 'opus', build: 'sonnet', approve: 'opus' });
  assert.deepEqual(settings.budgets, { judgeUsd: 2, buildUsd: 10 });
  assert.deepEqual(settings.folders, {});
  const folder = defaultFolderSettings();
  assert.equal(folder.baseBranch, '');
  assert.equal(folder.commitStyle, 'free');
  assert.equal(folder.checkCommand, '');
  assert.equal(folder.setupCommand, '');
  assert.equal(folder.worktreeGraph, false, 'the code graph of a worktree is off until a folder asks for it');
  assert.deepEqual(folder.protectedPaths, [], 'a folder starts with no paths of its own: the built-in ones are not copied into it');
});

test('the built-in protected paths cover what judges a branch and what keeps the rules, in any repository', () => {
  const builtIn = builtInProtectedPaths();
  for (const path of ['.cbmignore', '**/tsconfig*.json', '**/eslint.config.*', '**/.eslintrc*', '**/vitest.config.*', '**/jest.config.*', '**/.c8rc.json', '**/knip.json', '**/.dependency-cruiser.cjs', '.githooks/**', '.github/**', '.claude/**', '.codex/**', 'eslint-suppressions.json']) {
    assert.ok(builtIn.includes(path), path);
  }
  const hit = (file) => builtIn.some((glob) => matchesGlob(file, glob));
  for (const file of ['tsconfig.base.json', 'tsconfig.json', 'eslint.config.mjs', 'vitest.config.mts', '.cbmignore']) assert.ok(hit(file), file);
  for (const file of ['package.json', 'src/a.ts', 'src/Makefile.md', 'docs/pytest.md']) assert.ok(!hit(file), file);
});

test("the built-in list names nothing that only Axiboard's own repository has", () => {
  const builtIn = builtInProtectedPaths();
  for (const own of ['.*-baseline.json', 'scripts/hooks.ts', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts']) {
    assert.ok(!builtIn.includes(own), own);
  }
  assert.deepEqual(builtInProtectedPaths(), builtIn);
  builtInProtectedPaths().push('x');
  assert.ok(!builtInProtectedPaths().includes('x'), 'every call gives a fresh list');
});

test('local.sh is protected in every repository, tracked or not: the Preload file sessions source can never be added by a branch', () => {
  assert.ok(builtInProtectedPaths().includes('local.sh'));
  assert.ok(effectiveProtectedPaths({ protectedPaths: [] }).includes('local.sh'));
  const saved = normalizeFactorySettings({ folders: { '/r': { protectedPaths: ['.github/**', 'local.sh', 'docs/**'] } } });
  assert.deepEqual(saved.folders['/r'].protectedPaths, ['docs/**']);
  assert.ok(effectiveProtectedPaths(saved.folders['/r']).includes('local.sh'), 'an entry an earlier build saved still applies, as a built-in one');
});

test('the configuration of the tools that check the code is protected at any depth, and so are the files that define the detected check commands', () => {
  const protectedPaths = builtInProtectedPaths();
  const hit = (file) => protectedPaths.some((glob) => matchesGlob(file, glob));
  for (const file of [
    'companion/tsconfig.json',
    'companion/eslint.config.js',
    'companion/.c8rc.json',
    'packages/a/vitest.config.ts',
    'packages/a/jest.config.js',
    'apps/web/knip.json',
    'Makefile',
    'GNUmakefile',
    'sub/Makefile',
    'pytest.ini',
    'tox.ini',
    'setup.cfg',
    'conftest.py',
    'tests/conftest.py',
    'svc/pytest.ini',
    '.cargo/config.toml',
    'svc/.cargo/config.toml',
  ])
    assert.ok(hit(file), file);
});

test("the built-in protected paths always apply: the folder's own list is added to them, once", () => {
  const builtIn = builtInProtectedPaths();
  assert.deepEqual(effectiveProtectedPaths({ protectedPaths: [] }), builtIn);
  const own = effectiveProtectedPaths({ protectedPaths: ['docs/**', '.github/**', 'deploy.sh'] });
  assert.deepEqual(own, [...builtIn, 'docs/**', 'deploy.sh']);
});

test('the files only some repositories have are protected where the repository has them, and nowhere else', () => {
  assert.deepEqual(repositoryProtectedDirs().sort(), ['', 'scripts', 'shared/src']);
  const axiboard = ['README.md', 'local.sh', '.code-caps-baseline.json', '.strict-types-baseline.json', 'scripts/hooks.ts', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts'];
  assert.deepEqual(repositoryProtectedPaths(axiboard).sort(), ['.*-baseline.json', 'scripts/hooks.ts', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts']);
  assert.deepEqual(repositoryProtectedPaths(['README.md', 'src/local.sh', 'scripts/build.ts', 'baseline.json', 'shared/src/other.ts']), []);
  assert.deepEqual(repositoryProtectedPaths(['.code-caps-baseline.json']), ['.*-baseline.json']);
  assert.deepEqual(repositoryProtectedPaths([]), []);
  assert.deepEqual(allRepositoryProtectedPaths().sort(), ['.*-baseline.json', 'scripts/hooks.ts', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts']);
  const hit = (file) => allRepositoryProtectedPaths().some((glob) => matchesGlob(file, glob));
  for (const file of ['.code-caps-baseline.json', 'scripts/hooks.ts']) assert.ok(hit(file), file);
});

test('paused is kept only when it is true', () => {
  assert.equal(normalizeFactorySettings({ paused: true }).paused, true);
  for (const paused of [false, 'true', 1, null]) assert.equal('paused' in normalizeFactorySettings({ paused }), false);
});

test('every call of the defaults is a fresh object', () => {
  defaultFactorySettings().trustedBots.push('x');
  defaultFolderSettings().protectedPaths.push('x');
  assert.deepEqual(defaultFactorySettings().trustedBots, []);
  assert.deepEqual(defaultFolderSettings().protectedPaths, []);
});

test('anything that is not an object gives the defaults', () => {
  for (const raw of [null, undefined, 3, 'text', true, [], [1]]) {
    assert.deepEqual(normalizeFactorySettings(raw), normalizedDefaults());
  }
});

test('a complete valid value is kept as it is', () => {
  const full = {
    enabled: true,
    enabledAt: '2026-12-01T10:00:00.000Z',
    autonomy: 'merge',
    level: 'merge',
    mergeConsentAt: '2026-12-02T10:00:00.000Z',
    unprotectedConsentAt: '2026-12-03T10:00:00.000Z',
    autopilot: true,
    autopilotConsentAt: '2026-12-04T10:00:00.000Z',
    paused: true,
    defaultFolder: '/work/app',
    folders: { '/work/app': { checkCommand: 'npm test', setupCommand: 'npm ci', baseBranch: 'develop', protectedPaths: ['a/**'], commitStyle: 'conventional', worktreeGraph: true, leaveLockFilesOut: false, askOnTestRemoval: false, screenshotCommand: 'npm run shots' } },
    issueLabel: 'bot',
    trustedBots: ['sentry[bot]'],
    concurrency: 2,
    maxConcurrency: 12,
    resources: { maxLoadPerCpu: 1.5, minFreeMemoryMb: 2048 },
    gantt: false,
    maxRounds: 4,
    dailyJobs: 9,
    quotaPausePercent: 60,
    runWithoutQuota: true,
    hours: { from: 22, to: 6 },
    models: { intake: 'haiku', spec: 'sonnet', build: 'fable', approve: 'opus' },
    budgets: { judgeUsd: 3.5, buildUsd: 25 },
    rules: { ...defaultFactorySettings().rules, checksWaitMinutes: 45, checkBase: false },
  };
  assert.deepEqual(normalizeFactorySettings(full), full);
});

test('unknown keys are dropped at every level', () => {
  const settings = normalizeFactorySettings({
    extra: 1,
    folders: { '/a': { extra: 1, checkCommand: 'x' } },
    models: { intake: 'haiku', extra: 'opus' },
    budgets: { judgeUsd: 1, extra: 2 },
    hours: { from: 1, to: 2, extra: 3 },
  });
  assert.equal('extra' in settings, false);
  assert.deepEqual(Object.keys(settings.folders['/a']).sort(), ['askOnTestRemoval', 'baseBranch', 'checkCommand', 'commitStyle', 'leaveLockFilesOut', 'protectedPaths', 'screenshotCommand', 'setupCommand', 'worktreeGraph']);
  assert.deepEqual(settings.models, { intake: 'haiku', spec: 'opus', build: 'sonnet', approve: 'opus' });
  assert.deepEqual(settings.budgets, { judgeUsd: 1, buildUsd: 10 });
  assert.deepEqual(settings.hours, { from: 1, to: 2 });
});

test('values of the wrong type fall back to the defaults', () => {
  const settings = normalizeFactorySettings({
    enabled: 'yes',
    autopilot: 1,
    runWithoutQuota: 'true',
    level: 'everything',
    issueLabel: '  ',
    trustedBots: 'bot',
    concurrency: '2',
    maxRounds: null,
    dailyJobs: {},
    quotaPausePercent: NaN,
    hours: 'night',
    models: 'opus',
    budgets: [],
    folders: [],
    autonomy: 'everything',
    maxConcurrency: 'many',
    resources: 'all',
    gantt: 'no',
  });
  assert.deepEqual(settings, normalizedDefaults());
  assert.equal(normalizeFactorySettings({ gantt: 0 }).gantt, true, 'only a literal false switches the Gantt view off');
});

test('the numbers are rounded and clamped', () => {
  const low = normalizeFactorySettings({ concurrency: 0, maxRounds: -3, dailyJobs: 0.2, quotaPausePercent: 1 });
  assert.deepEqual([low.concurrency, low.maxRounds, low.dailyJobs, low.quotaPausePercent], [1, 1, 1, 10]);
  const high = normalizeFactorySettings({ concurrency: 9, maxRounds: 99, dailyJobs: 500, quotaPausePercent: 400 });
  assert.deepEqual([high.concurrency, high.maxRounds, high.dailyJobs, high.quotaPausePercent], [8, 5, 50, 100]);
  const fraction = normalizeFactorySettings({ concurrency: 1.6, dailyJobs: Infinity });
  assert.deepEqual([fraction.concurrency, fraction.dailyJobs], [2, 5]);
});

test("the concurrency is between 1 and the user's own ceiling, which is between 1 and 32", () => {
  assert.deepEqual(normalizeFactorySettings({}).concurrency, 3);
  assert.deepEqual(normalizeFactorySettings({ concurrency: 20 }).concurrency, 8, 'the default ceiling is 8');
  const raised = normalizeFactorySettings({ maxConcurrency: 20, concurrency: 20 });
  assert.deepEqual([raised.maxConcurrency, raised.concurrency], [20, 20]);
  assert.equal(normalizeFactorySettings({ maxConcurrency: 99 }).maxConcurrency, 32);
  assert.equal(normalizeFactorySettings({ maxConcurrency: 0 }).maxConcurrency, 1);
  const lowered = normalizeFactorySettings({ maxConcurrency: 2, concurrency: 6 });
  assert.deepEqual([lowered.maxConcurrency, lowered.concurrency], [2, 2], 'a ceiling under the concurrency takes it down');
  assert.equal(normalizeFactorySettings({ maxConcurrency: 2 }).concurrency, 2, 'so does one under the default concurrency');
  assert.equal(normalizeFactorySettings({ maxConcurrency: 1, concurrency: 1 }).concurrency, 1);
});

test('the resource limits keep their decimals inside their range, and a limit that is not a number is the default', () => {
  const resources = (value) => normalizeFactorySettings({ resources: value }).resources;
  assert.deepEqual(resources({ maxLoadPerCpu: 1.25, minFreeMemoryMb: 512.4 }), { maxLoadPerCpu: 1.25, minFreeMemoryMb: 512 });
  assert.deepEqual(resources({ maxLoadPerCpu: 0, minFreeMemoryMb: -5 }), { maxLoadPerCpu: 0.1, minFreeMemoryMb: 0 });
  assert.deepEqual(resources({ maxLoadPerCpu: 90, minFreeMemoryMb: 1e12 }), { maxLoadPerCpu: 4, minFreeMemoryMb: 1_048_576 });
  assert.deepEqual(resources({ maxLoadPerCpu: '1', minFreeMemoryMb: NaN }), { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 });
  assert.deepEqual(resources(null), { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 });
  assert.deepEqual(resourceLimits({ resources: { maxLoadPerCpu: 2, minFreeMemoryMb: 8 } }), { maxLoadPerCpu: 2, minFreeMemoryMb: 8 });
  assert.deepEqual(resourceLimits({}), { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 });
});

test('the autonomy decides the level and the autopilot', () => {
  const of = (raw) => {
    const { autonomy, level, autopilot } = normalizeFactorySettings(raw);
    return [autonomy, level, autopilot];
  };
  assert.deepEqual(of({ autonomy: 'manual' }), ['manual', 'spec', false]);
  assert.deepEqual(of({ autonomy: 'assisted' }), ['assisted', 'pr', false]);
  assert.deepEqual(of({ autonomy: 'pr' }), ['pr', 'pr', true]);
  assert.deepEqual(of({ autonomy: 'merge' }), ['merge', 'merge', true]);
  assert.deepEqual(of({ autonomy: 'manual', level: 'merge', autopilot: true }), ['manual', 'spec', false], 'the autonomy wins over a level and autopilot that disagree');
});

test('settings stored before the four levels get the autonomy their level and autopilot stand for', () => {
  const of = (level, autopilot) => normalizeFactorySettings({ level, autopilot }).autonomy;
  assert.equal(of('spec', false), 'manual');
  assert.equal(of('spec', true), 'manual', 'the autopilot does not start the jobs that stop at the spec');
  assert.equal(of('pr', false), 'assisted');
  assert.equal(of('pr', true), 'pr');
  assert.equal(of('merge', false), 'merge');
  assert.equal(of('merge', true), 'merge');
  assert.equal(normalizeFactorySettings({ autonomy: 'nope', level: 'merge' }).autonomy, 'merge', 'a name that is not a level is left out');
  assert.equal(autonomyOfSettings({ autonomy: 'pr', level: 'spec', autopilot: false }), 'pr');
  assert.equal(autonomyOfSettings({ level: 'pr', autopilot: true }), 'pr');
  assert.equal(autonomyOfSettings({ level: 'spec', autopilot: true }), 'manual');
});

test('a step up is only a higher level', () => {
  assert.equal(raisesAutonomy('manual', 'assisted'), true);
  assert.equal(raisesAutonomy('assisted', 'merge'), true);
  assert.equal(raisesAutonomy('pr', 'pr'), false);
  assert.equal(raisesAutonomy('merge', 'pr'), false);
});

test('merging alone stands on the consent of the autopilot or, failing it, on its own', () => {
  assert.equal(autopilotConsent({ autonomy: 'pr', autopilotConsentAt: 'a', mergeConsentAt: 'm' }), 'a');
  assert.equal(autopilotConsent({ autonomy: 'merge', mergeConsentAt: 'm' }), 'm');
  assert.equal(autopilotConsent({ autonomy: 'pr', mergeConsentAt: 'm' }), undefined, 'the typed consent of merging is not one for the autopilot at a lower level');
});

test('settings that hold no highest concurrency stand for 8, and a stored one is the one in use', () => {
  assert.equal(DEFAULT_MAX_CONCURRENCY, 8);
  assert.equal(maxConcurrencyOf({}), 8);
  assert.equal(maxConcurrencyOf({ maxConcurrency: 5 }), 5);
  assert.equal(maxConcurrencyOf(normalizeFactorySettings({})), 8);
});

test('an empty base branch stays empty (automatic) through the normalization, in each folder', () => {
  const folders = normalizeFactorySettings({ folders: { '/a': { baseBranch: '', checkCommand: '' }, '/b': { baseBranch: ' trunk ' } } }).folders;
  assert.equal(folders['/a'].baseBranch, '');
  assert.equal(folders['/a'].checkCommand, '');
  assert.equal(folders['/b'].baseBranch, 'trunk');
  assert.equal(normalizeFactorySettings({ gantt: undefined }).gantt, true);
});

test('the budgets are positive and capped', () => {
  assert.deepEqual(normalizeFactorySettings({ budgets: { judgeUsd: 500, buildUsd: 5000 } }).budgets, { judgeUsd: 20, buildUsd: 100 });
  assert.deepEqual(normalizeFactorySettings({ budgets: { judgeUsd: 0, buildUsd: -4 } }).budgets, { judgeUsd: 2, buildUsd: 10 });
  assert.deepEqual(normalizeFactorySettings({ budgets: { judgeUsd: '5', buildUsd: null } }).budgets, { judgeUsd: 2, buildUsd: 10 });
});

test('the models are only the four aliases', () => {
  const models = normalizeFactorySettings({ models: { intake: 'gpt', spec: 'Sonnet', build: 'fable', approve: 3 } }).models;
  assert.deepEqual(models, { intake: 'opus', spec: 'opus', build: 'fable', approve: 'opus' });
  assert.deepEqual(normalizeFactorySettings({}).models, { intake: 'opus', spec: 'opus', build: 'sonnet', approve: 'opus' }, 'opus judges, sonnet builds');
  assert.deepEqual(normalizeFactorySettings({ models: { build: 'opus', intake: 'haiku' } }).models, { intake: 'haiku', spec: 'opus', build: 'opus', approve: 'opus' }, 'what was saved stays');
});

test('hours are null or two whole hours from 0 to 23', () => {
  assert.deepEqual(normalizeFactorySettings({ hours: { from: 0, to: 23 } }).hours, { from: 0, to: 23 });
  for (const hours of [{ from: 24, to: 1 }, { from: -1, to: 1 }, { from: 1.5, to: 2 }, { from: 1, to: '2' }, { from: 1 }, { to: 1 }, null, []]) {
    assert.equal(normalizeFactorySettings({ hours }).hours, null);
  }
});

test('folders are kept only under an absolute path, each with its own defaults', () => {
  const { folders } = normalizeFactorySettings({
    folders: { '/a': null, 'C:\\work': { baseBranch: 'dev' }, 'D:/work': {}, relative: {}, '../x': {}, '': {} },
  });
  assert.deepEqual(Object.keys(folders).sort(), ['/a', 'C:\\work', 'D:/work']);
  assert.deepEqual(folders['/a'], { ...defaultFolderSettings(), leaveLockFilesOut: true, askOnTestRemoval: true, screenshotCommand: '' });
  assert.equal(folders['C:\\work'].baseBranch, 'dev');
});

test('a folder keeps its valid parts and defaults the rest', () => {
  const { folders } = normalizeFactorySettings({
    folders: {
      '/a': { checkCommand: 5, setupCommand: null, baseBranch: ' ', protectedPaths: 'x', commitStyle: 'loud' },
      '/b': { protectedPaths: ['a/**', '', 3, 'b'], commitStyle: 'conventional', checkCommand: '', baseBranch: 'dev' },
      '/c': { protectedPaths: [] },
    },
  });
  assert.deepEqual(folders['/a'], { ...defaultFolderSettings(), leaveLockFilesOut: true, askOnTestRemoval: true, screenshotCommand: '' });
  assert.deepEqual(folders['/b'].protectedPaths, ['a/**', 'b']);
  assert.equal(folders['/b'].commitStyle, 'conventional');
  assert.deepEqual(folders['/c'].protectedPaths, []);
});

test("a list saved with the built-in paths copied into it keeps only the user's own: the copies are not shown as theirs, and the protection is the same", () => {
  const old = ['.githooks/**', '.github/**', '.claude/**', '.codex/**', 'local.sh', '.*-baseline.json', 'eslint-suppressions.json', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts', 'scripts/hooks.ts', '.cbmignore', '**/tsconfig*.json', '**/Makefile'];
  const { folders } = normalizeFactorySettings({ folders: { '/a': { protectedPaths: [...old, 'docs/**'] }, '/b': { protectedPaths: old } } });
  assert.deepEqual(folders['/a'].protectedPaths, ['docs/**']);
  assert.deepEqual(folders['/b'].protectedPaths, []);
  assert.deepEqual(normalizeFactorySettings({ folders: folders }).folders['/a'].protectedPaths, ['docs/**'], 'normalizing again changes nothing');
});

test('a folder asks for the code graph of its worktrees only with true', () => {
  const { folders } = normalizeFactorySettings({
    folders: { '/a': { worktreeGraph: true }, '/b': { worktreeGraph: 'yes' }, '/c': { worktreeGraph: false }, '/d': {} },
  });
  assert.deepEqual([folders['/a'].worktreeGraph, folders['/b'].worktreeGraph, folders['/c'].worktreeGraph, folders['/d'].worktreeGraph], [true, false, false, false]);
});

test('a folder asks about removed tests unless it says no', () => {
  const { folders } = normalizeFactorySettings({ folders: { '/a': {}, '/b': { askOnTestRemoval: false } } });
  assert.deepEqual([folders['/a'].askOnTestRemoval, folders['/b'].askOnTestRemoval], [true, false]);
  assert.ok(!('askOnTestRemoval' in defaultFolderSettings()));
});

test('the switch of the review diff is on unless a folder turns it off; the defaults do not name it, as an older computer would refuse it', () => {
  const { folders } = normalizeFactorySettings({ folders: { '/a': {}, '/b': { leaveLockFilesOut: false }, '/c': { leaveLockFilesOut: 'no' } } });
  assert.deepEqual([folders['/a'].leaveLockFilesOut, folders['/b'].leaveLockFilesOut, folders['/c'].leaveLockFilesOut], [true, false, true]);
  assert.ok(!('leaveLockFilesOut' in defaultFolderSettings()));
});

test('the trusted bots keep only non-empty text', () => {
  assert.deepEqual(normalizeFactorySettings({ trustedBots: ['a', '', 4, null, 'b'] }).trustedBots, ['a', 'b']);
});

test('the consent timestamps and the default folder are kept only when valid', () => {
  const valid = normalizeFactorySettings({
    enabledAt: '2026-01-01T00:00:00Z',
    mergeConsentAt: '2026-01-01T00:00:00.000Z',
    defaultFolder: '/x',
  });
  assert.equal(valid.enabledAt, '2026-01-01T00:00:00Z');
  assert.equal(valid.mergeConsentAt, '2026-01-01T00:00:00.000Z');
  assert.equal(valid.defaultFolder, '/x');
  const invalid = normalizeFactorySettings({
    enabledAt: 'yesterday',
    mergeConsentAt: 12,
    unprotectedConsentAt: '2026-13-45T00:00:00Z',
    autopilotConsentAt: '',
    defaultFolder: 'relative',
  });
  assert.deepEqual(invalid, normalizedDefaults());
  assert.equal(normalizeFactorySettings({ defaultFolder: 4 }).defaultFolder, undefined);
  assert.equal('enabledAt' in invalid, false);
});

test('normalizing twice changes nothing', () => {
  const once = normalizeFactorySettings({ concurrency: 7, folders: { '/a': { baseBranch: 'x' } }, hours: { from: 3, to: 4 } });
  assert.deepEqual(normalizeFactorySettings(once), once);
});

test('a base branch that is empty stays empty (automatic), and one that is set is kept trimmed', () => {
  const { folders } = normalizeFactorySettings({
    folders: { '/a': { baseBranch: '' }, '/b': { baseBranch: '  ' }, '/c': { baseBranch: ' develop ' }, '/d': {}, '/e': { baseBranch: 5 } },
  });
  assert.deepEqual(
    ['/a', '/b', '/d', '/e'].map((folder) => folders[folder].baseBranch),
    ['', '', '', ''],
  );
  assert.equal(folders['/c'].baseBranch, 'develop');
});

test('who runs each stage: the three providers, and OpenCode only where it is offered; a stage left out stays on Claude Code', () => {
  const given = { opencodeOffered: true, providers: { intake: 'codex', spec: 'opencode', build: 'opencode', review: 'claude', approve: 'gemini', extra: 'codex' } };
  assert.deepEqual(normalizeFactorySettings(given).providers, { intake: 'codex', spec: 'opencode', build: 'opencode', review: 'claude' });
  assert.deepEqual(normalizeFactorySettings({ providers: { build: 'codex' } }).providers, { build: 'codex' });
  for (const providers of [{}, { build: 'opencode' }, { intake: 'nobody' }, 'codex', null, [], 3]) {
    assert.ok(!('providers' in normalizeFactorySettings({ providers })), JSON.stringify(providers));
  }
});

test('the model of a stage that runs on Codex or OpenCode: a text of up to 200 characters, trimmed', () => {
  const long = 'x'.repeat(201);
  const models = normalizeFactorySettings({ providerModels: { intake: ' gpt-x ', spec: 'openrouter/z-ai/glm-5.3:free', build: long, review: '  ', approve: 5, other: 'x' } }).providerModels;
  assert.deepEqual(models, { intake: 'gpt-x', spec: 'openrouter/z-ai/glm-5.3:free' });
  assert.deepEqual(normalizeFactorySettings({ providerModels: { approve: 'x'.repeat(200) } }).providerModels, { approve: 'x'.repeat(200) });
  for (const providerModels of [{}, { build: long }, 'x', null, []]) assert.ok(!('providerModels' in normalizeFactorySettings({ providerModels })));
});

test("the project's consent to send its code to a provider: an ISO date for Codex or OpenCode, nothing else", () => {
  const at = '2026-12-18T10:00:00.000Z';
  assert.deepEqual(normalizeFactorySettings({ opencodeOffered: true, providerConsents: { codex: at, opencode: at, claude: at } }).providerConsents, { codex: at, opencode: at });
  assert.deepEqual(normalizeFactorySettings({ opencodeOffered: true, providerConsents: { codex: 'yesterday', opencode: at } }).providerConsents, { opencode: at });
  const builder = (given) => normalizeFactorySettings({ opencodeOffered: true, providerConsents: given }).providerConsents;
  assert.deepEqual(builder({ opencode: at, opencodeBuilder: at }), { opencode: at, opencodeBuilder: at });
  assert.equal(builder({ opencodeBuilder: at }), undefined, 'it is a part of the consent for OpenCode');
  assert.ok(!('providerConsents' in normalizeFactorySettings({ providerConsents: { opencode: at, opencodeBuilder: at } })));
  for (const providerConsents of [{}, { codex: true }, { codex: 5 }, 'x', null, []]) assert.ok(!('providerConsents' in normalizeFactorySettings({ providerConsents })));
});

test('settings stored before the providers existed stay as they are', () => {
  const old = normalizeFactorySettings({ enabled: true, models: { build: 'opus' } });
  assert.ok(!('providers' in old) && !('providerModels' in old) && !('providerConsents' in old));
  assert.deepEqual(normalizeFactorySettings(old), old);
  const chosen = normalizeFactorySettings({ providers: { review: 'codex' }, providerModels: { review: 'm' }, providerConsents: { codex: '2026-12-18T10:00:00.000Z' } });
  assert.deepEqual(normalizeFactorySettings(chosen), chosen);
});

test('OpenCode is off unless the project offers it: the flag is kept only when true, and with it off no stage, model or consent of OpenCode is kept', () => {
  const at = '2026-12-18T10:00:00.000Z';
  assert.ok(!('opencodeOffered' in normalizeFactorySettings({})));
  for (const opencodeOffered of [false, 'yes', 1, null]) assert.ok(!('opencodeOffered' in normalizeFactorySettings({ opencodeOffered })));
  assert.equal(normalizeFactorySettings({ opencodeOffered: true }).opencodeOffered, true);
  const given = {
    providers: { intake: 'opencode', spec: 'codex' },
    providerModels: { intake: 'openrouter/x/y:free', spec: 'gpt-x' },
    providerConsents: { codex: at, opencode: at },
  };
  const off = normalizeFactorySettings(given);
  assert.deepEqual([off.providers, off.providerModels, off.providerConsents], [{ spec: 'codex' }, { spec: 'gpt-x' }, { codex: at }]);
  const on = normalizeFactorySettings({ ...given, opencodeOffered: true });
  assert.deepEqual([on.providers, on.providerModels, on.providerConsents], [given.providers, given.providerModels, given.providerConsents]);
  assert.ok(!('providers' in normalizeFactorySettings({ providers: { intake: 'opencode' } })));
});
