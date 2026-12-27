// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How composing an Overview ends: Done, with another layout saved meanwhile or a save that fails; Cancel; and every way of
// leaving it, for another tab, another project or because the window closes.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deferred, must, query } from '../../../../../testing/test-dom';
import { button, compose, key, layoutOf, main, newProject, page, pass, places, press, said, says, setUp, show, slot, tearDown } from '../../../../../testing/overview-grid-kit';
import type { Placed } from '../../../../../shared/src/overview/types';
import type { SaveOverviewLayoutAnswer } from '../../../../../shared/src/remote/dto-overview';
import type { PProject } from '../../projects/types';
import { afterOverview, installOverviewLeaving, isOverviewUnsaved, leaveOverview } from './leave';
import { closeUnchanged, dropEdit, isComposed } from './open-edits';

const ITEMS: readonly Placed[] = [
  { id: 'needs', x: 0, y: 0, w: 6, h: 4 },
  { id: 'todos', x: 6, y: 0, w: 6, h: 4 },
];
const AFTER: readonly Placed[] = [{ id: 'needs', x: 0, y: 0, w: 6, h: 4 }];
/** What somebody else saved meanwhile. */
const THEIRS: readonly Placed[] = [{ id: 'plan', x: 0, y: 0, w: 4, h: 3 }];
const COMMON = 'The Overview of all projects';

const alerts = vi.fn<(message?: unknown) => void>();

beforeEach(() => {
  setUp();
  alerts.mockReset();
  vi.stubGlobal('alert', alerts);
});
afterEach(tearDown);

const editor = (): HTMLElement | null => screen.queryByRole('region', { name: 'Edit overview' });
const conflict = (): HTMLElement | null => screen.queryByRole('alertdialog');
const cards = (): string[] => [...document.querySelectorAll('.ov-w-grid [data-widget]')].map((one) => one.getAttribute('data-widget') ?? '');

/** An Overview being composed, from which the todos were taken away. */
async function changed(project: PProject = newProject(), more: Parameters<typeof layoutOf>[1] = {}): Promise<{ project: PProject; unmount: () => void }> {
  const made = await compose(layoutOf(ITEMS, more), project);
  slot('todos').focus();
  key('Delete');
  return made;
}

