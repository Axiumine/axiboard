// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions that other sessions started (legacy/session-launches.js): the index of who launched
// whom, the chip of a row, the menu items, "Squad messages" and the groups of "Launched by".
// Written once against an abstract Driver: launches.capture.test.ts runs them on the legacy
// script and writes the goldens; the TypeScript twin (src/renderer/views/projects/
// launches.golden.test.tsx) runs the same steps and must match them. Made-up demo data only.
/// <reference lib="dom" />
import { plainValue } from './helpers.fixtures';
import type { Driver } from './helpers.fixtures';
import { fieldsIn } from '../../../src/common/unknown-values';
import { need } from '../../need-value';
import { callPage, jsonList } from '../read';

type Json = Record<string, unknown>;

/** A lead that started two sessions, one of which started another; and one of nobody's. */
export const squad = (): Json[] => [
  { sessionId: 'p', name: 'Fix parser', squadName: 'lead' },
  { sessionId: 'c1', summary: 'Write the tests', launchedBy: 'p', squadName: 'tester' },
  { sessionId: 'c2', aiTitle: 'Review the change', launchedBy: 'p', squadName: 'reviewer' },
  { sessionId: 'g', firstPrompt: 'Check the docs', launchedBy: 'c1', squadName: 'docs' },
  { sessionId: 'alone', summary: 'Something else' },
];

interface Index {
  parentOf(id: string): Json | null;
  childrenOf(id: string): Json[];
}

const isIndex = (value: unknown): value is Index => typeof fieldsIn(value).parentOf === 'function' && typeof fieldsIn(value).childrenOf === 'function';

/** The launch index the page built. */
function launchIndex(value: unknown): Index {
  if (!isIndex(value)) throw new TypeError('not a launch index');
  return value;
}

/** A menu's rows, the ones of a submenu among them. */
const rows = (value: unknown): Json[] => jsonList(value);
const row = (list: Json[], at: number): Json => need(list[at], `menu row ${at}`);

/** An index as ids: who each session's launcher and children are. */
const describeIndex = (index: Index, ids: string[]): unknown =>
  Object.fromEntries(
    ids.map((id) => [
      id,
      {
        parent: index.parentOf(id)?.sessionId ?? null,
        children: index.childrenOf(id).map((s) => s.sessionId),
      },
    ]),
  );

export interface LaunchScenario {
  results?: Record<string, unknown>;
  run(d: Driver): Promise<void>;
}

const load = (d: Driver, sessions: Json[]): void => {
  d.world.sessionMap.clear();
  for (const s of sessions) d.world.sessionMap.set(String(s.sessionId), s);
};

