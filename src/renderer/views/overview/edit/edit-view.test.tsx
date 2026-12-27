// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor of an Overview around its grid: the question which projects it is for, the way back to the common one, the
// compositions to start from, the catalogue, and the room each has for the width of the page.
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { must, query, queryOf } from '../../../../../testing/test-dom';
import { button, compose, drag, key, layoutOf, main, newProject, page, pass, places, press, resize, said, scrolledTo, setUp, show, slot, tearDown } from '../../../../../testing/overview-grid-kit';
import { WIDGET_IDS } from '../../../../../shared/src/overview/catalog';
import type { Placed } from '../../../../../shared/src/overview/types';
import type { OverviewLayoutDto } from '../../../../../shared/src/remote/dto-overview';

const ITEMS: readonly Placed[] = [
  { id: 'needs', x: 0, y: 0, w: 6, h: 4 },
  { id: 'todos', x: 6, y: 0, w: 6, h: 4 },
];
const OWN: readonly Placed[] = [{ id: 'plan', x: 0, y: 0, w: 4, h: 3 }];

beforeEach(setUp);
afterEach(tearDown);

const editor = (): HTMLElement | null => screen.queryByRole('region', { name: 'Edit overview' });
const dialog = (): HTMLElement | null => screen.queryByRole('dialog');
const radio = (name: string | RegExp): HTMLElement => screen.getByRole('radio', { name });
const savedFor = (): unknown => main.saveOverviewLayout.mock.calls.at(-1)?.[0];

/** Presses “Edit overview” and stops at its question. */
async function start(answer: OverviewLayoutDto): Promise<void> {
  await show(newProject(), answer);
  await press('Edit overview');
}

