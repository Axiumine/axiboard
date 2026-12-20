// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { BUILD_LABEL, buildKeyOf, buildRequest, issueBuildKey, itemKeyOf, markView, marksOf } from '../mark-model';
import { makeJob, makeState } from '../testing/jobs';

const factory = (over = {}) => marksOf(makeState({ marks: ['todo:1'], defaultFolder: '/work/app', jobs: [makeJob({ itemKey: 'plan:5', stage: 'build' }), makeJob({ itemKey: 'plan:6', stage: 'merged' })], ...over }));

describe('the factory as a row reads it', () => {
  it('is read from the state, and is not there while the state is not or the computer has no marks', () => {
    expect(factory()).toMatchObject({ enabled: true, defaultFolder: '/work/app', level: 'pr' });
    expect(factory()?.marks.has('todo:1')).toBe(true);
    expect(marksOf(undefined)).toBeNull();
    expect(marksOf(makeState())).toBeNull();
    expect(marksOf(makeState({ marks: [] }))?.defaultFolder).toBeNull();
  });

  it('has the key of a plan entry or a todo, none without an id', () => {
    expect(itemKeyOf('plan', 'a1')).toBe('plan:a1');
    expect(itemKeyOf('todo', 'b2')).toBe('todo:b2');
    expect(itemKeyOf('todo', undefined)).toBeNull();
  });
});

describe('the mark of a row', () => {
  it('toggles: marked or not, with its request and its title', () => {
    expect(markView(factory(), 'todo:1')).toEqual({ kind: 'mark', key: 'todo:1', on: true, title: 'Marked for the factory', request: { op: 'mark', key: 'todo:1', on: false } });
    expect(markView(factory(), 'todo:2')).toEqual({ kind: 'mark', key: 'todo:2', on: false, title: 'Mark for the factory', request: { op: 'mark', key: 'todo:2', on: true } });
  });

  it('is the stage of the job that works on the item, until it is over', () => {
    expect(markView(factory(), 'plan:5')).toEqual({ kind: 'chip', text: 'Build', title: 'The factory works on this: Build' });
    expect(markView(factory(), 'plan:6')).toMatchObject({ kind: 'mark', on: false });
  });

  it('is nothing when the factory is off, not read, or the row has no key', () => {
    expect(markView(factory({ enabled: false }), 'todo:1')).toBeNull();
    expect(markView(null, 'todo:1')).toBeNull();
    expect(markView(factory(), null)).toBeNull();
  });
});

describe('building with the factory', () => {
  it('offers the key of an item no job works on, and sends it as far as the project\'s level goes', () => {
    expect(buildKeyOf(factory(), 'todo:2')).toBe('todo:2');
    expect(buildKeyOf(factory(), 'plan:5')).toBeNull();
    expect(buildKeyOf(factory({ enabled: false }), 'todo:2')).toBeNull();
    expect(buildKeyOf(null, 'todo:2')).toBeNull();
    expect(buildKeyOf(factory(), null)).toBeNull();
    expect(buildRequest('todo:2', factory({ level: 'merge' }) as NonNullable<ReturnType<typeof factory>>)).toEqual({ op: 'enqueue', keys: ['todo:2'], level: 'merge' });
    expect(BUILD_LABEL).toBe('Build with the factory');
  });

  it('knows the key of an issue of the repository the factory reads, while no job works on it', () => {
    expect(issueBuildKey(factory(), '/work/app', 12)).toBe('issue:12');
    expect(issueBuildKey(factory(), '/other', 12)).toBeNull();
    expect(issueBuildKey(factory({ jobs: [makeJob({ itemKey: 'issue:12', stage: 'spec' })] }), '/work/app', 12)).toBeNull();
    expect(issueBuildKey(null, '/work/app', 12)).toBeNull();
  });
});