describe('Done', () => {
  test('saves what was composed, once however often it is pressed, and shows it at once', async () => {
    const answer = deferred<SaveOverviewLayoutAnswer>();
    main.saveOverviewLayout.mockReturnValue(answer.promise);
    await changed();
    button('Done').focus();
    fireEvent.click(button('Done'));
    expect(button('Saving…')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Saving…')).toHaveAttribute('aria-busy', 'true');
    expect(button('Saving…')).toHaveFocus();
    fireEvent.click(button('Saving…'));
    // Meanwhile what is saved stays as it is.
    slot('needs').focus();
    key('Delete');
    expect(button('Undo')).toHaveAttribute('aria-disabled', 'true');
    expect(places()).toEqual({ needs: '0,0 6x4' });

    main.getOverviewLayout.mockReturnValue(new Promise(() => undefined));
    answer.resolve({ ok: true, revision: 8 });
    await pass();
    expect(main.saveOverviewLayout.mock.calls).toEqual([[null, { version: 1, items: AFTER }, 7]]);
    expect(editor()).toBeNull();
    expect(cards()).toEqual(['needs']);
  });

  test('with nothing changed writes nothing', async () => {
    await compose(layoutOf(ITEMS));
    await press('Done');
    expect(editor()).toBeNull();
    expect(main.saveOverviewLayout).not.toHaveBeenCalled();
    expect(cards()).toEqual(['needs', 'todos']);
  });

  test('that cannot save says why, and the edit goes on until it can', async () => {
    main.saveOverviewLayout.mockRejectedValueOnce(new Error('The database is locked'));
    await changed();
    await press('Done');
    expect(screen.getByRole('alert')).toHaveTextContent('It could not be saved: The database is locked');
    expect(places()).toEqual({ needs: '0,0 6x4' });
    await press('Done');
    expect(editor()).toBeNull();
    expect(cards()).toEqual(['needs']);
  });
});

describe('another layout was saved meanwhile', () => {
  /** Done is pressed with the todos taken away, and finds the plan in their place. */
  async function found(): Promise<void> {
    await changed();
    const now = layoutOf(THEIRS);
    main.getOverviewLayout.mockResolvedValue({ ...now, common: { ...now.common, revision: 9 } });
    says.layoutChanged(null);
    await pass();
    // What is being composed does not move under the user.
    expect(places()).toEqual({ needs: '0,0 6x4' });
    main.saveOverviewLayout.mockResolvedValueOnce({ stale: true, layout: now.layout, revision: 9 });
    button('Done').focus();
    await press('Done');
  }

  test('it is asked which one stays, and nothing is chosen by a second Enter', async () => {
    await found();
    expect(conflict()).toHaveAccessibleName('This overview was changed on another device.');
    expect(conflict()).toHaveAccessibleDescription('The new one takes the place of what you composed, and Undo brings yours back. Yours replaces the new one.');
    expect(conflict()).toHaveFocus();
    expect(
      within(must(conflict()))
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Load the new one', 'Keep mine']);
  });

  test('the new one takes the place of what was composed, which an undo brings back', async () => {
    await found();
    await press('Load the new one');
    expect(conflict()).toBeNull();
    expect(places()).toEqual({ plan: '0,0 4x3' });
    expect(said()).toBe('The new Overview is here');
    expect(button('Done')).toHaveFocus();
    expect(isOverviewUnsaved()).toBe(false);
    await press('Undo');
    expect(places()).toEqual({ needs: '0,0 6x4' });
    expect(said()).toBe('Undone: The Overview changed on another device');
  });

  test('mine is saved over the new one', async () => {
    await found();
    await press('Keep mine');
    expect(main.saveOverviewLayout.mock.lastCall).toEqual([null, { version: 1, items: AFTER }, 9]);
    expect(editor()).toBeNull();
    expect(cards()).toEqual(['needs']);
  });

  test('Escape goes back to the edit without choosing', async () => {
    await found();
    key('Enter');
    expect(conflict()).not.toBeNull();
    key('Escape');
    await pass();
    expect(conflict()).toBeNull();
    expect(button('Done')).toHaveFocus();
    expect(places()).toEqual({ needs: '0,0 6x4' });
    expect(main.saveOverviewLayout).toHaveBeenCalledTimes(1);
  });
});

describe('Cancel', () => {
  test('asks when something changed, and writes nothing', async () => {
    main.confirmUnsavedChanges.mockResolvedValueOnce('cancel');
    await changed();
    await press('Cancel');
    expect(main.confirmUnsavedChanges.mock.calls).toEqual([['the Overview of all projects']]);
    expect(places()).toEqual({ needs: '0,0 6x4' });

    main.confirmUnsavedChanges.mockResolvedValueOnce('discard');
    await press('Cancel');
    expect(editor()).toBeNull();
    expect(main.saveOverviewLayout).not.toHaveBeenCalled();
    expect(cards()).toEqual(['needs', 'todos']);
  });

  test('can save instead, and pressed twice it asks once', async () => {
    const choice = deferred<unknown>();
    main.confirmUnsavedChanges.mockReturnValue(choice.promise);
    const { project } = await changed(newProject(), { own: ITEMS });
    fireEvent.click(button('Cancel'));
    fireEvent.click(button('Cancel'));
    choice.resolve('save');
    await pass();
    expect(main.confirmUnsavedChanges.mock.calls).toEqual([['the Overview of Shop']]);
    expect(main.saveOverviewLayout.mock.calls).toEqual([[project.id, { version: 1, items: AFTER }, 3]]);
    expect(editor()).toBeNull();
    expect(cards()).toEqual(['needs']);
  });

  test('while it is saved waits for the save, and asks nothing', async () => {
    const answer = deferred<SaveOverviewLayoutAnswer>();
    main.saveOverviewLayout.mockReturnValue(answer.promise);
    await changed();
    fireEvent.click(button('Done'));
    await press('Cancel');
    expect(editor()).not.toBeNull();
    answer.resolve({ ok: true, revision: 8 });
    await pass();
    expect(editor()).toBeNull();
    expect(main.confirmUnsavedChanges).not.toHaveBeenCalled();
  });
});

describe('leaving it for another place', () => {
  const go = vi.fn<() => void>();
  beforeEach(() => {
    go.mockReset();
  });

  test('with nothing changed, or with no edit in sight, is done at once', async () => {
    afterOverview(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(await leaveOverview()).toBe(true);
    const { project } = await compose(layoutOf(ITEMS));
    afterOverview(go);
    expect(go).toHaveBeenCalledTimes(2);
    expect(await leaveOverview()).toBe(true);
    // The page that goes away takes the edit with it.
    closeUnchanged();
    expect(isComposed(project.id)).toBe(false);
  });

  test.each([
    ['discard', true],
    ['save', true],
    ['cancel', false],
    [undefined, false],
  ])('asks once something changed: %s', async (choice, leaves) => {
    main.confirmUnsavedChanges.mockResolvedValue(choice);
    const { project } = await changed();
    expect(isOverviewUnsaved()).toBe(true);
    afterOverview(go);
    expect(go).not.toHaveBeenCalled();
    await pass();
    expect(main.confirmUnsavedChanges).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(leaves ? 1 : 0);
    expect(isComposed(project.id)).toBe(!leaves);
    expect(main.saveOverviewLayout).toHaveBeenCalledTimes(choice === 'save' ? 1 : 0);
  });

  test('to where it is asks nothing, and to another tab or project does', async () => {
    main.confirmUnsavedChanges.mockResolvedValue('cancel');
    const { project } = await changed();
    afterOverview(go, { projectId: project.id, tab: undefined });
    afterOverview(go, { projectId: project.id, tab: 'overview' });
    expect(go).toHaveBeenCalledTimes(2);
    afterOverview(go, { projectId: project.id, tab: 'git' });
    await pass();
    afterOverview(go, { projectId: 'another project', tab: undefined });
    await pass();
    expect(go).toHaveBeenCalledTimes(2);
    expect(main.confirmUnsavedChanges).toHaveBeenCalledTimes(2);
  });

  test('a save that fails stays there, where the user reads why', async () => {
    main.confirmUnsavedChanges.mockResolvedValue('save');
    main.saveOverviewLayout.mockResolvedValue({ error: 'The database is locked' });
    await changed();
    afterOverview(go);
    await pass();
    expect(go).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('It could not be saved: The database is locked');
    expect(alerts).not.toHaveBeenCalled();
  });

  test('a question that fails leaves nothing, and says why', async () => {
    main.confirmUnsavedChanges.mockRejectedValue(new Error('No window to ask in'));
    await changed();
    expect(await act(() => leaveOverview())).toBe(false);
    expect(alerts.mock.calls).toEqual([['No window to ask in']]);
    expect(editor()).not.toBeNull();
  });

  test('an edit that something else covers is left alone', async () => {
    const { project } = await changed();
    page.isCovered = true;
    expect(isOverviewUnsaved()).toBe(false);
    afterOverview(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(main.confirmUnsavedChanges).not.toHaveBeenCalled();
    expect(isComposed(project.id)).toBe(true);
  });

  test('a page drawn away and back finds what was composed, and is not asked which projects it is for again', async () => {
    const { project, unmount } = await changed();
    unmount();
    closeUnchanged();
    expect(isOverviewUnsaved()).toBe(false);
    await show(project);
    expect(places()).toEqual({ needs: '0,0 6x4' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isOverviewUnsaved()).toBe(true);
  });

  test('one page of the same edit that comes before the other goes keeps it in sight', async () => {
    const { project, unmount } = await changed();
    await show(project);
    unmount();
    expect(isOverviewUnsaved()).toBe(true);
  });

  test('what is being saved is not closed with its page', async () => {
    const answer = deferred<SaveOverviewLayoutAnswer>();
    main.saveOverviewLayout.mockReturnValue(answer.promise);
    const project = newProject();
    await compose(layoutOf(ITEMS, { own: ITEMS }), project);
    await press('Only this project');
    fireEvent.click(screen.getByRole('radio', { name: /^All projects/ }));
    await press('Continue');
    fireEvent.click(button('Done'));
    await pass();
    closeUnchanged();
    expect(isComposed(project.id)).toBe(true);
    answer.resolve({ ok: true, revision: 8 });
    await pass();
    expect(main.resetOverviewLayout.mock.calls).toEqual([[project.id]]);
    expect(isComposed(project.id)).toBe(false);
  });

  test('a project that is deleted takes its edit with it, and asks nothing', async () => {
    const { project } = await changed();
    dropEdit('another project');
    expect(isComposed(project.id)).toBe(true);
    act(() => {
      dropEdit(project.id);
    });
    expect(isComposed(project.id)).toBe(false);
    expect(main.confirmUnsavedChanges).not.toHaveBeenCalled();
  });
});

describe('the window closes', () => {
  const answers = (): unknown[] => main.answerOverviewClose.mock.calls.map(([answer]) => answer);
  /** Whether the page, loaded again, would lose nothing. */
  const canReload = (): boolean => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  test('the main process knows while there is something to lose, and the page is held', async () => {
    await compose(layoutOf(ITEMS));
    expect(main.setOverviewUnsaved).not.toHaveBeenCalled();
    expect(canReload()).toBe(true);
    slot('todos').focus();
    key('Delete');
    slot('needs').focus();
    key('Delete');
    expect(main.setOverviewUnsaved.mock.calls).toEqual([[true]]);
    expect(canReload()).toBe(false);
    await press('Undo');
    await press('Undo');
    expect(main.setOverviewUnsaved.mock.calls).toEqual([[true], [false]]);
    expect(canReload()).toBe(true);
  });

  test('it hears at once that the user is asked, and then that the page can go', async () => {
    installOverviewLeaving();
    says.closing();
    await pass();
    expect(answers()).toEqual(['asking', true]);

    main.answerOverviewClose.mockClear();
    main.confirmUnsavedChanges.mockResolvedValue('discard');
    const first = await changed();
    first.unmount();
    const second = await changed(newProject(), { own: ITEMS });
    says.closing();
    expect(answers()).toEqual(['asking']);
    await pass();
    expect(answers()).toEqual(['asking', true]);
    // Of each that was composed, in sight or not.
    expect(main.confirmUnsavedChanges.mock.calls).toEqual([['the Overview of all projects'], ['the Overview of Shop']]);
    expect(isComposed(first.project.id) || isComposed(second.project.id)).toBe(false);
  });

  test('one saved with its page away changes nothing of the page in front', async () => {
    installOverviewLeaving();
    main.confirmUnsavedChanges.mockResolvedValue('save');
    const { unmount } = await changed();
    unmount();
    const { project } = await compose(layoutOf(THEIRS, { own: THEIRS }));
    says.closing();
    await pass();
    expect(answers()).toEqual(['asking', true]);
    expect(isComposed(project.id)).toBe(true);
    expect(places()).toEqual({ plan: '0,0 4x3' });
  });

  test('one that the user keeps keeps the window, and the others are not asked about', async () => {
    installOverviewLeaving();
    main.confirmUnsavedChanges.mockResolvedValue('cancel');
    const first = await changed();
    first.unmount();
    await changed();
    says.closing();
    await pass();
    expect(answers()).toEqual(['asking', false]);
    expect(main.confirmUnsavedChanges).toHaveBeenCalledTimes(1);
  });

  test.each<[string, SaveOverviewLayoutAnswer, string]>([
    ['it failed', { error: 'The database is locked' }, `${COMMON} is not saved.\nThe database is locked`],
    ['another one was saved meanwhile', { stale: true, layout: { version: 1, items: [...THEIRS] }, revision: 9 }, `${COMMON} is not saved.\nThis overview was changed on another device.`],
  ])('one out of sight that could not be saved is told: %s', async (_why, answer, words) => {
    installOverviewLeaving();
    main.confirmUnsavedChanges.mockResolvedValue('save');
    main.saveOverviewLayout.mockResolvedValue(answer);
    const { unmount } = await changed();
    unmount();
    main.getOverviewLayout.mockResolvedValue(layoutOf(THEIRS));
    says.closing();
    await pass();
    expect(answers()).toEqual(['asking', false]);
    expect(alerts.mock.calls).toEqual([[words]]);
  });

  test('a page without the preload asks nothing', () => {
    Reflect.deleteProperty(window, 'api');
    expect(() => {
      installOverviewLeaving();
    }).not.toThrow();
  });
});

test('an edit that is over is not closed again, nor is the one that took its place', async () => {
  const project = newProject();
  main.confirmUnsavedChanges.mockResolvedValue('discard');
  await changed(project);
  const cancel = button('Cancel');
  await press(cancel);
  await press('Edit overview');
  await press('Continue');
  fireEvent.click(cancel);
  await pass();
  expect(isComposed(project.id)).toBe(true);
  expect(query(document, '.ov-e-editor')).toBeVisible();
});
