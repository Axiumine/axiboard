// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { askEdit, dropEdit } from '@/overview/edit/open-edits';
import { fakeAppState } from '@/overview/testing/app-state';
import { computer } from '@/overview/testing/fake-connection';
import { ITEMS, keepsLayouts, shown } from '@/overview/testing/layouts';
import { newOverview, NOW, type OverviewScreen } from '@/overview/testing/overview';
import { hearAlerts, hearBack } from '@/overview/testing/page';
import { queryClient } from '@/remote/query';
import { minOf } from '@axiboard/shared/overview/layout';
import { moveInOrder, readingOrder } from '@axiboard/shared/overview/phone-layout';
import type { Placed } from '@axiboard/shared/overview/types';

// The Overview while it is composed on a phone, where there is no room for the grid.

let day = 0;
let page: OverviewScreen;
let kept: ReturnType<typeof keepsLayouts>;
let alerts: ReturnType<typeof hearAlerts>;
let back: ReturnType<typeof hearBack>;

const saved = () => computer.callsOf('save-overview-layout') as [string | null, { items: Placed[] }, number][];
/** The titles in the list, from the first. */
const listed = () =>
  page
    .labels()
    .filter((label) => label.startsWith('Remove '))
    .map((label) => label.slice('Remove '.length));
/** All phases, which was under Plan, takes its place at the top. */
const WITHOUT_PLAN = ['All phases', 'from-the-future'];

const start = async (width = 360) => {
  page = newOverview({ width });
  await page.draw();
  await act(async () => {
    askEdit('p');
  });
};
/** Past the first question. */
const compose = async (scope = 'Every project without an Overview of its own shows it.', width?: number) => {
  await start(width);
  await page.tap(page.labels().find((label) => label.endsWith(scope)) ?? scope);
  await page.tap('Continue');
};

beforeEach(() => {
  day += 1;
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW + day * 86_400_000 });
  fakeAppState();
  computer.reset();
  kept = keepsLayouts();
  alerts = hearAlerts();
  back = hearBack();
});

