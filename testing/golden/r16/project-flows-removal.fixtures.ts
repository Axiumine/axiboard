// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of snoozing and removing a project, part of project-flows.fixtures.ts.

import type { Scenario } from './project-flows-world';
import { SHOP, IN_HOURS, WEB, iso, HOME } from './project-flows-world';
import { plainValue } from './flow-value';
import { jsonList, callPage } from '../read';
import { need } from '../../need-value';

export const REMOVAL_SCENARIOS: Record<string, Scenario> = {
  // --- snooze ---
  'snooze-state': {
    async run(d) {
      const future = { ...SHOP, snoozedUntil: IN_HOURS(5) };
      const past = { ...SHOP, snoozedUntil: IN_HOURS(-1) };
      d.snap('snoozed', { is: await d.call('isProjectSnoozed', future), chip: await d.call('projectStatusChip', future) });
      d.snap('past', { is: await d.call('isProjectSnoozed', past), chip: await d.call('projectStatusChip', past) });
      d.snap('active', { is: await d.call('isProjectSnoozed', SHOP), chip: await d.call('projectStatusChip', SHOP) });
      d.snap('done', { chip: await d.call('projectStatusChip', { ...future, status: 'done' }) });
      d.world.attention = true;
      d.snap('attention', { is: await d.call('isProjectSnoozed', future), chip: await d.call('projectStatusChip', future) });
      d.world.attention = false;
      d.snap('key', { key: await d.call('projectSnoozedKey', [future, past, SHOP, { ...WEB, snoozedUntil: IN_HOURS(2) }]), none: await d.call('projectSnoozedKey', []) });
    },
  },
  'snooze-menu-items': {
    async run(d) {
      const future = { ...SHOP, snoozedUntil: IN_HOURS(5) };
      d.snap('done-project', { items: plainValue(await d.call('snoozeMenuItems', { ...SHOP, status: 'done' })) });
      d.snap('plain', { items: plainValue(await d.call('snoozeMenuItems', SHOP)) });
      d.snap('snoozed', { items: plainValue(await d.call('snoozeMenuItems', future)) });
      d.world.attention = true;
      d.snap('attention', { items: plainValue(await d.call('snoozeMenuItems', SHOP)) });
    },
  },
  'snooze-menu-click-preset': {
    async run(d) {
      const items = jsonList(await d.call('snoozeMenuItems', SHOP));
      await callPage(need(jsonList(need(items[0]).submenu)[1]), 'onClick');
      await d.settle();
      d.snap('three-hours');
    },
  },
  'snooze-menu-wake-now': {
    async run(d) {
      const items = jsonList(await d.call('snoozeMenuItems', { ...SHOP, snoozedUntil: IN_HOURS(5) }));
      await callPage(need(items[0]), 'onClick');
      await d.settle();
      d.snap('woken');
    },
  },
  'snooze-project': {
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p9';
      await d.call('snoozeProject', SHOP, IN_HOURS(2));
      d.snap('other-selected', { selected: d.world.projectsUi.selectedProjectId });
      d.world.projectsUi.selectedProjectId = 'p1';
      await d.call('snoozeProject', SHOP, IN_HOURS(2));
      d.snap('selected', { selected: d.world.projectsUi.selectedProjectId, placeholder: d.world.placeholder.style.display });
      d.world.projectsUi.selectedProjectId = 'p1';
      await d.call('wakeProject', SHOP);
      d.snap('wake-keeps-page', { selected: d.world.projectsUi.selectedProjectId });
    },
  },
  'snooze-project-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p1';
      await d.call('snoozeProject', SHOP, IN_HOURS(2));
      d.snap('done', { selected: d.world.projectsUi.selectedProjectId });
    },
  },
  'snooze-pick-time': {
    async run(d) {
      d.world.promptAnswers.push('2026-01-01T15:30', '2026-01-01T11:00', 'not a date', null);
      await d.call('pickSnoozeTime', SHOP);
      d.snap('future');
      await d.call('pickSnoozeTime', SHOP);
      d.snap('past');
      await d.call('pickSnoozeTime', SHOP);
      d.snap('invalid');
      await d.call('pickSnoozeTime', SHOP);
      d.snap('cancelled');
    },
  },
  'snooze-wake-timer': {
    async run(d) {
      const at = (hours: number): string => iso(d.now() + hours * 3_600_000);
      await d.call('armProjectWakeTimer', [SHOP]);
      await d.tick(10 * 3_600_000);
      d.snap('nothing-snoozed');
      await d.call('armProjectWakeTimer', [
        { ...SHOP, snoozedUntil: at(2) },
        { ...WEB, snoozedUntil: at(1) },
      ]);
      await d.tick(3_599_000);
      d.snap('before-wake');
      await d.tick(2_000);
      d.snap('woke');
      await d.tick(5 * 3_600_000);
      d.snap('no-repeat');
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(2) }]);
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(3) }]);
      await d.tick(2 * 3_600_000 + 1000);
      d.snap('rearmed-not-yet');
      await d.tick(3_600_000);
      d.snap('rearmed-fires');
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(2) }]);
      await d.call('armProjectWakeTimer', []);
      await d.tick(10 * 3_600_000);
      d.snap('cleared');
    },
  },
  'snooze-window-focus': {
    async run(d) {
      await d.focusWindow();
      d.snap('empty-tree');
      d.world.treeProjects = [{ id: 'p1' }, { id: 'p2', snoozedUntil: IN_HOURS(1) }];
      await d.focusWindow();
      d.snap('snoozed-in-tree');
    },
  },
  // --- remove project ---
  'remove-project-word': {
    async run(d) {
      const inputs = ['delete', 'DELETE', ' Delete ', '', 'delet', 'deleted', 'remove', 'de lete', null, undefined, 0];
      d.snap('words', { results: await Promise.all(inputs.map((value) => d.call('isRemoveProjectWord', value))) });
    },
  },
  'remove-project-confirm': {
    async run(d) {
      const run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Shop <demo>', root: `${HOME}/<shop>` });
      await d.settle();
      d.snap('open');
      await d.input('#ws-remove-word', 'dele');
      d.snap('partial');
      await d.input('#ws-remove-word', ' DELETE ');
      d.snap('typed');
      await d.click('.gg-dialog-primary');
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'remove-project-confirm-no-root-cancel': {
    async run(d) {
      let run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Bare' });
      await d.settle();
      d.snap('open');
      await d.click('.gg-dialog-cancel');
      d.snap('cancelled', { answer: await run.done });
      run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Bare' });
      await d.settle();
      await d.keydown('#ws-remove-word', 'Escape');
      d.snap('escaped', { answer: await run.done });
    },
  },
  'remove-project-enter-submits-only-when-typed': {
    async run(d) {
      const run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Shop', root: HOME });
      await d.settle();
      await d.keydown('#ws-remove-word', 'Enter');
      d.snap('enter-empty');
      await d.input('#ws-remove-word', 'delete');
      await d.keydown('#ws-remove-word', 'Enter');
      d.snap('enter-typed', { answer: await run.done });
    },
  },
  'remove-project-flow': {
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p1';
      d.world.projectsUi.navigationByProject = new Map([
        ['p1', { tab: 'sessions' }],
        ['p2', { tab: 'git' }],
      ]);
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.input('#ws-remove-word', 'delete');
      await d.click('.gg-dialog-primary');
      await run.done;
      d.snap('removed', { selected: d.world.projectsUi.selectedProjectId, navigation: [...d.world.projectsUi.navigationByProject.keys()], placeholder: d.world.placeholder.style.display });
    },
  },
  'remove-project-flow-other-selected': {
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p2';
      d.world.projectsUi.navigationByProject = new Map([
        ['p1', { tab: 'sessions' }],
        ['p2', { tab: 'git' }],
      ]);
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.input('#ws-remove-word', 'delete');
      await d.click('.gg-dialog-primary');
      await run.done;
      d.snap('removed', { selected: d.world.projectsUi.selectedProjectId, navigation: [...d.world.projectsUi.navigationByProject.keys()] });
    },
  },
  'remove-project-flow-cancel': {
    async run(d) {
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.click('.gg-dialog-cancel');
      await run.done;
      d.snap('cancelled');
    },
  },
  'remove-project-flow-error': {
    results: { deleteProject: { error: 'Could not remove.' } },
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p1';
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.input('#ws-remove-word', 'delete');
      await d.click('.gg-dialog-primary');
      await run.done;
      d.snap('error', { selected: d.world.projectsUi.selectedProjectId });
    },
  },
};