export const SCENARIOS: Record<string, LaunchScenario> = {
  index: {
    async run(d) {
      const sessions = [...squad(), { sessionId: 'orphan', launchedBy: 'gone' }, { sessionId: 'self', launchedBy: 'self' }, { launchedBy: 'p' }];
      const index = launchIndex(await d.call('buildLaunchIndex', sessions));
      d.snap('index', { index: describeIndex(index, ['p', 'c1', 'c2', 'g', 'alone', 'orphan', 'self', 'unknown', 'gone']) });
      const fromSet = launchIndex(await d.call('buildLaunchIndex', new Set(squad())));
      d.snap('from a Set', { index: describeIndex(fromSet, ['p', 'c1']) });
    },
  },
  chips: {
    async run(d) {
      const list = squad();
      const index = launchIndex(await d.call('buildLaunchIndex', list));
      const chips: Json = {};
      for (const s of list) chips[String(s.sessionId)] = await d.call('launchChipHtml', s, index);
      d.snap('chips', { chips });
      const one = [{ sessionId: 'a' }, { sessionId: 'b', launchedBy: 'a' }];
      d.snap('one child', { html: await d.call('launchChipHtml', one[0], await d.call('buildLaunchIndex', one)) });
      const unnamed = [
        { sessionId: 'p', name: 'Lead' },
        { sessionId: 'x', launchedBy: 'p' },
      ];
      d.snap('no squad name', { html: await d.call('launchChipHtml', unnamed[1], await d.call('buildLaunchIndex', unnamed)) });
      const orphan = { sessionId: 'o', launchedBy: 'gone' };
      d.snap('launcher not listed', { html: await d.call('launchChipHtml', orphan, index) });
    },
  },
  titles: {
    async run(d) {
      const titles: Json = {};
      const cases: Record<string, Json> = {
        name: { sessionId: 'a', name: 'A name' },
        ai: { sessionId: 'a', aiTitle: 'AI title' },
        summary: { sessionId: 'a', summary: 'Summary' },
        prompt: { sessionId: 'a', firstPrompt: 'First prompt' },
        none: { sessionId: 'a' },
        long: { sessionId: 'a', name: 'x'.repeat(60) },
        edge: { sessionId: 'a', name: 'y'.repeat(40) },
        over: { sessionId: 'a', name: 'z'.repeat(41) },
        plan: { sessionId: 'a', name: 'Implement the following plan: Ship <it>' },
      };
      for (const [label, s] of Object.entries(cases)) titles[label] = await d.call('launchTitle', s);
      d.snap('titles', { titles });
      const risky = [
        { sessionId: 'p', name: 'A "quoted" <title> & more' },
        { sessionId: 'c', launchedBy: 'p' },
      ];
      const index = await d.call('buildLaunchIndex', risky);
      d.snap('escaped chip', { html: await d.call('launchChipHtml', risky[1], index), chip: await d.call('launchChip', risky[1], index) });
    },
  },
  'menu-items': {
    async run(d) {
      const list = squad();
      const index = launchIndex(await d.call('buildLaunchIndex', list));
      const opened: unknown[] = [];
      const open = (s: Json): void => {
        opened.push(s.sessionId);
      };
      const items = async (id: string): Promise<unknown> =>
        plainValue(
          await d.call(
            'launchMenuItems',
            list.find((s) => s.sessionId === id),
            index,
            open,
          ),
        );
      d.snap('menus', { child: await items('c1'), lead: await items('p'), leaf: await items('g'), alone: await items('alone') });
      const child = rows(await d.call('launchMenuItems', list[1], index, open));
      callPage(row(child, 0), 'onClick');
      const lead = rows(await d.call('launchMenuItems', list[0], index, open));
      callPage(row(rows(row(lead, 0).submenu), 1), 'onClick');
      d.snap('clicks', { opened });
    },
  },
  'squad-messages': {
    results: { getSquadStory: (id: string) => Promise.resolve(id === 'g' ? { error: 'This session is not in a squad.' } : { file: '/work/demo/data/squads/sq/story.md' }) },
    async run(d) {
      const list = squad();
      const index = launchIndex(await d.call('buildLaunchIndex', list));
      const message = async (s: Json): Promise<void> => {
        const items = rows(await d.call('launchMenuItems', s, index, () => {}));
        await callPage(
          need(
            items.find((i) => i.label === 'Squad messages'),
            'Squad messages',
          ),
          'onClick',
        );
        await d.settle();
      };
      await message({ sessionId: 'lone', name: 'Alone', squadName: 'lead' });
      d.snap('opens the story');
      await message(need(list[3]));
      d.snap('shows the error');
    },
  },
  groups: {
    async run(d) {
      const list = squad();
      const index = launchIndex(await d.call('buildLaunchIndex', list));
      const groups: Json = {};
      for (const s of list) groups[String(s.sessionId)] = await d.call('launchGroupOf', s, index);
      groups.orphan = await d.call('launchGroupOf', { sessionId: 'o', launchedBy: 'gone' }, index);
      d.snap('groups', { groups });
    },
  },
  'current-index': {
    async run(d) {
      load(d, squad());
      const first = launchIndex(await d.callSync('currentLaunchIndex'));
      const again = launchIndex(await d.callSync('currentLaunchIndex'));
      d.snap('while drawing', { same: first === again, index: describeIndex(first, ['p', 'c1', 'g']) });
      d.world.sessionMap.set('n', { sessionId: 'n', launchedBy: 'alone' });
      await d.settle();
      const next = launchIndex(await d.callSync('currentLaunchIndex'));
      d.snap('the next drawing', { same: next === first, index: describeIndex(next, ['n', 'alone']) });
    },
  },
};
