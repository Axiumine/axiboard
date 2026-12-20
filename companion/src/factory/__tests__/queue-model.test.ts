// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { FactoryWorkItemDto } from '@axiboard/shared/remote/dto-factory';
import { bodyOf, enqueueRequest, folderChoices, levelChoices, loadedOf, runKeys, sourcesOfMarks, startPicked, trustRequest, type WorkLists } from '../queue-model';
import { makeJob } from '../testing/jobs';

const item = (over: Partial<FactoryWorkItemDto> = {}): FactoryWorkItemDto => ({ key: 'todo:1', source: 'todo', id: '1', title: 'Export CSV', provenance: { trusted: true }, ...over });
const issue = (over: Partial<FactoryWorkItemDto> = {}) => item({ key: 'issue:7', source: 'issue', id: '7', title: 'Crash on start', provenance: { trusted: false, author: 'ann', authorAssociation: 'NONE', labeledBy: 'sentry[bot]' }, ...over });

describe('what a query of work items says', () => {
  it('is loading, failed or ready', () => {
    expect(loadedOf({ data: undefined, error: null })).toEqual({ status: 'loading' });
    expect(loadedOf({ data: undefined, error: new Error('gh failed') })).toEqual({ status: 'error', error: 'gh failed' });
    expect(loadedOf({ data: [item()], error: null })).toEqual({ status: 'ready', items: [item()] });
  });
});

describe('what starts picked', () => {
  it('is what is marked, and the lists to read for it', () => {
    expect([...startPicked({ marks: ['plan:1', 'todo:2'] })]).toEqual(['plan:1', 'todo:2']);
    expect([...startPicked({})]).toEqual([]);
    expect(sourcesOfMarks(['plan:1', 'plan:2', 'todo:3', 'other:4'])).toEqual(['plan', 'todo']);
  });
});

describe('the body of a tab', () => {
  const none = new Set<string>();

  it('is a note while it loads, when it failed (with a retry), when it is empty and when nothing matches', () => {
    expect(bodyOf('todo', undefined, '', none, [])).toEqual({ kind: 'note', text: 'Loading...', error: false, retry: false });
    expect(bodyOf('todo', { status: 'loading' }, '', none, [])).toMatchObject({ text: 'Loading...' });
    expect(bodyOf('todo', { status: 'error', error: 'No' }, '', none, [])).toEqual({ kind: 'note', text: 'No', error: true, retry: true });
    expect(bodyOf('todo', { status: 'ready', items: [] }, '', none, [])).toMatchObject({ text: 'No open todos.' });
    expect(bodyOf('issue', { status: 'ready', items: [] }, '', none, [])).toMatchObject({ text: 'No open issues with the factory label.' });
    expect(bodyOf('todo', { status: 'ready', items: [item()] }, 'zzz', none, [])).toMatchObject({ text: 'Nothing matches the filter.' });
  });

  it('has a row for each item that matches, ticked when picked, and grey with its stage when a job has it', () => {
    const body = bodyOf('todo', { status: 'ready', items: [item(), item({ key: 'todo:2', title: 'Fix login' })] }, 'csv', new Set(['todo:1']), [makeJob({ itemKey: 'todo:1', stage: 'spec' })]);
    expect(body).toEqual({
      kind: 'rows',
      rows: [{ key: 'todo:1', title: 'Export CSV', checked: true, jobStage: 'Spec', jobTitle: 'This item already has a job', meta: null, warnings: [], trust: null }],
    });
  });

  it('warns of an issue from outside and of a label nobody vouched for, and offers to trust a bot', () => {
    const body = bodyOf('issue', { status: 'ready', items: [issue(), issue({ key: 'issue:8', id: '8', provenance: { trusted: false, labeledBy: 'bob', authorAssociation: 'MEMBER' } })] }, '', new Set(), []);
    expect(body).toMatchObject({
      rows: [
        { meta: '#7 · @ann', warnings: ['outside author', 'Labeled by sentry[bot]'], trust: 'sentry[bot]' },
        { meta: '#8', warnings: ['Labeled by bob'], trust: null },
      ],
    });
  });
});

describe('the keys a run takes', () => {
  const lists: WorkLists = {
    plan: { status: 'ready', items: [item({ key: 'plan:1', source: 'plan' }), item({ key: 'plan:2', source: 'plan' })] },
    todo: { status: 'ready', items: [item()] },
    issue: { status: 'loading' },
  };
  const picked = new Set(['todo:1', 'plan:2', 'plan:1', 'issue:9']);

  it('are the picked ones that have an item, in the order shown, or the order the user chose', () => {
    expect(runKeys(lists, picked, [], [], false)).toEqual(['plan:1', 'plan:2', 'todo:1']);
    expect(runKeys(lists, picked, ['todo:1'], [], false)).toEqual(['todo:1', 'plan:1', 'plan:2']);
  });

  it('leave out an item that has a job not over, and are one for "Run one item"', () => {
    expect(runKeys(lists, picked, [], [makeJob({ itemKey: 'plan:1', stage: 'build' }), makeJob({ itemKey: 'plan:2', stage: 'merged' })], false)).toEqual(['plan:2', 'todo:1']);
    expect(runKeys(lists, picked, [], [], true)).toEqual(['plan:1']);
  });
});

describe('the levels of a run', () => {
  it('go up to the project\'s level', () => {
    expect(levelChoices('spec', 0).choices.map((choice) => choice.key)).toEqual(['spec']);
    expect(levelChoices('pr', undefined).choices.map((choice) => choice.label)).toEqual(['Approve the spec first', 'To the pull request']);
  });

  it('close merging alone until ten jobs are merged, and say so', () => {
    expect(levelChoices('merge', 4)).toEqual({
      choices: [{ key: 'spec', label: 'Approve the spec first', disabled: false }, { key: 'pr', label: 'To the pull request', disabled: false }, { key: 'merge', label: 'Merge when approved', disabled: true }],
      lock: 'After 10 merged jobs (now 4).',
    });
    expect(levelChoices('merge', 10).lock).toBeNull();
    // A computer that does not count merged jobs counts none: merging alone stays locked.
    expect(levelChoices('merge', undefined).choices.find((choice) => choice.key === 'merge')?.disabled).toBe(true);
    expect(levelChoices('merge', 10).choices[2]?.disabled).toBe(false);
  });
});

describe('the request that runs the queue', () => {
  it('names the level, and the folder unless it is the default one', () => {
    expect(enqueueRequest(['plan:1'], 'pr', '')).toEqual({ op: 'enqueue', keys: ['plan:1'], level: 'pr' });
    expect(enqueueRequest(['plan:1'], 'spec', '/work/app')).toEqual({ op: 'enqueue', keys: ['plan:1'], level: 'spec', folder: '/work/app' });
  });

  it('offers the default folder first, then the project\'s', () => {
    expect(folderChoices(undefined)).toEqual([{ key: '', label: 'Default folder' }]);
    expect(folderChoices([{ path: '/a', baseBranch: 'main', baseAuto: true, checkCommand: '', checkAuto: true, submodules: false }]).map((choice) => choice.key)).toEqual(['', '/a']);
  });

  it('trusts a bot', () => {
    expect(trustRequest('sentry[bot]')).toEqual({ op: 'trust-bot', login: 'sentry[bot]' });
  });
});
