// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/actions-model.ts: the tables it exports and the branches of its
// functions the main test of the module does not reach (odd and missing input).
const test = require('node:test');
const assert = require('node:assert/strict');
const AM = require('../shared/src/actions-model.ts');

const iso = (ms) => new Date(Date.UTC(2026, 10, 1, 12, 0, 0) + ms).toISOString();

test("the tables list GitHub's statuses, conclusions, filters, events and pages", () => {
  assert.ok(AM.STATUSES.includes('in_progress') && AM.STATUSES.includes('queued'));
  assert.ok(AM.CONCLUSIONS.includes('success') && AM.CONCLUSIONS.includes('startup_failure'));
  assert.deepEqual(AM.STATUS_FILTERS.slice(0, 2), [
    { value: 'success', label: 'Success' },
    { value: 'failure', label: 'Failure' },
  ]);
  assert.equal(AM.STATE_WORDS.timed_out.bucket, 'failure');
  assert.ok(AM.EVENTS.includes('workflow_dispatch') && AM.EVENTS.includes('dynamic'));
  assert.deepEqual([...AM.QUALIFIERS], ['workflow', 'event', 'is', 'branch', 'actor', 'created']);
  assert.deepEqual([...AM.INPUT_TYPES], ['string', 'boolean', 'choice', 'number', 'environment']);
  assert.equal(AM.MAX_INPUTS, 25);
  assert.equal(AM.GITHUB_PAGES.runners.path, 'settings/actions/runners');
});

test('a state is read from status and conclusion, with odd values made plain', () => {
  assert.equal(AM.runState(undefined, undefined).key, 'queued');
  assert.equal(AM.runState('COMPLETED', 'Success').key, 'success');
  assert.equal(AM.runState('completed', '').key, 'in_progress');
  assert.equal(AM.runState('completed', 'something new').key, 'neutral');
  assert.equal(AM.runState('success', null).key, 'queued');
  assert.equal(AM.runState('IN_PROGRESS', null).bucket, 'running');
  assert.equal(AM.isActive('Queued'), true);
  assert.equal(AM.isActive(undefined), false);
  assert.equal(AM.isActive('completed'), false);
});

test('a group is the state that speaks for all its jobs', () => {
  assert.equal(AM.groupState(undefined).key, 'pending');
  assert.equal(AM.groupState([]).key, 'pending');
  assert.equal(AM.groupState([null]).key, 'pending');
  assert.equal(
    AM.groupState([
      { status: 'completed', conclusion: 'skipped' },
      { status: 'completed', conclusion: 'skipped' },
    ]).key,
    'skipped',
  );
  assert.equal(AM.groupState([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'failure' }, { status: 'in_progress' }]).key, 'failure');
  assert.equal(
    AM.groupState([
      { status: 'completed', conclusion: 'success' },
      { status: 'completed', conclusion: 'skipped' },
    ]).key,
    'success',
  );
});

test('durations are from the start to the end, or to now while running', () => {
  assert.equal(AM.durationMs(undefined, iso(0)), null);
  assert.equal(AM.durationMs('not a date', iso(0)), null);
  assert.equal(AM.durationMs(iso(0), iso(5000)), 5000);
  assert.equal(AM.durationMs(iso(0), null, Date.parse(iso(7000))), 7000);
  assert.equal(AM.durationMs(iso(0), null), null);
  assert.equal(AM.durationMs(iso(0), null, NaN), null);
  assert.equal(AM.durationMs(iso(5000), iso(0)), null);
  assert.equal(AM.durationMs(iso(0), 'not a date'), null);
  assert.equal(AM.formatDuration(null), '');
  assert.equal(AM.formatDuration(-1), '');
  assert.equal(AM.formatDuration(NaN), '');
  assert.equal(AM.formatDuration(45_000), '45s');
  assert.equal(AM.formatDuration(188_000), '3m 8s');
  assert.equal(AM.formatDuration(3_720_000), '1h 2m');
});

test("a run lasts to its jobs' last end, or its last update, or now while it goes", () => {
  const now = Date.parse(iso(60_000));
  assert.equal(AM.runDuration(null), null);
  assert.equal(AM.runDuration(undefined, now), null);
  assert.equal(AM.runDuration({ status: 'in_progress', createdAt: iso(0) }, now), 60_000);
  assert.equal(AM.runDuration({ status: 'in_progress', startedAt: iso(10_000), createdAt: iso(0) }, now), 50_000);
  assert.equal(AM.runDuration({ status: 'completed', startedAt: iso(0), updatedAt: iso(9000) }), 9000);
  const jobs = [{ completedAt: iso(4000) }, null, { completedAt: iso(2000) }, {}];
  assert.equal(AM.runDuration({ status: 'completed', startedAt: iso(0), updatedAt: iso(9000) }, now, jobs), 4000);
});

