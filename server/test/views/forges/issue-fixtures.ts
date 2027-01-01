// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Issues that are made up, and a service that answers with them and keeps what it was asked to change.
import type { IssueState, IssuePage } from '@axiboard/shared/issues-model';
import type { IssueListing, IssueMessage, IssueRead, IssueService, IssueSide, ListedIssue, ListFilter } from '../../../src/views/forges/issue-service';
import type { StartItem } from '../../../src/views/forges/start-session';

export const page = (given: Partial<IssuePage> = {}): IssuePage => ({
  number: 7,
  title: 'Broken thing',
  url: 'https://example.test/issues/7',
  open: true,
  confidential: false,
  byline: '#7 · ann',
  marks: '',
  createdAt: null,
  labels: [],
  facts: [],
  body: '',
  ...given,
});

export const startItem = (given: Partial<StartItem> = {}): StartItem => ({ kind: 'issues', itemText: 'o/r#7', prompt: 'Work on it.', ...given });

export const line = (given: Partial<ListedIssue> = {}): ListedIssue => ({ number: 1, title: 'First', open: true, author: 'ann', at: null, comments: 0, assignees: [], labels: [], confidential: false, url: 'https://example.test/issues/1', milestone: '', start: null, ...given });

export const message = (given: Partial<IssueMessage> = {}): IssueMessage => ({ author: 'carol', url: 'https://example.test/issues/7#c1', body: 'Same here', quoteNote: '', pictures: [], hidden: '', edit: null, remove: null, hide: null, show: null, reactions: [], ...given });

export const issueRead = (given: Partial<IssueRead> = {}): IssueRead => ({
  page: page(),
  entries: [],
  hasMore: false,
  comment: (body) => ({ kind: 'comment', body }),
  locked: '',
  title: (title) => ({ kind: 'title', title }),
  states: [],
  sides: [],
  messages: new Map(),
  actions: [],
  facts: [],
  related: [],
  start: null,
  ...given,
});

export const side = (given: Partial<IssueSide> = {}): IssueSide => ({ kind: 'labels', name: 'Labels', chosen: [], held: [], change: (chosen) => ({ kind: 'labels', chosen: [...chosen] }), ...given });

export const EMPTY_LISTING: IssueListing = { items: [], next: null, counts: '' };

/** A filter that lists what is given, by state: 'opened' first. */
export function filterOf(list: ListFilter['list'], given: Partial<ListFilter> = {}, state: IssueState = 'opened'): ListFilter {
  const filter: ListFilter = {
    key: state,
    state,
    shown: '',
    withState: (next) => filterOf(list, given, next),
    cleared: () => filterOf(list, given),
    list,
    search: () => Promise.resolve(null),
    choose: () => Promise.resolve(null),
    ...given,
  };
  return filter;
}

export interface FakeService {
  readonly service: IssueService;
  /** The parameters of every change. */
  readonly edits: Record<string, unknown>[];
}

export function fakeService(given: Partial<IssueService> = {}): FakeService {
  const edits: Record<string, unknown>[] = [];
  const service: IssueService = {
    name: 'GitHub',
    filter: filterOf(() => Promise.resolve(EMPTY_LISTING)),
    read: () => Promise.resolve(issueRead()),
    edit: (_link, _ref, params) => {
      edits.push(params);
      return Promise.resolve({ ok: true });
    },
    options: () =>
      Promise.resolve([
        { id: 'l1', title: 'bug' },
        { id: 'l2', title: 'ui' },
      ]),
    templates: () => Promise.resolve({ templates: [], create: (draft) => ({ kind: 'create', ...draft }) }),
    created: () => 0,
    submit: 'Submit new issue',
    confidential: false,
    ...given,
  };
  return { service, edits };
}
