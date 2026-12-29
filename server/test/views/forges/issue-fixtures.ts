// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Issues that are made up, and a service that answers with them and keeps what it was asked to change.
import type { IssueLine, IssuePage } from '@axiboard/shared/issues-model';
import type { IssueRead, IssueService, IssueSide } from '../../../src/views/forges/issue-service';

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

export const line = (given: Partial<IssueLine> = {}): IssueLine => ({ number: 1, title: 'First', open: true, author: 'ann', at: null, comments: 0, assignees: [], labels: [], confidential: false, ...given });

export const issueRead = (given: Partial<IssueRead> = {}): IssueRead => ({
  page: page(),
  entries: [],
  hasMore: false,
  comment: (body) => ({ kind: 'comment', body }),
  title: (title) => ({ kind: 'title', title }),
  states: [],
  sides: [],
  ...given,
});

export const side = (given: Partial<IssueSide> = {}): IssueSide => ({ kind: 'labels', name: 'Labels', chosen: [], change: (chosen) => ({ kind: 'labels', chosen: [...chosen] }), ...given });

export interface FakeService {
  readonly service: IssueService;
  /** The parameters of every change. */
  readonly edits: Record<string, unknown>[];
}

export function fakeService(given: Partial<IssueService> = {}): FakeService {
  const edits: Record<string, unknown>[] = [];
  const service: IssueService = {
    name: 'GitHub',
    list: () => Promise.resolve({ items: [], next: null, counts: '' }),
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
    ...given,
  };
  return { service, edits };
}