test('a page reads a run again while it goes, and two minutes after it if a job still goes', () => {
  const at = Date.parse(iso(60_000));
  assert.equal(AM.runStillGoing(null), false);
  assert.equal(AM.runStillGoing({ status: 'queued' }), true);
  assert.equal(AM.runStillGoing({ status: 'completed', updatedAt: iso(0) }, [{ status: 'in_progress' }], at), true);
  assert.equal(AM.runStillGoing({ status: 'completed', updatedAt: iso(0) }, [{ status: 'completed' }], at), false);
  assert.equal(AM.runStillGoing({ status: 'completed', updatedAt: iso(0) }, [null, undefined], at), false);
  assert.equal(AM.runStillGoing({ status: 'completed', updatedAt: iso(0) }, undefined, at), false);
  assert.equal(AM.runStillGoing({ status: 'completed', updatedAt: iso(0) }, [{ status: 'queued' }], at + 200_000), false);
  assert.equal(AM.runStillGoing({ status: 'completed' }, [{ status: 'queued' }], at), false);
  assert.equal(typeof AM.runStillGoing({ status: 'completed', updatedAt: iso(0) }, [{ status: 'queued' }]), 'boolean');
});

test('sizes and short ids', () => {
  assert.equal(AM.formatBytes(-1), '');
  assert.equal(AM.formatBytes('x'), '');
  assert.equal(AM.formatBytes(512), '512 B');
  assert.equal(AM.formatBytes(1024), '1 KB');
  assert.equal(AM.formatBytes(3.4 * 1024), '3.4 KB');
  assert.equal(AM.formatBytes(150 * 1024), '150 KB');
  assert.equal(AM.formatBytes(12.3 * 1024 * 1024), '12.3 MB');
  assert.equal(AM.formatBytes(5 * 1024 ** 4), '5 TB');
  assert.equal(AM.formatBytes(5000 * 1024 ** 4), '5000 TB');
  assert.equal(AM.shortSha('0123456789abcdef'), '0123456');
  assert.equal(AM.shortSha(null), '');
});

test('what started a run is told by its event', () => {
  const who = { actor: 'ann', triggeringActor: 'bob', sha: 'abcdef0123' };
  const text = (event, extra) => AM.triggerText({ ...who, event, ...extra });
  assert.equal(AM.triggerText(null), '');
  assert.equal(AM.eventWords('pull_request_target'), 'pull request target');
  assert.equal(AM.eventWords(undefined), '');
  assert.equal(text('push'), 'Commit abcdef0 pushed by bob');
  assert.equal(text('push', { triggeringActor: '' }), 'Commit abcdef0 pushed by ann');
  assert.equal(AM.triggerText({ event: 'push', sha: 'abcdef0123' }), 'Commit abcdef0 pushed');
  const pullRequests = [{ number: 12 }];
  assert.equal(text('pull_request', { pullRequests }), 'Pull request #12 by bob');
  assert.equal(text('pull_request_target'), 'Pull request by bob');
  assert.equal(text('pull_request_review', { pullRequests }), 'Pull request review on #12 by bob');
  assert.equal(text('pull_request_review'), 'Pull request review by bob');
  assert.equal(text('pull_request_review_comment', { pullRequests }), 'Review comment on #12 by bob');
  assert.equal(text('pull_request_review_comment'), 'Review comment by bob');
  assert.equal(text('schedule'), 'Scheduled');
  assert.equal(text('workflow_dispatch'), 'Manually run by bob');
  assert.equal(text('merge_group'), 'Merge group checks requested');
  assert.equal(text('release', { branch: 'v1' }), 'Release v1 by bob');
  assert.equal(text('release'), 'Release by bob');
  assert.equal(text('issue_comment'), 'Issue comment by bob');
  assert.equal(text('issues'), 'Issue by bob');
  assert.equal(text('workflow_run'), 'Workflow run by bob');
  assert.equal(text('repository_dispatch'), 'Repository dispatch by bob');
  assert.equal(text('dynamic'), 'by bob');
  assert.equal(AM.triggerText({ event: 'dynamic' }), 'Dynamic');
  assert.equal(text('check_suite'), 'Check suite by bob');
  assert.equal(AM.triggerText({ event: 'watch' }), 'Watch');
  assert.equal(AM.triggerText({ actor: 'ann' }), 'by ann');
  assert.equal(AM.triggerText({}), '');
});

