// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-queue-rows.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { queueBody, enqueueRequest, folderChoices, levelChoices, loadedOf, keysToRun, sourcesOfMarks, startPicked, trustRequest } = require(paths.file('shared/src/factory-queue-rows'));

const bodyOf = (...[source, loaded, filter, picked, jobs]) => queueBody(source, loaded, { filter, picked, jobs });
const runKeys = (...[lists, picked, order, jobs, one]) => keysToRun(lists, { picked, order, jobs, one });
const { makeJob } = require('../testing/factory-jobs');

const item = (over = {}) => ({ key: 'todo:1', source: 'todo', id: '1', title: 'Export CSV', provenance: { trusted: true }, ...over });
const issue = (over = {}) => item({ key: 'issue:7', source: 'issue', id: '7', title: 'Crash on start', provenance: { trusted: false, author: 'ann', authorAssociation: 'NONE', labeledBy: 'sentry[bot]' }, ...over });
describe('what a query of work items says', () => {
  it('is loading, failed or ready', () => {
    assert.deepStrictEqual(loadedOf({ data: undefined, error: null }), { status: 'loading' });
    assert.deepStrictEqual(loadedOf({ data: undefined, error: new Error('gh failed') }), { status: 'error', error: 'gh failed' });
    assert.deepStrictEqual(loadedOf({ data: [item()], error: null }), { status: 'ready', items: [item()] });
  });
});
describe('what starts picked', () => {
  it('is what is marked, and the lists to read for it', () => {
    assert.deepStrictEqual([...startPicked({ marks: ['plan:1', 'todo:2'] })], ['plan:1', 'todo:2']);
    assert.deepStrictEqual([...startPicked({})], []);
    assert.deepStrictEqual(sourcesOfMarks(['plan:1', 'plan:2', 'todo:3', 'other:4']), ['plan', 'todo']);
  });
});
describe('the body of a tab', () => {
  const none = new Set();
  it('is a note while it loads, when it failed (with a retry), when it is empty and when nothing matches', () => {
    assert.deepStrictEqual(bodyOf('todo', undefined, '', none, []), { kind: 'note', text: 'Loading...', error: false, retry: false });
    assert.partialDeepStrictEqual(bodyOf('todo', { status: 'loading' }, '', none, []), { text: 'Loading...' });
    assert.deepStrictEqual(bodyOf('todo', { status: 'error', error: 'No' }, '', none, []), { kind: 'note', text: 'No', error: true, retry: true });
    assert.partialDeepStrictEqual(bodyOf('todo', { status: 'ready', items: [] }, '', none, []), { text: 'No open todos.' });
    assert.partialDeepStrictEqual(bodyOf('issue', { status: 'ready', items: [] }, '', none, []), { text: 'No open issues with the factory label.' });
    assert.partialDeepStrictEqual(bodyOf('todo', { status: 'ready', items: [item()] }, 'zzz', none, []), { text: 'Nothing matches the filter.' });
  });
  it('has a row for each item that matches, ticked when picked, and grey with its stage when a job has it', () => {
    const body = bodyOf('todo', { status: 'ready', items: [item(), item({ key: 'todo:2', title: 'Fix login' })] }, 'csv', new Set(['todo:1']), [makeJob({ itemKey: 'todo:1', stage: 'spec' })]);
    assert.deepStrictEqual(body, {
      kind: 'rows',
      rows: [{ key: 'todo:1', title: 'Export CSV', checked: true, jobStage: 'Spec', jobTitle: 'This item already has a job', meta: null, warnings: [], trust: null }],
    });
  });
  it('warns of an issue from outside and of a label nobody vouched for, and offers to trust a bot', () => {
    const body = bodyOf('issue', { status: 'ready', items: [issue(), issue({ key: 'issue:8', id: '8', provenance: { trusted: false, labeledBy: 'bob', authorAssociation: 'MEMBER' } })] }, '', new Set(), []);
    assert.partialDeepStrictEqual(body, {
      rows: [
        { meta: '#7 · @ann', warnings: ['outside author', 'Labeled by sentry[bot]'], trust: 'sentry[bot]' },
        { meta: '#8', warnings: ['Labeled by bob'], trust: null },
      ],
    });
  });
});
describe('the keys a run takes', () => {
  const lists = {
    plan: { status: 'ready', items: [item({ key: 'plan:1', source: 'plan' }), item({ key: 'plan:2', source: 'plan' })] },
    todo: { status: 'ready', items: [item()] },
    issue: { status: 'loading' },
  };
  const picked = new Set(['todo:1', 'plan:2', 'plan:1', 'issue:9']);
  it('are the picked ones that have an item, in the order shown, or the order the user chose', () => {
    assert.deepStrictEqual(runKeys(lists, picked, [], [], false), ['plan:1', 'plan:2', 'todo:1']);
    assert.deepStrictEqual(runKeys(lists, picked, ['todo:1'], [], false), ['todo:1', 'plan:1', 'plan:2']);
  });
  it('leave out an item that has a job not over, and are one for "Run one item"', () => {
    assert.deepStrictEqual(runKeys(lists, picked, [], [makeJob({ itemKey: 'plan:1', stage: 'build' }), makeJob({ itemKey: 'plan:2', stage: 'merged' })], false), ['plan:2', 'todo:1']);
    assert.deepStrictEqual(runKeys(lists, picked, [], [], true), ['plan:1']);
  });
});
describe('the levels of a run', () => {
  it("go up to the project's level", () => {
    assert.deepStrictEqual(
      levelChoices('spec').map((choice) => choice.key),
      ['spec'],
    );
    assert.deepStrictEqual(
      levelChoices('pr').map((choice) => choice.label),
      ['Approve the spec first', 'To the pull request'],
    );
  });
  it('open merging alone from the first day: no lock, nothing disabled', () => {
    assert.deepStrictEqual(levelChoices('merge'), [
      { key: 'spec', label: 'Approve the spec first' },
      { key: 'pr', label: 'To the pull request' },
      { key: 'merge', label: 'Merge when approved' },
    ]);
  });
});
describe('the request that runs the queue', () => {
  it('names the level, and the folder unless it is the default one', () => {
    assert.deepStrictEqual(enqueueRequest(['plan:1'], 'pr', ''), { op: 'enqueue', keys: ['plan:1'], level: 'pr' });
    assert.deepStrictEqual(enqueueRequest(['plan:1'], 'spec', '/work/app'), { op: 'enqueue', keys: ['plan:1'], level: 'spec', folder: '/work/app' });
  });
  it("offers the default folder first, then the project's", () => {
    assert.deepStrictEqual(folderChoices(undefined), [{ key: '', label: 'Default folder' }]);
    assert.deepStrictEqual(
      folderChoices([{ path: '/a', baseBranch: 'main', baseAuto: true, checkCommand: '', checkAuto: true, submodules: false }]).map((choice) => choice.key),
      ['', '/a'],
    );
  });
  it('trusts a bot', () => {
    assert.deepStrictEqual(trustRequest('sentry[bot]'), { op: 'trust-bot', login: 'sentry[bot]' });
  });
});