afterEach(async () => {
  await page.clear();
  dropEdit('p');
  await jest.advanceTimersByTimeAsync(20_000);
  queryClient.clear();
  computer.changes();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('which projects it is for', () => {
  it('is asked first, in the place of the widgets, and Cancel gives up the edit', async () => {
    await start();
    expect(page.has('Edit overview')).toBe(true);
    expect(page.has('Open Plan')).toBe(false);
    expect(page.find('All projects. Every project without an Overview of its own shows it.').props.accessibilityState).toMatchObject({ checked: true });
    expect(page.has('Use the common overview')).toBe(false);
    await page.tap('Cancel');
    expect(page.has('Open Plan')).toBe(true);
    expect(alerts.told).toEqual([]);
    expect(saved()).toEqual([]);
  });

  it('is the project alone when that is chosen: the others keep the common one', async () => {
    await compose('Shop gets its own Overview, and no longer follows the common one.');
    expect(page.has('Only this project')).toBe(true);
    await page.tap('Remove Plan');
    await page.tap('Done');
    await page.pass(0);
    expect(saved()).toEqual([['p', { version: 1, items: expect.any(Array) }, 0]]);
    expect(kept.now.common.layout.items).toEqual(ITEMS);
    expect(page.has('Open Plan')).toBe(false);
    expect(page.has('Open All phases')).toBe(true);
  });

  it('is asked again from the bar as often as it is pressed, and closing it changes nothing', async () => {
    await compose();
    for (let time = 0; time < 2; time++) {
      await page.tap('All projects');
      expect(page.has('Continue')).toBe(true);
      await page.tap('Close');
      expect(page.has('Continue')).toBe(false);
    }
    await page.tap('All projects');
    await page.tap('Only this project. Shop gets its own Overview, and no longer follows the common one.');
    await page.tap('Continue');
    expect(page.has('Only this project')).toBe(true);
    expect(listed()).toHaveLength(3);
  });

  it('is what the project has now, when it has one of its own, which can be given up after a yes', async () => {
    kept.now = shown(ITEMS.slice(0, 1), { own: true, revision: 4 });
    await start();
    expect(page.find('Only this project. Shop keeps its own Overview.').props.accessibilityState).toMatchObject({ checked: true });
    await page.tap('Use the common overview');
    expect(alerts.texts()).toEqual(['Use the common overview?: Shop will show the common Overview. Its own is removed, with what you changed in it now. This cannot be undone.']);
    alerts.press('Cancel');
    await page.pass(0);
    expect(computer.callsOf('reset-overview-layout')).toEqual([]);

    computer.answers({ 'reset-overview-layout': () => ({ error: 'The database is busy' }) });
    await page.tap('Use the common overview');
    await act(async () => {
      alerts.press('Use the common overview');
    });
    expect(alerts.texts().at(-1)).toBe('The project keeps its own Overview: The database is busy');
    expect(page.has('Continue')).toBe(true);

    const { common } = kept.now;
    computer.answers({
      'reset-overview-layout': () => {
        kept.now = { ...common, own: false, revision: 0, common };
        return { ok: true };
      },
    });
    await page.tap('Use the common overview');
    await act(async () => {
      alerts.press('Use the common overview');
    });
    await page.pass(0);
    expect(page.has('Open All phases')).toBe(true);
    expect(page.has('Continue')).toBe(false);
  });

  it('is not asked twice of an edit that goes on: the page is made again around it', async () => {
    await compose();
    await page.tap('Remove Plan');
    await page.clear();
    page = newOverview();
    await page.draw();
    expect(page.has('Continue')).toBe(false);
    expect(listed()).toEqual(WITHOUT_PLAN);
  });
});

describe('the list', () => {
  const FIVE: Placed[] = [
    { id: 'todos', x: 0, y: 0, w: 4, h: 8 },
    { id: 'prs', x: 4, y: 0, w: 8, h: 4 },
    { id: 'from-the-future', x: 4, y: 4, w: 4, h: 4 },
    { id: 'issues', x: 8, y: 4, w: 4, h: 4 },
    { id: 'runs', x: 0, y: 8, w: 12, h: 4 },
  ];
  const TITLES: Record<string, string> = { todos: 'Todos', prs: 'Pull requests', issues: 'Issues', runs: 'Actions', 'from-the-future': 'from-the-future' };
  const titlesOf = (items: readonly Placed[]) => readingOrder(items).map(({ id }) => TITLES[id]);
  const moves = (title: string, actionName: 'increment' | 'decrement') => page.does(`Move ${title}`, 'onAccessibilityAction', { nativeEvent: { actionName } });

  it('has every widget in the order they are read in, also one it does not know, with its size', async () => {
    kept.now = shown([...FIVE].reverse());
    await compose();
    expect(listed()).toEqual(titlesOf(FIVE));
    expect(page.has('Todos, 4 columns wide, 8 rows high')).toBe(true);
    expect(page.texts()).toContain('This version of Axiboard does not have this widget.');
  });

  it.each([
    ['Actions', 'decrement', 'runs', 3],
    ['Todos', 'increment', 'todos', 1],
  ] as const)('puts %s a place further (%s), and the order it shows is the one that is saved and drawn', async (title, action, id, to) => {
    kept.now = shown(FIVE);
    await compose();
    await moves(title, action);
    const expected = moveInOrder(FIVE, id, to);
    expect(listed()).toEqual(titlesOf(expected));
    await page.tap('Done');
    await page.pass(0);
    const items = saved()[0]?.[1].items ?? [];
    expect(titlesOf(items)).toEqual(titlesOf(expected));
    // One it does not know is saved too, and not drawn.
    expect(
      page
        .labels()
        .filter((label) => label.startsWith('Open '))
        .map((label) => label.slice(5)),
    ).toEqual(titlesOf(expected).filter((one) => one !== 'from-the-future'));
  });

  it('takes a widget away, brings it back with Undo, and takes it away again with Redo', async () => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await compose();
    expect(page.find('Undo').props.accessibilityState).toMatchObject({ disabled: true });
    await page.tap('Remove Plan');
    expect(listed()).toEqual(WITHOUT_PLAN);
    await page.tap('Undo');
    expect(listed()).toEqual(['Plan', 'from-the-future', 'All phases']);
    await page.tap('Redo');
    expect(listed()).toEqual(WITHOUT_PLAN);
    expect(page.find('Redo').props.accessibilityState).toMatchObject({ disabled: true });
    expect(said.mock.calls).toEqual([['Plan removed'], ['Undone: Plan removed'], ['Plan removed']]);
  });

  it('starts from another composition, or from none', async () => {
    await compose();
    await page.tap('Empty');
    expect(listed()).toEqual([]);
    expect(page.has('The Overview is empty. Press Add widgets to choose what it shows.')).toBe(true);
    await page.tap('Suggested');
    expect(listed().length).toBeGreaterThan(5);
    await page.tap('Undo');
    await page.tap('Undo');
    expect(listed()).toEqual(['Plan', 'from-the-future', 'All phases']);
  });
});

describe('the size and the place of a widget', () => {
  it('are never under what it needs', async () => {
    const { w, h } = minOf('phases');
    await compose();
    await page.tap('All phases, 6 columns wide, 4 rows high');
    const widths = page
      .labels()
      .filter((label) => /^\d+ columns$/.test(label))
      .map((label) => parseInt(label, 10));
    expect(widths.at(-1)).toBe(12);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(w);
    await page.tap(`${widths[0]} columns`);
    for (let row = 4; row > h; row--) await page.tap('One row less');
    expect(page.find('One row less').props.accessibilityState).toMatchObject({ disabled: true });
    await page.tap('One row less');
    await page.tap('Close', 1);
    expect(page.labels()).toContain(`All phases, ${widths[0]} columns wide, ${h} rows high`);
    await page.tap('Done');
    await page.pass(0);
    expect(saved()[0]?.[1].items.find(({ id }) => id === 'phases')).toMatchObject({ w: widths[0], h });
  });

  it('has the place in the list: one up or down, the top and the end, off where it is there already', async () => {
    await compose();
    const off = () => ['Move up', 'Move down', 'To the top', 'To the end'].filter((name) => page.find(name).props.accessibilityState.disabled);
    await page.tap('Plan, 6 columns wide, 4 rows high');
    expect(off()).toEqual(['Move up', 'To the top']);
    await page.tap('To the end');
    expect(listed().at(-1)).toBe('Plan');
    expect(off()).toEqual(['Move down', 'To the end']);
    await page.tap('Move up');
    expect(listed()[1]).toBe('Plan');
    expect(off()).toEqual([]);
    await page.tap('Move down');
    expect(listed()[2]).toBe('Plan');
    await page.tap('To the top');
    expect(listed()[0]).toBe('Plan');
  });

  it('can be those of one it does not know', async () => {
    await compose();
    await page.tap('from-the-future, 6 columns wide, 4 rows high');
    await page.tap('One row more');
    await page.tap('Done');
    await page.pass(0);
    expect(saved()[0]?.[1].items.find(({ id }) => id === 'from-the-future')).toMatchObject({ w: 6, h: 5 });
  });
});

describe('the catalogue', () => {
  const search = (words: string) => page.does('Search widgets', 'onChangeText', words);

  it('adds what is found by its words, stays open for others, and is left empty of the search', async () => {
    await compose();
    await page.tap('Add widgets');
    await search('issues assigned');
    await page.tap('Add Assigned to me');
    expect(page.has('Assigned to me, in the Overview: show it')).toBe(true);
    await search('nothing like this');
    expect(page.has('No widget with these words.')).toBe(true);
    await page.tap('Close');
    expect(listed()).toContain('Assigned to me');
    await page.tap('Add widgets');
    expect(page.find('Search widgets').props.value).toBe('');
  });

  it('goes to one that is there already', async () => {
    await compose();
    await page.tap('Add widgets');
    await search('all phases');
    await page.tap('All phases, in the Overview: show it');
    expect(page.has('Search widgets')).toBe(false);
    expect(listed()).toHaveLength(3);
  });
});

describe('the end of the edit', () => {
  it('asks before what was composed is lost, with Cancel and with Back', async () => {
    await compose();
    await page.tap('Remove Plan');
    await page.tap('Cancel');
    expect(alerts.buttons()).toEqual(["Don't save", 'Cancel', 'Save']);
    await act(async () => {
      alerts.press('Cancel');
    });
    expect(listed()).toHaveLength(2);
    await act(async () => {
      back.press();
    });
    expect(alerts.told).toHaveLength(2);
    await act(async () => {
      alerts.press("Don't save");
    });
    expect(page.has('Open Plan')).toBe(true);
    expect(saved()).toEqual([]);
  });

  it('is at once when nothing changed, and nothing is saved', async () => {
    await compose();
    await act(async () => {
      back.press();
    });
    expect(page.has('Open Plan')).toBe(true);
    await act(async () => {
      askEdit('p');
    });
    await page.tap('Continue');
    await page.tap('Done');
    await page.pass(0);
    expect(page.has('Open Plan')).toBe(true);
    expect(alerts.told).toEqual([]);
    expect(saved()).toEqual([]);
  });

  it('saves once however often it is pressed, and meanwhile nothing changes', async () => {
    let answer: (value: unknown) => void = () => {};
    await compose();
    await page.tap('Remove Plan');
    computer.answers({
      'save-overview-layout': () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    await page.tap('Done');
    expect(page.has('Saving…')).toBe(true);
    await page.tap('Saving…');
    await page.tap('Undo');
    await page.tap('Remove All phases');
    expect(listed()).toEqual(WITHOUT_PLAN);
    await act(async () => {
      answer({ ok: true, revision: 2 });
    });
    await page.pass(0);
    expect(saved()).toHaveLength(1);
    expect(page.has('Open All phases')).toBe(true);
  });

  it('says why it could not be saved, and goes on: with no computer too', async () => {
    await compose();
    await page.tap('Remove Plan');
    computer.answers({ 'save-overview-layout': () => ({ error: 'The disk is full' }) });
    await page.tap('Done');
    await page.pass(0);
    expect(page.has('It could not be saved: The disk is full')).toBe(true);
    await act(async () => {
      computer.lost();
    });
    await page.tap('Done');
    await page.pass(0);
    expect(page.texts().find((text) => text.startsWith('It could not be saved'))).toMatch(/connect/);
    expect(listed()).toHaveLength(2);

    keepsLayouts(kept.now);
    await act(async () => {
      computer.offers('read-overview-source', 'get-overview-layout', 'save-overview-layout');
    });
    await page.tap('Done');
    await page.pass(0);
    expect(page.has('Open All phases')).toBe(true);
    expect(page.has('Open Plan')).toBe(false);
  });

  it('finds that another device changed it, and asks which one stays', async () => {
    await compose();
    await page.tap('Remove Plan');
    kept.now = shown(ITEMS.slice(0, 1), { revision: 7 });
    await page.tap('Done');
    await page.pass(0);
    expect(alerts.told).toHaveLength(1);
    expect(alerts.texts()[0]).toMatch(/^This overview was changed on another device\./);
    await act(async () => {
      alerts.press('Cancel');
    });
    expect(listed()).toEqual(WITHOUT_PLAN);

    await page.tap('Done');
    await page.pass(0);
    await act(async () => {
      alerts.press('Load the new one');
    });
    expect(listed()).toEqual(['Plan']);
    await page.tap('Undo');
    expect(listed()).toEqual(WITHOUT_PLAN);

    kept.now = shown(ITEMS.slice(0, 1), { revision: 8 });
    await page.tap('Done');
    await page.pass(0);
    await act(async () => {
      alerts.press('Keep mine');
    });
    await page.pass(0);
    expect(kept.now.layout.items.map(({ id }) => id)).toEqual(['phases', 'from-the-future']);
    expect(page.has('Open All phases')).toBe(true);
  });
});

it('goes on in the grid when the phone is unfolded, with its steps, and back', async () => {
  await compose();
  await page.tap('Remove Plan');
  await page.turnsTo(1000);
  expect(page.has('Continue')).toBe(false);
  expect(page.labels()).toEqual(expect.arrayContaining(['from-the-future, column 7, row 1, 6 columns wide, 4 rows high']));
  await page.tap('Undo');
  await page.turnsTo(360);
  expect(listed()).toEqual(['Plan', 'from-the-future', 'All phases']);
  await page.tap('Redo');
  expect(listed()).toEqual(WITHOUT_PLAN);
});

it('leaves Back to the page and asks nothing while its tab is not the one in view', async () => {
  await compose();
  await page.tap('All projects');
  expect(back.count()).toBe(1);
  await page.draw({ active: false });
  expect(back.count()).toBe(0);
  expect(page.has('Continue')).toBe(false);
  await page.draw({ active: true });
  expect(listed()).toHaveLength(3);
});