test("the search text is read into qualifiers and words, and written back in GitHub's order", () => {
  const parsed = AM.parseQuery('is:failure workflow:"Deploy site" label:"two words" other:x hello "a b" branch:main');
  assert.deepEqual(parsed, { text: 'label:"two words" other:x hello a b', is: 'failure', workflow: 'Deploy site', branch: 'main' });
  assert.deepEqual(AM.parseQuery(undefined), { text: '' });
  assert.equal(AM.queryString(parsed), 'workflow:"Deploy site" is:failure branch:main label:"two words" other:x hello a b');
  assert.equal(AM.queryString(null), '');
  assert.equal(AM.queryString({ actor: '', event: 'push', branch: null }), 'event:push');
  assert.equal(AM.queryString({ workflow: 'a"b c' }), 'workflow:"ab c"');
  assert.equal(AM.setQualifier('is:failure hello', 'is', 'success'), 'is:success hello');
  assert.equal(AM.setQualifier('is:failure hello', 'is', ''), 'hello');
  assert.equal(AM.setQualifier('is:failure', 'event', null), 'is:failure');
  assert.equal(AM.setQualifier('', 'actor', undefined), '');
  assert.equal(AM.setQualifier('', 'branch', 5), 'branch:5');
});

test('the filters for the REST list are checked, each with its own error', () => {
  assert.deepEqual(AM.runFilters(null), { params: {}, workflow: null });
  assert.deepEqual(AM.runFilters({ is: 'FAILURE', event: 'Push', branch: 'main', actor: 'octocat', created: '>=2026-11-01', workflow: 'ci' }), {
    params: { status: 'failure', event: 'push', branch: 'main', actor: 'octocat', created: '>=2026-11-01' },
    workflow: 'ci',
  });
  assert.equal(AM.runFilters({ is: 'nope' }).error, '"is:nope" is not a state GitHub knows');
  assert.equal(AM.runFilters({ event: 'bad event!' }).error, '"event:bad event!" is not an event');
  assert.equal(AM.runFilters({ branch: '-x' }).error, '"branch:-x" is not a branch name');
  assert.equal(AM.runFilters({ branch: 'a:b' }).error, '"branch:a:b" is not a branch name');
  assert.equal(AM.runFilters({ branch: 'x'.repeat(256) }).error.endsWith('is not a branch name'), true);
  assert.equal(AM.runFilters({ actor: '-bad' }).error, '"actor:-bad" is not a GitHub login');
  assert.equal(AM.runFilters({ actor: 'dependabot[bot]' }).params.actor, 'dependabot[bot]');
  assert.match(AM.runFilters({ created: 'yesterday' }).error, /^"created:yesterday" is not a date GitHub takes/);
  assert.equal(AM.runFilters({ created: '2026-11-01..2026-11-15' }).params.created, '2026-11-01..2026-11-15');
  assert.equal(AM.runFilters({ created: '*..2026-11-15T10:00:00Z' }).params.created, '*..2026-11-15T10:00:00Z');
  assert.equal(AM.runFilters({ created: '2026-11-01..*' }).params.created, '2026-11-01..*');
});

test("free words match through a run's title, names, short sha, number and trigger", () => {
  const run = { number: 42, title: 'Fix the build', workflow: 'CI', branch: 'main', actor: 'ann', triggeringActor: 'bob', sha: 'abcdef0123', event: 'push' };
  assert.equal(AM.matchesText(run, ''), true);
  assert.equal(AM.matchesText(run, undefined), true);
  assert.equal(AM.matchesText(run, 'fix BUILD'), true);
  assert.equal(AM.matchesText(run, '#42 abcdef0'), true);
  assert.equal(AM.matchesText(run, 'pushed bob'), true);
  assert.equal(AM.matchesText(run, 'deploy'), false);
  assert.equal(AM.matchesText({ number: 1 }, '#1'), true);
});

