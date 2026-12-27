// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone's copy of what it reads of the factory (shared/src/remote/dto-factory.ts) against the engine's types
// (shared/src/factory-types.ts): the keys of one are what the other makes, and what is left out is said.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const srcPaths = require('../testing/paths');

const { JOB_FIELDS, toJobDto, toStateDto } = require(srcPaths.file('remote-factory-dto'));

const ROOT = path.join(__dirname, '..');
const parse = (file) => ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);

/** The member names of a type: a literal's own, those of each part of an intersection and of a `Partial<...>` of a named type. */
function typeKeys(source, type) {
  if (ts.isIntersectionTypeNode(type)) return type.types.flatMap((part) => typeKeys(source, part));
  if (ts.isTypeReferenceNode(type)) return keysOf(source, (type.typeArguments?.[0] ?? type).typeName.text);
  return type.members.map((member) => member.name.text);
}

/** The names of an interface's or type's members, following `extends` within the file. */
function keysOf(source, name) {
  const found = source.statements.find((node) => (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && node.name.text === name);
  assert.ok(found, name);
  const own = ts.isInterfaceDeclaration(found) ? found.members.map((member) => member.name.text) : typeKeys(source, found.type);
  const parents = (found.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => type.expression.text));
  return [...own, ...parents.flatMap((parent) => keysOf(source, parent))].sort();
}

const desktop = parse('shared/src/factory-types.ts');
const phone = parse('shared/src/remote/dto-factory.ts');

test("every field of a job is either made into fields of the phone's job or left out on purpose", () => {
  assert.deepEqual(Object.keys(JOB_FIELDS).sort(), keysOf(desktop, 'FactoryJobView'));
});

test("the phone's job has the fields the desktop makes, and no other", () => {
  assert.deepEqual([...new Set(Object.values(JOB_FIELDS).flat())].sort(), keysOf(phone, 'FactoryJobDto'));
});

test('what a phone may not read stays out of its job', () => {
  const left = Object.entries(JOB_FIELDS)
    .filter(([, made]) => made.length === 0)
    .map(([key]) => key)
    .sort();
  assert.deepEqual(left, ['builderBaseline', 'dependsOn', 'projectId', 'recovery', 'startedAt', 'surfaces', 'touches']);
});

test('the report and the quota are the same on both sides', () => {
  assert.deepEqual(keysOf(phone, 'FactoryReportDto'), keysOf(desktop, 'FactoryReport'));
  assert.deepEqual(keysOf(phone, 'FactoryQuotaDto'), keysOf(desktop, 'QuotaView'));
  for (const [dto, own] of [
    ['FactoryStageDto', 'FactoryStage'],
    ['FactoryLevelDto', 'FactoryLevel'],
    ['FactoryHumanReasonDto', 'HumanReason'],
  ]) {
    const members = (source, name) =>
      source.statements
        .find((node) => node.name?.text === name)
        .type.types.map((type) => type.literal.text)
        .sort();
    assert.deepEqual(members(phone, dto), members(desktop, own), dto);
  }
});