describe('which projects it is for', () => {
  test('a project without its own composes the one of all of them', async () => {
    await start(layoutOf(ITEMS));
    expect(within(must(dialog())).getByRole('heading')).toHaveTextContent('Edit overview');
    expect(radio(/^All projects/)).toBeChecked();
    expect(radio(/^All projects/)).toHaveFocus();
    expect(dialog()).toHaveTextContent('Every project without an Overview of its own shows it.');
    expect(dialog()).toHaveTextContent('Shop gets its own Overview, and no longer follows the common one.');
    expect(screen.queryByRole('button', { name: 'Use the common overview' })).toBeNull();
    await press('Continue');
    expect(dialog()).toBeNull();
    expect(button('All projects')).toBeVisible();
    // One starts by looking for a widget.
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  test('a project with its own composes that one', async () => {
    await start(layoutOf(ITEMS, { own: OWN }));
    expect(radio(/^Only this project/)).toBeChecked();
    expect(dialog()).toHaveTextContent('Shop keeps its own Overview.');
    expect(dialog()).toHaveTextContent('The common Overview becomes this one, and Shop follows it again.');
    await press('Continue');
    expect(button('Only this project')).toBeVisible();
    expect(places()).toEqual({ plan: '0,0 4x3' });
  });

  test('Cancel, or Escape, at the start leaves the Overview as it was', async () => {
    await start(layoutOf(ITEMS));
    await press(within(must(dialog())).getByRole('button', { name: 'Cancel' }));
    expect(editor()).toBeNull();
    await press('Edit overview');
    key('Escape');
    await pass();
    expect(editor()).toBeNull();
    expect(button('Edit overview')).toHaveFocus();
    expect(main.confirmUnsavedChanges).not.toHaveBeenCalled();
  });

  test('it can be changed from the bar, and the focus goes back there; to change it alone is worth a save', async () => {
    await compose(layoutOf(ITEMS));
    button('All projects').focus();
    await press('All projects');
    fireEvent.click(radio(/^Only this project/));
    key('Enter');
    await pass();
    expect(dialog()).toBeNull();
    expect(button('Only this project')).toHaveFocus();

    await press('Only this project');
    fireEvent.click(radio(/^All projects/));
    key('Escape');
    await pass();
    // Not chosen: it is still the last one, and the edit goes on.
    expect(button('Only this project')).toHaveFocus();
    await press('Done');
    expect(savedFor()).toMatch(/^p\d+$/);
  });

  test.each<[string, Parameters<typeof layoutOf>[1] & object, string]>([
    ['of all projects', { common: { layout: { version: 1, items: [...ITEMS] }, revision: 7, unreadable: true } }, 'The Overview saved for all projects could not be read'],
    ['of the project', { own: OWN, unreadable: true }, 'The Overview saved for this project could not be read'],
  ])('one saved that cannot be read is replaced only after it is said: that %s', async (_which, more, words) => {
    await start(layoutOf(ITEMS, more));
    expect(screen.getByRole('alert')).toHaveTextContent(words);
    // The other choice replaces nothing.
    fireEvent.click(radio('own' in more ? /^All projects/ : /^Only this project/));
    expect(within(must(dialog())).queryByText(/could not be read/)).toBeNull();
  });
});

describe('back to the common Overview', () => {
  const useCommon = (): HTMLElement => button('Use the common overview');

  test('is asked twice, and shows the common one at once', async () => {
    await start(layoutOf(ITEMS, { own: OWN }));
    expect(dialog()).toHaveTextContent('Removes the Overview of Shop.');
    await press(useCommon());
    expect(dialog()).toHaveTextContent('Shop will show the common Overview. Its own is removed, with what you changed in it now. This cannot be undone.');
    await press(within(must(dialog())).getByRole('button', { name: 'Cancel' }));
    expect(main.resetOverviewLayout).not.toHaveBeenCalled();
    expect(radio(/^Only this project/)).toBeChecked();

    // With the keys: Enter is that button's, and not the one of the dialog.
    useCommon().focus();
    key('Enter');
    await pass();
    expect(dialog()).toHaveTextContent('This cannot be undone.');
    main.getOverviewLayout.mockReturnValue(new Promise(() => undefined));
    await press('Continue');
    expect(main.resetOverviewLayout).toHaveBeenCalledTimes(1);
    expect(editor()).toBeNull();
    expect([...document.querySelectorAll('[data-widget]')].map((one) => one.getAttribute('data-widget'))).toEqual(['needs', 'todos']);
  });

  test('when it cannot be done, says why, and the project keeps its own', async () => {
    main.resetOverviewLayout.mockRejectedValue(new Error('The database is locked'));
    await start(layoutOf(ITEMS, { own: OWN }));
    await press(useCommon());
    await press('Continue');
    expect(within(must(dialog())).getByRole('heading')).toHaveTextContent('The project keeps its own Overview');
    expect(dialog()).toHaveTextContent('The database is locked');
    await press('OK');
    expect(radio(/^Only this project/)).toBeChecked();
  });
});

describe('start from', () => {
  beforeEach(async () => {
    await compose(layoutOf(ITEMS));
  });

  test('puts a composition in place of what is there, as one step', async () => {
    await press('Suggested');
    expect(Object.keys(places())).toHaveLength(18);
    expect(said()).toBe('The suggested Overview, 18 widgets');
    await press('Classic');
    expect(places()['tracks']).toBe('0,0 8x10');
    expect(said()).toBe('The classic Overview, 8 widgets');
    await press('Empty');
    expect(places()).toEqual({});
    expect(said()).toBe('An empty Overview');
    for (let i = 0; i < 3; i++) await press('Undo');
    expect(places()).toEqual({ needs: '0,0 6x4', todos: '6,0 6x4' });
  });

  test.each([
    ['Suggested', 'Already the suggested composition'],
    ['Classic', 'Already the classic composition'],
    ['Empty', 'Already empty'],
  ])('%s twice says that it is there already', async (name, words) => {
    await press(name);
    await press(name);
    expect(said()).toBe(words);
    await press('Undo');
    expect(places()).toEqual({ needs: '0,0 6x4', todos: '6,0 6x4' });
  });
});

test('a widget of a newer version is there with its id, and can be moved and taken away like any other', async () => {
  await compose(layoutOf([...ITEMS, { id: 'from-the-future', x: 0, y: 4, w: 4, h: 3 }]));
  expect(slot('from-the-future')).toHaveTextContent('This version of Axiboard does not have this widget.');
  expect(slot('from-the-future')).toHaveAccessibleName('from-the-future');
  slot('from-the-future').focus();
  key('ArrowRight');
  expect(said()).toBe('from-the-future, column 2, row 5');
  await press('Done');
  expect(main.saveOverviewLayout.mock.calls[0]?.[1].items.at(-1)).toEqual({ id: 'from-the-future', x: 1, y: 4, w: 4, h: 3 });
});

describe('the catalogue', () => {
  const search = (): HTMLInputElement => queryOf(document, '.ov-e-search input', HTMLInputElement);
  const picks = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-pick]')].map((one) => one.dataset['pick'] ?? '');
  const pick = (id: string): HTMLElement => query(document, `[data-pick="${id}"]`);
  const stops = (): string[] => picks().filter((id) => pick(id).tabIndex === 0);
  const count = (): string | null => query(document, '.ov-e-filter [role="status"]').textContent;
  const write = (words: string): void => {
    fireEvent.change(search(), { target: { value: words } });
  };

  beforeEach(async () => {
    await compose(layoutOf(ITEMS));
  });

  test('has every widget under its tab, and says what it does', () => {
    expect(picks()).toHaveLength(WIDGET_IDS.length);
    expect(new Set(picks())).toEqual(new Set(WIDGET_IDS));
    expect(count()).toBe(`${WIDGET_IDS.length} widgets`);
    expect(within(screen.getByRole('region', { name: 'Plan' })).getAllByRole('button')).toHaveLength(5);
    expect(pick('prs')).toHaveAccessibleName('Add Pull requests');
    expect(pick('prs')).toHaveAttribute('aria-description', 'The open pull requests with their reviews and checks.');
    expect(pick('needs')).toHaveAccessibleName('Needs you, in the Overview: show it');
  });

  test('is searched by words, in any order, and by tab', () => {
    write('review  PULL');
    expect(picks()).toEqual(['prs', 'myreviews']);
    expect(count()).toBe('2 widgets');
    write('assigned to me');
    expect(count()).toBe('1 widget');
    write('nothing like this');
    expect(screen.getByText('No widget with these words.')).toBeVisible();
    expect(count()).toBe('0 widgets');
    write('');
    fireEvent.change(screen.getByRole('combobox', { name: 'Tab' }), { target: { value: 'plan' } });
    expect(picks()).toEqual(['plan', 'phase', 'phases', 'plansessions', 'plandone']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Tab' }), { target: { value: '' } });
    expect(picks()).toHaveLength(WIDGET_IDS.length);
  });

  test('Escape in the search empties it first, and then is the editor’s', async () => {
    write('plan');
    search().focus();
    key('Escape');
    expect(search()).toHaveValue('');
    expect(editor()).not.toBeNull();
    key('Escape');
    await pass();
    expect(editor()).toBeNull();
  });

  test('takes one stop of Tab, and the arrows go through it', () => {
    write('review');
    const ids = picks();
    expect(stops()).toEqual([ids[0]]);
    search().focus();
    expect(key('ArrowDown')).toBe(false);
    expect(pick(must(ids[0]))).toHaveFocus();
    key('ArrowDown');
    expect(pick(must(ids[1]))).toHaveFocus();
    expect(stops()).toEqual([ids[1]]);
    key('End');
    expect(pick(must(ids.at(-1)))).toHaveFocus();
    key('ArrowDown');
    expect(pick(must(ids.at(-1)))).toHaveFocus();
    key('Home');
    expect(pick(must(ids[0]))).toHaveFocus();
    key('ArrowUp');
    expect(search()).toHaveFocus();
    // The one it left from is still where Tab stops; when it is not found any more, the first one is.
    key('ArrowDown');
    key('End');
    write('plan');
    expect(stops()).toEqual([picks()[0]]);
    pick('plan').focus();
    expect(key('ArrowLeft')).toBe(true);
    expect(pick('plan')).toHaveFocus();
  });

  test('the arrow down from a search that found nothing stays there', () => {
    write('nothing like this');
    search().focus();
    key('ArrowDown');
    expect(search()).toHaveFocus();
  });

  test('a press adds one in the first free place, and one that is there is shown in the grid', async () => {
    pick('schedules').focus();
    await press(pick('schedules'));
    expect(places()['schedules']).toBe('0,4 4x4');
    expect(said()).toBe('Schedules added, column 1, row 5');
    expect(pick('schedules')).toHaveFocus();
    expect(pick('schedules')).toHaveAccessibleName('Schedules, in the Overview: show it');
    expect(slot('schedules')).toHaveClass('is-new');

    query(document, '.ov-e-stage').scrollTop = 300;
    scrolledTo.length = 0;
    await press(pick('needs'));
    expect(slot('needs')).toHaveFocus();
    expect(scrolledTo).toEqual([{ top: 48, behavior: 'smooth' }]);
    // It was only shown.
    expect(places()['schedules']).toBe('0,4 4x4');
    expect(said()).toBe('Schedules added, column 1, row 5');
  });
});

describe('the room there is', () => {
  const catalogue = (): HTMLElement | null => screen.queryByRole('region', { name: 'Catalogue of widgets' });
  const opener = (): HTMLElement => button('Add widgets');

  test('from 956 pixels the catalogue is beside the grid', async () => {
    page.width = 956;
    await compose(layoutOf(ITEMS));
    expect(editor()).toHaveClass('is-beside');
    expect(catalogue()).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Add widgets' })).toBeNull();
    resize(955);
    expect(editor()).toHaveClass('is-over');
    expect(catalogue()).toBeNull();
  });

  test('from 656 it opens over it, and Escape closes it before the editor', async () => {
    page.width = 656;
    await compose(layoutOf(ITEMS));
    expect(editor()).toHaveClass('is-over');
    expect(opener()).toHaveFocus();
    expect(opener()).toHaveAttribute('aria-expanded', 'false');
    await press(opener());
    expect(opener()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    key('Escape');
    expect(catalogue()).toBeNull();
    expect(opener()).toHaveFocus();
    expect(editor()).not.toBeNull();

    // One that is there is shown under it: it closes.
    await press(opener());
    await press('Todos, in the Overview: show it');
    expect(catalogue()).toBeNull();
    expect(slot('todos')).toHaveFocus();

    await press(opener());
    await press(opener());
    expect(catalogue()).toBeNull();
    key('Escape');
    await pass();
    expect(editor()).toBeNull();
  });

  test('under that there is none for the grid: the edit waits as it is, and can end', async () => {
    await compose(layoutOf(ITEMS));
    slot('todos').focus();
    key('Delete');
    resize(655);
    expect(editor()).toHaveClass('is-narrow');
    expect(screen.getByText('There is no room to edit the Overview')).toBeVisible();
    expect(query(document, '.ov-e-main')).not.toBeVisible();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(button('Cancel')).toBeVisible();
    expect(button('Done')).toBeVisible();

    resize(1200);
    expect(screen.queryByText('There is no room to edit the Overview')).toBeNull();
    expect(places()).toEqual({ needs: '0,0 6x4' });
    drag(slot('needs'), { x: 100, y: 0 });
    expect(slot('needs')).toHaveClass('is-held');
  });
});