test('workflows are named by file, sorted with the disabled last, and have their states in words', () => {
  assert.equal(AM.fileName('.github/workflows/ci.yml'), 'ci.yml');
  assert.equal(AM.fileName(undefined), '');
  assert.equal(AM.fileName('dir/'), '');
  const sorted = AM.sortWorkflows([{ name: 'b' }, { name: 'a', state: 'disabled_manually' }, { name: 'A2', state: 'active' }, {}, {}, { state: 'disabled_fork' }]);
  assert.deepEqual(
    sorted.map((w) => w.name),
    [undefined, undefined, 'A2', 'b', undefined, 'a'],
  );
  assert.deepEqual(AM.sortWorkflows(undefined), []);
  assert.equal(AM.workflowStateText('disabled_manually'), 'Disabled manually');
  assert.equal(AM.workflowStateText('disabled_inactivity'), 'Disabled for inactivity');
  assert.equal(AM.workflowStateText('disabled_fork'), 'Disabled in this fork');
  assert.equal(AM.workflowStateText('deleted'), 'Deleted');
  assert.equal(AM.workflowStateText('active'), '');
  assert.equal(AM.workflowStateText(undefined), '');
});

test("the badge is the workflow's own address, with a branch and an event when given", () => {
  const base = { owner: 'o', repo: 'r', file: 'ci one.yml' };
  assert.equal(AM.badgeUrl(base), 'https://github.com/o/r/actions/workflows/ci%20one.yml/badge.svg');
  assert.equal(AM.badgeUrl({ ...base, host: 'ghe.test', branch: 'a/b', event: 'push' }), 'https://ghe.test/o/r/actions/workflows/ci%20one.yml/badge.svg?branch=a%2Fb&event=push');
  assert.equal(AM.badgeMarkdown({ ...base, name: 'My [CI]' }), '[![My CI](https://github.com/o/r/actions/workflows/ci%20one.yml/badge.svg)](https://github.com/o/r/actions/workflows/ci%20one.yml)');
  assert.match(AM.badgeMarkdown({ ...base, host: 'ghe.test' }), /^\[!\[ci one\.yml]\(https:\/\/ghe\.test\//);
});

test('the run form has a field per input of the file, with defaults made sensible', () => {
  assert.deepEqual(AM.dispatchFields(null), []);
  assert.deepEqual(AM.dispatchFields([1]), []);
  assert.deepEqual(AM.dispatchFields('x'), []);
  const fields = AM.dispatchFields({
    plain: null,
    flag: { type: 'boolean', default: true, required: 'true', description: 'A flag' },
    pick: { type: 'choice', options: ['a', 5, { x: 1 }] },
    pick2: { type: 'choice', options: ['a', 'b'], default: 'b' },
    pick3: { type: 'choice', options: 'a' },
    count: { type: 'number', default: 3 },
    odd: { type: 'weird', default: { x: 1 } },
  });
  assert.deepEqual(
    fields.map((f) => [f.name, f.type, f.default, f.required, f.options]),
    [
      ['plain', 'string', '', false, []],
      ['flag', 'boolean', 'true', true, []],
      ['pick', 'choice', 'a', false, ['a', '5', '']],
      ['pick2', 'choice', 'b', false, ['a', 'b']],
      ['pick3', 'choice', '', false, []],
      ['count', 'number', '3', false, []],
      ['odd', 'string', '', false, []],
    ],
  );
  assert.equal(fields[1].description, 'A flag');
  assert.equal(AM.dispatchFields({ x: { type: 'boolean' } })[0].default, 'false');
  assert.equal(AM.dispatchFields({ x: { required: true } })[0].required, true);
});

test('the values of the form are checked field by field before they are sent', () => {
  const fields = AM.dispatchFields({
    name: { required: true },
    flag: { type: 'boolean' },
    pick: { type: 'choice', options: ['a', 'b'] },
    count: { type: 'number' },
    note: {},
  });
  assert.deepEqual(AM.validateDispatch(fields, { name: 'x', flag: true, pick: 'b', count: 5 }), { inputs: { name: 'x', flag: 'true', pick: 'b', count: '5', note: '' } });
  assert.deepEqual(AM.validateDispatch(fields, undefined).errors, { name: 'Required' });
  const bad = AM.validateDispatch(fields, { name: ' ', flag: 'maybe', pick: 'z', count: 'many', extra: 1, note: null });
  assert.deepEqual(bad.errors, { extra: 'The workflow has no such input', name: 'Required', flag: 'Either true or false', pick: 'Not one of the options', count: 'Not a number' });
  assert.equal(bad.error, 'Some inputs need a look.');
  assert.deepEqual(AM.validateDispatch(undefined, { a: 1 }).errors, { a: 'The workflow has no such input' });
  assert.equal(AM.validateDispatch(undefined, undefined).inputs !== undefined, true);
  const many = Array.from({ length: 26 }, (_, i) => ({ name: `i${i}`, type: 'string', description: '', required: false, default: '', options: [] }));
  assert.equal(AM.validateDispatch(many, {}).error, 'GitHub takes at most 25 inputs; this workflow declares 26.');
  const big = [{ name: 'a', type: 'string', description: '', required: false, default: '', options: [] }];
  assert.match(AM.validateDispatch(big, { a: 'x'.repeat(70000) }).error, /^The inputs are longer than GitHub takes/);
});

test('a job name with expressions is a pattern of the names it gets', () => {
  assert.equal(AM.namePattern('plain name'), null);
  const pattern = AM.namePattern('build (${{ matrix.os }}) [x]');
  assert.ok(pattern.test('build (linux) [x]'));
  assert.ok(!pattern.test('build [x]'));
});

test('the graph takes missing lists as empty and puts the jobs of no file job under Other jobs', () => {
  assert.deepEqual(AM.graphLayout(undefined, undefined), { columns: [], edges: [], nodes: [] });
  const job = { id: 7, name: 'lone', status: 'completed', conclusion: 'success', startedAt: iso(0), completedAt: iso(3000) };
  const graph = AM.graphLayout([null, { key: '' }], [null, job]);
  assert.equal(graph.nodes.length, 1);
  assert.deepEqual([graph.nodes[0].key, graph.nodes[0].other, graph.nodes[0].column, graph.nodes[0].durationMs, graph.nodes[0].done], ['job:7', false, 0, 3000, 1]);
  const withFile = AM.graphLayout([{ key: 'build' }], [job]);
  assert.deepEqual(
    withFile.columns.map((c) => c.map((n) => [n.key, n.other])),
    [[['build', undefined]], [['job:7', true]]],
  );
  assert.equal(withFile.nodes[0].state.key, 'pending');
  assert.equal(AM.graphLayout([{ key: 'build' }], [], undefined, true).nodes[0].state.key, 'skipped');
  const backwards = AM.graphLayout([{ key: 'build' }], [{ id: 1, name: 'build', status: 'completed', startedAt: iso(3000), completedAt: iso(0) }]);
  assert.equal(backwards.nodes[0].durationMs, null);
});

test('the jobs are placed by name, by matrix or reusable prefix, or by the pattern of the name, and needs set the columns', () => {
  const yaml = [
    { key: 'build', name: 'Build', matrix: true },
    { key: 'test', needs: ['build', 'ghost'] },
    { key: 'ship', name: 'ship ${{ env.X }}', needs: ['test', 'build'] },
    { key: 'call', uses: './.github/workflows/x.yml' },
    { key: 'loop-a', needs: ['loop-b'] },
    { key: 'loop-b', needs: ['loop-a'] },
  ];
  const api = [
    { id: 1, name: 'Build (linux)', status: 'completed', conclusion: 'success', startedAt: iso(0), completedAt: iso(1000) },
    { id: 2, name: 'Build (mac)', status: 'in_progress', startedAt: iso(500) },
    { id: 3, name: 'test', status: 'completed', conclusion: 'failure', startedAt: iso(2000), completedAt: iso(4000) },
    { id: 4, name: 'ship v1', status: 'queued' },
    { id: 5, name: 'call / inner', status: 'completed', conclusion: 'success' },
    { id: 6, name: 'stray', status: 'queued' },
    { id: 7, name: 'ship v1 (x)', status: 'queued' },
    { id: 8, name: '', status: 'queued' },
  ];
  const graph = AM.graphLayout(yaml, api, Date.parse(iso(9000)), false);
  const by = Object.fromEntries(graph.nodes.map((n) => [n.key, n]));
  assert.deepEqual(
    by.build.jobs.map((j) => j.id),
    [1, 2],
  );
  assert.deepEqual([by.build.kind, by.build.group, by.build.done, by.build.durationMs, by.build.state.key], ['matrix', true, 1, 9000, 'in_progress']);
  assert.deepEqual(by.test.needs, ['build']);
  assert.equal(by.test.kind, 'job');
  assert.equal(by.test.name, 'test');
  assert.deepEqual(
    by.ship.jobs.map((j) => j.id),
    [4, 7],
  );
  assert.equal(by.ship.name, 'ship');
  assert.equal(by.call.kind, 'reusable');
  assert.deepEqual(
    by.call.jobs.map((j) => j.id),
    [5],
  );
  assert.deepEqual([by.build.column, by.test.column, by.ship.column, by.call.column], [0, 1, 2, 0]);
  // In a cycle the job met again counts for none, so the chain is read from the second one.
  assert.deepEqual([by['loop-a'].column, by['loop-b'].column], [2, 1]);
  assert.equal(by['job:6'].other, true);
  assert.equal(graph.columns.length, 4);
  assert.deepEqual(
    graph.edges.filter((e) => e.to === 'ship'),
    [
      { from: 'test', to: 'ship' },
      { from: 'build', to: 'ship' },
    ],
  );
  const lone = AM.graphLayout([{ key: 'k', name: 'run ${{ x }}' }], [{ id: 1, name: 'run 1', status: 'queued' }]);
  assert.equal(lone.nodes[0].name, 'run 1');
});

test("usage rows give each job's time and their sum", () => {
  assert.deepEqual(AM.usageRows(undefined), { rows: [], total: 0 });
  const usage = AM.usageRows([{ id: 1, name: 'a', status: 'completed', conclusion: 'success', startedAt: iso(0), completedAt: iso(2000) }, null, { id: 2, name: 'b', status: 'queued' }], Date.parse(iso(5000)));
  assert.deepEqual(
    usage.rows.map((r) => [r.id, r.name, r.state.key, r.ms]),
    [
      [1, 'a', 'success', 2000],
      [2, 'b', 'queued', null],
    ],
  );
  assert.equal(usage.total, 2000);
});

test('a log line has its kind and text without the mark, groups fold the lines inside them, times are read', () => {
  assert.equal(AM.logLineKind(undefined), 'plain');
  assert.equal(AM.logLineKind('##[error]boom'), 'error');
  assert.equal(AM.logLineKind('[group]Run x'), 'group');
  assert.equal(AM.logLineKind('plain text'), 'plain');
  assert.equal(AM.logLineText(undefined), '');
  assert.equal(AM.logLineText('##[warning]careful'), 'careful');
  assert.deepEqual(AM.logLines(undefined), [{ kind: 'plain', text: '', group: null, time: null }]);
  const lines = AM.logLines('﻿2026-11-01T12:00:00.1234567Z ##[group]Run tests\n2026-11-01T12:00:01Z inside\n##[endgroup]\nafter\n﻿bom line\n');
  assert.deepEqual(lines, [
    { kind: 'group', text: 'Run tests', group: null, time: '2026-11-01T12:00:00.1234567Z' },
    { kind: 'plain', text: 'inside', group: 0, time: '2026-11-01T12:00:01Z' },
    { kind: 'plain', text: 'after', group: null, time: null },
    { kind: 'plain', text: 'bom line', group: null, time: null },
  ]);
  assert.match(AM.missingStepLog(true), /yet\./);
  assert.match(AM.missingStepLog(false), /expired\./);
  assert.equal(AM.logTime(undefined), '');
  assert.equal(AM.logTime('nonsense'), '');
  const stamp = '2026-11-01T12:34:56.1234567Z';
  const d = new Date(stamp.replace(/(\.\d{3})\d+/, '$1'));
  const two = (n) => String(n).padStart(2, '0');
  assert.equal(AM.logTime(stamp), `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`);
});

test('an actions address gives the run, its attempt and its job, and the GitHub pages have addresses', () => {
  assert.equal(AM.parseActionsUrl(undefined), null);
  assert.equal(AM.parseActionsUrl('https://github.com/o/r/pull/1'), null);
  assert.deepEqual(AM.parseActionsUrl('https://github.com/o/r.x/actions/runs/123'), { owner: 'o', repo: 'r.x', runId: 123, attempt: null, jobId: null });
  assert.deepEqual(AM.parseActionsUrl('https://ghe.test/o/r/actions/runs/123/attempts/2/job/456'), { owner: 'o', repo: 'r', runId: 123, attempt: 2, jobId: 456 });
  assert.equal(AM.githubPage({ owner: 'o', repo: 'r' }, 'runners'), 'https://github.com/o/r/settings/actions/runners');
  assert.equal(AM.githubPage({ host: 'ghe.test', owner: 'o', repo: 'r' }, 'caches'), 'https://ghe.test/o/r/actions/caches');
  assert.equal(AM.githubPage({ owner: 'o', repo: 'r' }, 'nope'), null);
});
