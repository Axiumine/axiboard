// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's groups with sessions set aside: the last one, whatever the grouping, and none during a search.
import { expect, test } from 'vitest';
import { buildOverview, overviewDefaults } from './session-overview-model';
import type { OverviewContext, OverviewPrefs } from './session-overview-model';

const NOW = Date.UTC(2027, 0, 4, 12);
interface Session {
  sessionId: string;
  project?: string;
  starred?: number;
}
const sessions: Session[] = [{ sessionId: 'a', project: 'shop' }, { sessionId: 'b' }, { sessionId: 'c', project: 'shop', starred: 1 }, { sessionId: 'd', project: 'docs' }];

const aside = { isSetAside: ({ sessionId }: Session) => sessionId === 'a' || sessionId === 'c' };

function groups(by: OverviewPrefs['group']['by'], more: Partial<OverviewContext<Session>> = aside) {
  const prefs = overviewDefaults();
  prefs.group.by = by;
  const model = buildOverview(sessions, prefs, {
    isOpen: () => true,
    isRunning: () => true,
    needsInput: () => false,
    isBusy: () => false,
    isResponseReady: () => false,
    timeOf: ({ sessionId }) => NOW - sessionId.charCodeAt(0),
    now: NOW,
    folderOf: () => ({ key: '/f', label: 'f' }),
    projectOf: ({ project }) => (project === undefined ? null : { id: project, name: project }),
    launchGroupOf: () => ({ key: 'x', label: 'x' }),
    visibleCount: 10,
    maxAgeDays: 10,
    ...more,
  });
  return model.groups.map((group) => [group.key, group.label, group.cards.map((card) => card.id).join('')]);
}

test.each<[OverviewPrefs['group']['by'], string[][]]>([
  [
    'project',
    [
      ['docs', 'docs', 'd'],
      ['__no-project__', 'No project', 'b'],
      ['later', 'Later', 'ac'],
    ],
  ],
  [
    'pinned',
    [
      ['others', 'Others', 'bd'],
      ['later', 'Later', 'ac'],
    ],
  ],
  [
    'none',
    [
      ['__all__', 'Now', 'bd'],
      ['later', 'Later', 'ac'],
    ],
  ],
])('grouped by %s, those set aside are in the last group', (by, expected) => {
  expect(groups(by)).toEqual(expected);
});

test('it stays last when the groups keep the places they had', () => {
  expect(groups('project', { ...aside, previousGroups: ['later', '__no-project__', 'docs'] }).map(([key]) => key)).toEqual(['docs', '__no-project__', 'later']);
});

test('with none set aside, or during a search, the groups are the ones there were', () => {
  const plain = [
    ['shop', 'shop', 'ac'],
    ['docs', 'docs', 'd'],
    ['__no-project__', 'No project', 'b'],
  ];
  expect(groups('project', { isSetAside: () => false })).toEqual(plain);
  expect(groups('project', {})).toEqual(plain);
  expect(groups('project', { ...aside, searchIds: new Set(['a', 'b', 'c', 'd']) })).toEqual(plain);
  expect(groups('none', { isSetAside: () => false }).map(([, label]) => label)).toEqual(['']);
});

test('when every session is set aside, Later is the only group', () => {
  expect(groups('none', { isSetAside: () => true })).toEqual([['later', 'Later', 'abcd']]);
});
