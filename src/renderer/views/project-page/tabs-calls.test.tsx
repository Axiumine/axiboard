// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tabs-calls.ts: the second half's calls to its own functions. Each entry looks its function up in its module when the call is
// made, so each module here is a set of spies that answer with their own name and the arguments they got.
import { describe, expect, test, vi } from 'vitest';

const modules = vi.hoisted(() => {
  const lists = {
    files: ['fileKey', 'fileContent', 'loadProjectFiles', 'toggleFileLine', 'appendTodo', 'planKindFor', 'openProjectFileInEditor'],
    planModel: ['planState', 'loadProjectPlan', 'linksFor', 'linkedSessions', 'phasePrompt', 'todoPrompt', 'planSignature'],
    planTab: ['renderPlanBody', 'renderTodosBody', 'reloadPlanAndRender'],
    inline: ['editItemInline'],
    startMenu: ['startItemRows', 'showStartItemMenu'],
    recent: ['loadRecentFiles', 'recentFilesHtml'],
    sideCards: ['renderSideCards'],
    settings: ['saveProjectIcon', 'chooseProjectIcon', 'flashSaved', 'showSavedFlash', 'shortPathLabel'],
    movePopover: ['closeProjectPopover'],
  };
  const table = (names: string[]) => Object.fromEntries(names.map(name => [name, vi.fn((...args: unknown[]) => ({ name, args }))]));
  const tables = {
    files: table(lists.files),
    planModel: table(lists.planModel),
    planTab: table(lists.planTab),
    inline: table(lists.inline),
    startMenu: table(lists.startMenu),
    recent: table(lists.recent),
    sideCards: table(lists.sideCards),
    settings: table(lists.settings),
    movePopover: table(lists.movePopover),
  };
  return { lists, tables };
});

vi.mock('./project-files', () => modules.tables.files);
vi.mock('./plan-model', () => modules.tables.planModel);
vi.mock('./plan-tab', () => modules.tables.planTab);
vi.mock('./InlineEdit', () => modules.tables.inline);
vi.mock('./start-menu', () => modules.tables.startMenu);
vi.mock('./recent-files', () => modules.tables.recent);
vi.mock('./side-cards', () => modules.tables.sideCards);
vi.mock('./settings', () => modules.tables.settings);
vi.mock('./move-popover', () => modules.tables.movePopover);

import { own } from './tabs-calls';
import { forwardEntries } from '../../../../testing/project-page-forwards';

const entries = forwardEntries(own);

describe('tabs-calls', () => {
  test('has one entry for each function of the modules it calls', () => {
    expect(entries.map(([name]) => name).sort((a, b) => a.localeCompare(b))).toEqual(Object.values(modules.lists).flat().sort((a, b) => a.localeCompare(b)));
  });

  test.each(entries)('%s goes to the function of its name with the arguments it was given', (name, forward) => {
    expect(forward('first', 2)).toEqual({ name, args: ['first', 2] });
  });
});
