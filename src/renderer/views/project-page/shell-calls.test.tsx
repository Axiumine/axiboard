// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-calls.ts: the shell's calls to its own functions. Each entry looks its function up in its module when the call is made,
// so each module here is a set of spies that answer with their own name and the arguments they got.
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const modules = vi.hoisted(() => {
  const lists = {
    routing: ['leaveWorking', 'showProjectOverview', 'showRememberedProjectView', 'showProjectTab', 'applySessionStatus', 'ensureWorkingTerminalVisible', 'editingInPage', 'enterWorking', 'syncWorkingHeaderHeight', 'refreshProjectViews'],
    overview: ['renderOverview', 'renderOverviewBody', 'renderPlanMeta'],
    folderGit: ['applyGitStatus', 'folderSettingsText'],
    projectWindow: ['switchProjectWindowTab', 'openProjectTabWindow', 'renderGitCompareWindow', 'renderGitFileWindow', 'renderGitChangesWindow'],
    trackCard: ['cardSessionKey', 'sessionsOfTrack', 'buildCardSessionRow', 'buildTrackCard'],
    reveal: ['showTrackInDrawer', 'trackGroupIndex'],
  };
  const table = (names: string[]) => Object.fromEntries(names.map((name) => [name, vi.fn((...args: unknown[]) => ({ name, args }))]));
  const tables = {
    routing: table(lists.routing),
    overview: table(lists.overview),
    folderGit: table(lists.folderGit),
    projectWindow: table(lists.projectWindow),
    trackCard: table(lists.trackCard),
    reveal: table(lists.reveal),
  };
  return { lists, tables };
});

vi.mock('./routing', () => modules.tables.routing);
vi.mock('./overview-page', () => modules.tables.overview);
vi.mock('./folder-git', () => modules.tables.folderGit);
vi.mock('./project-window', () => modules.tables.projectWindow);
vi.mock('./TrackCard', () => modules.tables.trackCard);
vi.mock('./reveal', () => modules.tables.reveal);

import { own } from './shell-calls';
import { forwardEntries } from '../../../../testing/project-page-forwards';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const entries = forwardEntries(own);

describe('shell-calls', () => {
  test('has one entry for each function of the modules it calls', () => {
    expect(entries.map(([name]) => name).sort((a, b) => a.localeCompare(b))).toEqual(
      Object.values(modules.lists)
        .flat()
        .sort((a, b) => a.localeCompare(b)),
    );
  });

  test.each(entries)('%s goes to the function of its name with the arguments it was given', (name, forward) => {
    expect(forward('first', 2)).toEqual({ name, args: ['first', 2] });
  });

  test('looks the function up when it is called, so a function that is replaced later is the one called', () => {
    const trackCard = must(modules.tables.trackCard);
    const original = must(trackCard.cardSessionKey);
    trackCard.cardSessionKey = vi.fn((...args: unknown[]) => ({ name: 'replaced', args }));
    expect(own.cardSessionKey([])).toEqual({ name: 'replaced', args: [[]] });
    trackCard.cardSessionKey = original;
  });
});
