// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';
import { createRoot } from 'test-renderer';

import { ScreenShown } from '@/layout/shown';
import { lastTouched, noteTouch } from '@/layout/touched';
import { computer } from '@/overview/testing/fake-connection';
import { ITEMS, keepsLayouts, shown } from '@/overview/testing/layouts';
import { hearAlerts, projectOf } from '@/overview/testing/page';
import { afterOverview, askWhichStays, cancelEdit, leaveEdit, leaveOverviews, setInSight } from '../leave';
import { dropEdit, openEdit, unsavedEdits, useOpenEdit, type OpenEdit } from '../open-edits';
import { useEditHold } from '../useEditHold';

type Prevented = { isOn: boolean; onBack: (event: { repeat: () => void }) => void };
let mockPrevented: Prevented;
const mockGo = jest.fn<(name: string, where: unknown) => void>();

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('expo-router', () => ({
  router: Object.fromEntries(['push', 'navigate', 'replace', 'dismissTo'].map((name) => [name, (where: unknown) => mockGo(name, where)])),
  useIsFocused: () => true,
  usePreventRemove: (isOn: boolean, onBack: Prevented['onBack']) => {
    mockPrevented = { isOn, onBack };
  },
}));

let alerts: ReturnType<typeof hearAlerts>;
let kept: ReturnType<typeof keepsLayouts>;
let leaveSight: (() => void)[];

/** The edit of a project, with a widget taken away. */
function compose(id = 'p', { isUnsaved = true, name = 'Shop' } = {}): OpenEdit {
  let open: OpenEdit | null = null;
  function Find() {
    open = useOpenEdit(id);
    return null;
  }
  openEdit(projectOf({ id, name }), kept.now);
  const root = createRoot();
  act(() => {
    root.render(<Find />);
  });
  act(() => {
    root.unmount();
  });
  if (!open) throw new Error('No edit is open');
  const found: OpenEdit = open;
  if (isUnsaved) found.store.remove('phases');
  return found;
}
const seen = (open: OpenEdit) => {
  leaveSight.push(setInSight(open));
};
const isOpen = (id = 'p') => {
  const left = unsavedEdits().some(({ project }) => project.id === id);
  return left;
};
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(10);
  });

const QUESTION = "Do you want to save the changes you made to the Overview of all projects?: Your changes will be lost if you don't save them.";

beforeEach(() => {
  jest.useFakeTimers();
  computer.reset();
  kept = keepsLayouts();
  alerts = hearAlerts();
  leaveSight = [];
  mockGo.mockReset();
});

