// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useReloadHolds } from '@/app-theme/holds';
import { overviewLayoutKey } from '@/overview/keys';
import { computer } from '@/overview/testing/fake-connection';
import { ITEMS, keepsLayouts, shown } from '@/overview/testing/layouts';
import { hearAlerts, projectOf } from '@/overview/testing/page';
import type { Project } from '@/projects/model';
import { queryClient } from '@/remote/query';
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';
import { askEdit, closeEdit, dropEdit, openEdit, saveAndClose, unsavedEdits, useAskedEdit, useEditPage, useIsUnsaved, useOpenEdit, type OpenEdit } from '../open-edits';

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));

let alerts: ReturnType<typeof hearAlerts>;
let open: OpenEdit | null;
let isUnsaved: boolean;
let roots: ReturnType<typeof createRoot>[];
const project = projectOf();

/** A page with the project's Overview. */
function Page({ of = project, answer = null }: { of?: Project; answer?: OverviewLayoutDto | null }) {
  const now = useOpenEdit(of.id);
  const changed = useIsUnsaved(now);
  useEditPage(of.id);
  useAskedEdit(of, answer);
  useLayoutEffect(() => {
    [open, isUnsaved] = [now, changed];
  });
  return null;
}

const does = (what: () => unknown) =>
  act(async () => {
    await what();
  });
const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
async function show(props: Parameters<typeof Page>[0] = {}, root = createRoot()) {
  if (!roots.includes(root)) roots.push(root);
  await act(async () => {
    root.render(<Page {...props} />);
  });
  return root;
}
const leavePage = (root: ReturnType<typeof createRoot>) =>
  act(async () => {
    root.unmount();
  });
const store = () => {
  if (!open) throw new Error('No edit is open');
  return open.store;
};
const inCache = () => queryClient.getQueryData<OverviewLayoutDto>(overviewLayoutKey('p'));

beforeEach(async () => {
  jest.useFakeTimers({ now: Date.parse('2026-05-04T10:00:00Z') });
  computer.reset();
  alerts = hearAlerts();
  roots = [];
  open = null;
  await show();
});