test('the state a phone reads has the keys of FactoryStateDto, and a job made from every field has them all', () => {
  const full = {
    id: 'j',
    projectId: 'p',
    seq: 1,
    item: { key: 'issue:1', source: 'issue', id: '1', title: 'T', body: 'B', url: 'https://x/1', provenance: { trusted: true } },
    folder: '/f',
    stage: 'build',
    resumeStage: 'gate',
    waitsFor: 'checks',
    level: 'pr',
    round: 1,
    roundLimit: 3,
    risk: 'low',
    surfaces: [],
    reviewers: { code: 'opus' },
    reviews: { code: 'PASS' },
    gate: 'PASS',
    stages: [{ stage: 'build', startedAt: 'b' }],
    builderProvider: 'codex',
    baseBranch: 'main',
    branch: 'job/j',
    worktree: '/w',
    parentJobId: 'q',
    dependsOn: [],
    pr: { number: 4, url: 'https://x/pull/4' },
    builderSessionId: 's',
    question: 'Q?',
    humanReason: 'error',
    error: 'failed in /w and /f',
    costUsd: 1,
    createdAt: 'a',
    startedAt: 'b',
    updatedAt: 'c',
    endedAt: 'd',
    active: true,
    runs: [{ stage: 'build', provider: 'codex', model: 'gpt-x', costUsd: 0.1, costEstimated: true, at: 'e' }],
  };
  assert.deepEqual(Object.keys(toJobDto(full)).sort(), keysOf(phone, 'FactoryJobDto'));
  const state = toStateDto({
    projectId: 'p',
    settings: { enabled: true, level: 'pr', autonomy: 'pr', autopilot: true, concurrency: 1, dailyJobs: 5 },
    paused: false,
    jobs: [full],
    marks: [],
    quota: { sessionPercent: 1, weekPercent: 2, resetsAt: null, pausedBy: null },
    running: 1,
    startedToday: 1,
    mergedCount: 2,
    waitingFor: 'resources',
    spentToday: 3,
    providerPause: { codex: { reason: 'Quota used up', until: 'later' } },
    report: { since: 's', merged: [], prReady: [], needsYou: [], stopped: [], decided: [] },
    defaultFolder: '/f',
    folders: [{ path: '/f', baseBranch: 'main', baseAuto: true, checkCommand: '', checkAuto: true, submodules: false }],
    providers: { codex: { available: true, version: '1', auth: 'chatgpt', supported: true }, opencode: { available: false, version: null }, openrouterKey: false },
    providerQuota: { codex: { sessionPercent: 1, weekPercent: 2, resetsAt: null, pausedBy: null } },
    resources: { load: 1, cpus: 2, freeMb: 3 },
  });
  assert.equal(state.platform, process.platform);
  assert.deepEqual(Object.keys(state).sort(), keysOf(phone, 'FactoryStateDto'));
});

test("a job's texts are cut, and the computer's folders are taken out of its error", () => {
  const base = { id: 'j', seq: 1, item: { source: 'todo', title: 'T' }, stage: 'queued', level: 'pr', round: 0, roundLimit: 1, reviews: {}, costUsd: 0, updatedAt: 'u', active: false };
  const dto = toJobDto({ ...base, folder: '/repo', worktree: '/wt/j', question: 'q'.repeat(5000), error: `x /wt/j/a /repo/b ${'e'.repeat(700)}` });
  assert.equal(dto.question.length, 4000);
  assert.ok(dto.error.startsWith('x <folder>/a <folder>/b '));
  assert.equal(dto.error.length, 600);
  assert.ok(!('error' in toJobDto({ ...base, folder: '/repo' })));
  assert.equal(toJobDto({ ...base, folder: '/repo', error: 'plain' }).error, 'plain');
});

test('the phone reads the level of autonomy and that the factory waits for the computer, and only when they are there', () => {
  const state = { projectId: 'p', settings: { enabled: true, level: 'pr', autonomy: 'assisted', autopilot: false, concurrency: 1, dailyJobs: 5 }, paused: false, jobs: [], marks: [], quota: null, running: 0, startedToday: 0 };
  const plain = toStateDto(state);
  assert.equal(plain.autonomy, 'assisted');
  assert.equal('waitingFor' in plain, false);
  assert.equal(toStateDto({ ...state, waitingFor: 'resources' }).waitingFor, 'resources');
  assert.equal('autonomy' in toStateDto({ ...state, settings: { ...state.settings, autonomy: undefined } }), false);
  assert.notEqual(plain.rev, toStateDto({ ...state, waitingFor: 'resources' }).rev);
});

test('the revision changes when the state does, and not otherwise', () => {
  const state = (running) => ({ projectId: 'p', settings: { enabled: true, level: 'pr', autopilot: false, concurrency: 1, dailyJobs: 5 }, paused: false, jobs: [], marks: [], quota: null, running, startedToday: 0 });
  assert.equal(toStateDto(state(0)).rev, toStateDto(state(0)).rev);
  assert.notEqual(toStateDto(state(0)).rev, toStateDto(state(1)).rev);
  assert.match(toStateDto(state(0)).rev, /^[0-9a-f]{12}$/);
});

test('31: the folders of the computer are taken out of the question as they are out of the error, and it is still cut at 4000', () => {
  const base = { id: 'j', seq: 1, item: { source: 'todo', title: 'T' }, stage: 'needs-human', level: 'pr', round: 0, roundLimit: 1, reviews: {}, costUsd: 0, updatedAt: 'u', active: false, folder: '/home/me/repo', worktree: '/data/factory/worktrees/p/j' };
  const question = 'fatal: could not create /data/factory/worktrees/p/j/.git in /home/me/repo/x';
  const dto = toJobDto({ ...base, humanReason: 'error', question, error: question });
  assert.equal(dto.question, 'fatal: could not create <folder>/.git in <folder>/x');
  assert.equal(dto.question, dto.error);
  assert.equal(toJobDto({ ...base, question: `${'q'.repeat(3990)} /home/me/repo ${'z'.repeat(100)}` }).question.length, 4000);
  assert.ok(!('question' in toJobDto(base)));
});