afterEach(() => {
  for (const leave of leaveSight) leave();
  for (const id of ['p', 'q']) dropEdit(id);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the question before an unsaved Overview is left', () => {
  it('is not asked when nothing is lost', async () => {
    expect(await leaveEdit(compose('p', { isUnsaved: false }))).toBe(true);
    expect(await leaveOverviews()).toBe(true);
    expect(alerts.told).toEqual([]);
  });

  it('has the three answers of the desktop, and Back is Cancel', async () => {
    const open = compose();
    for (const close of [() => alerts.press('Cancel'), () => alerts.dismiss()]) {
      const answer = leaveEdit(open);
      expect(alerts.texts().at(-1)).toBe(QUESTION);
      expect(alerts.buttons()).toEqual(["Don't save", 'Cancel', 'Save']);
      close();
      expect(await answer).toBe(false);
      expect(isOpen()).toBe(true);
    }
    const saved = leaveEdit(open);
    alerts.press('Save');
    expect(await saved).toBe(true);
    expect(isOpen()).toBe(false);
    expect(kept.now.common.layout.items).toEqual(ITEMS.slice(0, 2));

    const again = compose();
    const left = leaveEdit(again);
    alerts.press("Don't save");
    expect(await left).toBe(true);
    expect(isOpen()).toBe(false);
    expect(kept.saves).toBe(1);
  });

  it('names the project when it is only for that', async () => {
    const open = compose();
    open.store.setScope('project');
    void leaveEdit(open);
    expect(alerts.told.at(-1)?.title).toBe('Do you want to save the changes you made to the Overview of Shop?');
    alerts.press('Cancel');
    await settle();
  });

  it('is one question however many ask', async () => {
    const open = compose();
    const answers = Promise.all([leaveEdit(open), leaveEdit(open), leaveOverviews()]);
    expect(alerts.told).toHaveLength(1);
    alerts.press("Don't save");
    expect(await answers).toEqual([true, true, true]);
  });

  it('goes through every edit, and stops at the one that stays', async () => {
    compose('p');
    compose('q');
    const answer = leaveOverviews();
    alerts.press("Don't save");
    await settle();
    expect(alerts.told).toHaveLength(2);
    alerts.press('Cancel');
    expect(await answer).toBe(false);
    expect([isOpen('p'), isOpen('q')]).toEqual([false, true]);
  });

  it('stays when it could not be saved, and says why where the editor is not in sight', async () => {
    const open = compose();
    computer.lost();
    const answer = leaveEdit(open);
    alerts.press('Save');
    expect(await answer).toBe(false);
    expect(alerts.texts().at(-1)).toBe('The Overview of all projects is not saved: The computer is not connected');
    seen(open);
    const inSight = leaveEdit(open);
    alerts.press('Save');
    expect(await inSight).toBe(false);
    // The editor says it.
    expect(alerts.told).toHaveLength(3);
    expect(open.store.state().error).toBe('The computer is not connected');
    computer.offers();
    kept.now = shown([], { revision: 8 });
    leaveSight.pop()?.();
    const stale = leaveEdit(open);
    alerts.press('Save');
    expect(await stale).toBe(false);
    expect(alerts.texts().at(-1)).toBe('The Overview of all projects is not saved: This overview was changed on another device.');
  });

  it('is not asked while it is being saved: the save says how it ends', async () => {
    let answer = (_answer: unknown) => {};
    computer.answers({
      'save-overview-layout': () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    const open = compose();
    void open.store.save();
    const left = leaveEdit(open);
    await settle();
    expect(alerts.told).toEqual([]);
    answer({ ok: true, revision: 2 });
    expect(await left).toBe(true);
  });

  it('is asked by Cancel only when something changed', async () => {
    cancelEdit(compose('p', { isUnsaved: false }));
    await settle();
    expect(alerts.told).toEqual([]);
    compose();
    cancelEdit(compose());
    alerts.press("Don't save");
    await settle();
    expect(isOpen()).toBe(false);
  });
});

describe('an Overview that was changed on another device meanwhile', () => {
  async function conflict(): Promise<OpenEdit> {
    const open = compose();
    kept.now = shown(ITEMS.slice(0, 1), { revision: 5 });
    await open.store.save();
    askWhichStays(open);
    // Drawn again: it was asked already.
    askWhichStays(open);
    return open;
  }

  it('is a question, asked once: the new one takes the place, and an undo brings back what was composed', async () => {
    const { store } = await conflict();
    expect(alerts.told).toHaveLength(1);
    expect(alerts.told[0]?.title).toBe('This overview was changed on another device.');
    expect(alerts.buttons()).toEqual(['Cancel', 'Load the new one', 'Keep mine']);
    alerts.press('Load the new one');
    expect(store.state().edit.items).toEqual(ITEMS.slice(0, 1));
    expect(store.isUnsaved).toBe(false);
    store.undo();
    expect(store.state().edit.items).toEqual(ITEMS.slice(0, 2));
    expect(await store.save()).toMatchObject({ common: { revision: 6 } });
  });

  it('is written over by “Keep mine”, which closes the editor', async () => {
    await conflict();
    alerts.press('Keep mine');
    await settle();
    expect(isOpen()).toBe(false);
    expect(kept.now.common).toMatchObject({ revision: 6, layout: { items: ITEMS.slice(0, 2) } });
  });

  it('leaves the edit as it was with Cancel or Back, and is asked again at the next save', async () => {
    const { store } = await conflict();
    alerts.dismiss();
    expect(store.state()).toMatchObject({ found: null, isSaving: false });
    expect(store.isUnsaved).toBe(true);
    // Found again, it is a new answer of the computer.
    kept.now = shown(ITEMS.slice(0, 1), { revision: 5 });
    await store.save();
    expect(store.state().found).not.toBeNull();
  });
});

describe('going elsewhere from the project', () => {
  it('is at once with nothing unsaved in sight', () => {
    const go = jest.fn();
    compose('q');
    afterOverview('p', go);
    seen(compose('p', { isUnsaved: false }));
    afterOverview('p', go);
    // Not in sight: it waits there for the user.
    compose('p');
    afterOverview('q', go);
    expect(go).toHaveBeenCalledTimes(3);
    expect(alerts.told).toEqual([]);
  });

  it('is after the answer, with the touch of then, and never when the user stays', async () => {
    const go = jest.fn(() => {
      expect(lastTouched()).toBe('left');
    });
    seen(compose());
    noteTouch('left');
    afterOverview('p', go);
    alerts.press('Cancel');
    await settle();
    expect(go).not.toHaveBeenCalled();
    noteTouch('left');
    afterOverview('p', go);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(lastTouched()).toBeNull();
    alerts.press("Don't save");
    await settle();
    expect(go).toHaveBeenCalledTimes(1);
  });
});

describe('the page of a project with an unsaved Overview', () => {
  let root: ReturnType<typeof createRoot>;

  function Page({ isOverview }: { isOverview: boolean }) {
    useEditHold('p', isOverview);
    return null;
  }
  const show = (isOverview = true, isShown = true) =>
    act(async () => {
      root.render(
        <ScreenShown.Provider value={isShown}>
          <Page isOverview={isOverview} />
        </ScreenShown.Provider>,
      );
    });
  beforeEach(() => {
    root = createRoot();
  });
  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
  });

  it('asks before Back, and goes back once the user said so', async () => {
    const repeat = jest.fn();
    await show();
    expect(mockPrevented.isOn).toBe(false);
    const open = compose('p', { isUnsaved: false });
    await act(async () => {
      open.store.remove('phases');
    });
    expect(mockPrevented.isOn).toBe(true);
    await act(async () => {
      mockPrevented.onBack({ repeat });
      alerts.press('Cancel');
    });
    expect(repeat).not.toHaveBeenCalled();
    await act(async () => {
      mockPrevented.onBack({ repeat });
      alerts.press('Save');
    });
    await settle();
    expect(repeat).toHaveBeenCalledTimes(1);
    expect(mockPrevented.isOn).toBe(false);
  });

  it('asks before whatever opens another screen, and gives the router back', async () => {
    const own = { ...router };
    const open = compose();
    seen(open);
    await show();
    for (const name of ['push', 'navigate', 'replace', 'dismissTo'] as const) {
      router[name]('/settings');
      expect(mockGo).not.toHaveBeenCalled();
      alerts.press('Cancel');
      await settle();
    }
    router.push('/settings');
    alerts.press("Don't save");
    await settle();
    expect(mockGo.mock.calls).toEqual([['push', '/settings']]);
    expect({ ...router }).toEqual(own);
  });

  it('holds nothing where the Overview is not in sight', async () => {
    const own = { ...router };
    compose();
    await show(false);
    expect({ ...router }).toEqual(own);
    await show(true, false);
    expect({ ...router }).toEqual(own);
    await show();
    expect({ ...router }).not.toEqual(own);
    await act(async () => {
      root.unmount();
    });
    expect({ ...router }).toEqual(own);
  });
});