afterEach(async () => {
  for (const root of roots) await leavePage(root);
  for (const id of ['p', 'q']) dropEdit(id);
  await jest.advanceTimersByTimeAsync(20_000);
  queryClient.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('an edit', () => {
  it('is one for each project, and holds the app from starting again while something is unsaved', async () => {
    await does(() => openEdit(project, shown()));
    const first = open;
    await does(() => openEdit(project, shown([])));
    expect(open).toBe(first);
    expect(isUnsaved).toBe(false);
    expect(useReloadHolds.getState().count).toBe(0);
    await does(() => store().remove('phases'));
    await does(() => store().nudge('plan', 'right'));
    expect(isUnsaved).toBe(true);
    expect(useReloadHolds.getState().count).toBe(1);
    expect(unsavedEdits()).toEqual([first]);
    await does(() => {
      store().undo();
      store().undo();
    });
    expect(isUnsaved).toBe(false);
    expect(useReloadHolds.getState().count).toBe(0);
    await does(() => store().redo());
    await does(() => closeEdit(first as OpenEdit));
    expect(open).toBeNull();
    expect(useReloadHolds.getState().count).toBe(0);
  });

  it('is on screen at once when it is saved, and the common one is read again elsewhere', async () => {
    const kept = keepsLayouts();
    queryClient.setQueryData(overviewLayoutKey('p'), kept.now);
    queryClient.setQueryData(overviewLayoutKey('q'), kept.now);
    await does(() => openEdit(project, kept.now));
    await does(() => store().remove('phases'));
    let isSaved: boolean | undefined;
    await does(async () => {
      isSaved = await saveAndClose(open as OpenEdit);
    });
    expect(isSaved).toBe(true);
    expect(open).toBeNull();
    // The widget of a newer version is saved with the others.
    expect(computer.callsOf('save-overview-layout')).toEqual([[null, { version: 1, items: ITEMS.slice(0, 2) }, 1]]);
    expect(inCache()).toMatchObject({ own: false, common: { revision: 2 }, layout: { items: ITEMS.slice(0, 2) } });
    expect(queryClient.getQueryState(overviewLayoutKey('q'))?.isInvalidated).toBe(true);
  });

  it('closes with nothing written when nothing changed, and leaves what the project shows', async () => {
    keepsLayouts();
    const before = shown();
    queryClient.setQueryData(overviewLayoutKey('p'), shown([], { revision: 9 }));
    await does(() => openEdit(project, before));
    await does(() => saveAndClose(open as OpenEdit));
    expect(open).toBeNull();
    expect(computer.callsOf('save-overview-layout')).toEqual([]);
    expect(inCache()?.common.revision).toBe(9);
  });

  it('goes on with why when it was not saved', async () => {
    keepsLayouts();
    await does(() => openEdit(project, shown()));
    await does(() => store().remove('phases'));
    await does(() => computer.lost());
    let isSaved: boolean | undefined;
    await does(async () => {
      isSaved = await saveAndClose(open as OpenEdit);
    });
    expect(isSaved).toBe(false);
    expect(store().state()).toMatchObject({ isSaving: false, error: 'The computer is not connected' });
    expect(store().isUnsaved).toBe(true);
    await does(() => computer.offers('save-overview-layout'));
    await does(async () => {
      isSaved = await saveAndClose(open as OpenEdit);
    });
    expect(isSaved).toBe(true);
  });

  it('is closed with every other when another computer is in use, and nothing of it is shown there', async () => {
    let answer = (_answer: unknown) => {};
    computer.answers({
      'save-overview-layout': () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    await does(() => openEdit(project, shown()));
    await does(() => openEdit(projectOf({ id: 'q' }), shown()));
    await does(() => store().remove('phases'));
    const saving = saveAndClose(open as OpenEdit);
    await does(() => computer.changes());
    expect(open).toBeNull();
    expect(useReloadHolds.getState().count).toBe(0);
    await does(async () => {
      answer({ ok: true, revision: 2 });
      await saving;
    });
    expect(inCache()).toBeUndefined();
  });
});

describe('a page that goes away', () => {
  it('takes an edit with nothing in it, unless it comes back at once', async () => {
    await does(() => openEdit(project, shown()));
    const first = open;
    // A phone is unfolded: the screens are built again.
    await leavePage(roots[0] as ReturnType<typeof createRoot>);
    await pass(500);
    const root = await show();
    await pass(5000);
    expect(open).toBe(first);
    await leavePage(root);
    await pass(5000);
    await show();
    expect(open).toBeNull();
  });

  it('leaves the edit when another page shows it, or when something in it is unsaved', async () => {
    const second = await show();
    await does(() => openEdit(project, shown()));
    const first = open;
    await leavePage(second);
    await pass(5000);
    await show();
    expect(open).toBe(first);
    await does(() => store().remove('phases'));
    for (const root of roots) await leavePage(root);
    await pass(60_000);
    await show();
    expect(open).toBe(first);
    expect(store().state().edit.items).toHaveLength(2);
  });
});

describe('“Edit overview”', () => {
  it('opens the editor at once where the Overview is, and only of the project it was asked for', async () => {
    await show({ answer: shown() }, roots[0]);
    await does(() => askEdit('q'));
    expect(open).toBeNull();
    await does(() => askEdit('p'));
    expect(open).not.toBeNull();
    await pass(20_000);
    expect(alerts.texts()).toEqual([]);
  });

  it('opens it as soon as the Overview is read, within ten seconds', async () => {
    await does(() => askEdit('p'));
    await pass(9000);
    expect(open).toBeNull();
    await show({ answer: shown() }, roots[0]);
    expect(open).not.toBeNull();
    await pass(20_000);
    expect(alerts.texts()).toEqual([]);
  });

  it('says that it could not after that, and does not open it later', async () => {
    await does(() => askEdit('p'));
    await pass(6000);
    // Asked again: the time starts from there, and the first is not said.
    await does(() => askEdit('p'));
    await pass(5000);
    expect(alerts.texts()).toEqual([]);
    await pass(5000);
    expect(alerts.texts()).toEqual(['Could not open the editor: Check the connection and try again.']);
    await show({ answer: shown() }, roots[0]);
    await pass(20_000);
    expect(open).toBeNull();
    expect(alerts.told).toHaveLength(1);
  });
});