test('32: a Windows folder, as git prints it with forward slashes, and any other path of the computer, are taken out of every text a phone reads', () => {
  const base = { id: 'j', seq: 1, item: { source: 'todo', title: 'T' }, stage: 'needs-human', level: 'pr', round: 0, roundLimit: 1, reviews: {}, costUsd: 0, updatedAt: 'u', active: false, folder: 'C:\\Users\\me\\repo', worktree: 'C:\\Users\\me\\.axiboard\\factory\\worktrees\\p\\j' };
  const text = "fatal: cannot lock 'C:/Users/me/.axiboard/factory/worktrees/p/j/.git/index' in C:/Users/me/repo and /home/me/.codex/auth.json";
  const dto = toJobDto({ ...base, question: text, error: text });
  for (const field of ['question', 'error']) {
    assert.ok(!dto[field].includes('Users'), dto[field]);
    assert.ok(!dto[field].includes('/home/me'), dto[field]);
    assert.ok(dto[field].startsWith("fatal: cannot lock '<folder>/.git/index' in <folder> and [path]"), dto[field]);
  }
  assert.equal(toJobDto({ ...base, error: 'see https://example.test/a/b and a/b' }).error, 'see https://example.test/a/b and a/b', 'a URL and a relative path are not hidden');
});

test('33: the reason of a provider pause and the why of a stopped job in the report lose the paths of the computer too', () => {
  const state = {
    projectId: 'p',
    settings: { enabled: true, level: 'pr', autopilot: false, concurrency: 1, dailyJobs: 5 },
    paused: false,
    jobs: [],
    marks: [],
    quota: null,
    running: 0,
    startedToday: 0,
    providerPause: { codex: { reason: 'Sign in again: cannot read /Users/me/.codex/auth.json', until: 'later' } },
    report: { since: 's', merged: [{ jobId: 'a', title: 'A' }], prReady: [], needsYou: [], decided: [], stopped: [{ jobId: 'b', title: 'B', why: 'It failed in /home/me/repo/src.' }], recovered: [{ jobId: 'c', title: 'C', why: 'Ran again: no /home/me/repo/x.' }] },
  };
  const dto = toStateDto(state);
  assert.equal(dto.report.recovered[0].why, 'Ran again: no [path].');
  assert.equal(dto.providerPause.codex.reason, 'Sign in again: cannot read [path]');
  assert.equal(dto.providerPause.codex.until, 'later');
  assert.equal(dto.report.stopped[0].why, 'It failed in [path].');
  assert.deepEqual(dto.report.merged, [{ jobId: 'a', title: 'A' }]);
  assert.equal(JSON.stringify(dto).includes('/home/me'), false);
  assert.equal(toStateDto({ ...state, providerPause: undefined, report: undefined }).providerPause, undefined);
});

test('the whole settings reach the phone, with no path in the sentence of a pause, and with no secret in them', () => {
  const settings = { enabled: true, level: 'pr', autopilot: false, concurrency: 1, dailyJobs: 5, folders: { '/home/me/repo': { checkCommand: 'npm test' } }, paused: true, pausedWhy: 'Three failures in /home/me/repo/x.' };
  const state = { projectId: 'p', settings, paused: true, jobs: [], marks: ['todo:1'], quota: null, running: 0, startedToday: 0 };
  const dto = toStateDto(state);
  assert.equal(dto.settings.pausedWhy, 'Three failures in [path].');
  assert.equal(dto.settings.folders['/home/me/repo'].checkCommand, 'npm test');
  assert.deepEqual([dto.marks, dto.defaultFolder, dto.folders], [['todo:1'], null, []]);
  assert.equal('pausedWhy' in toStateDto({ ...state, settings: { ...settings, pausedWhy: undefined } }).settings, true);
  assert.ok(!/key|token|secret/i.test(JSON.stringify(Object.keys(dto.settings))));
});
