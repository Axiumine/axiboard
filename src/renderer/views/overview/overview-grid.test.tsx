// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview of a project as a page: the layout it reads, its shape for the room it has, the sources of what is in sight,
// what is drawn again, and the way to its editor and back.
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deferred, query } from '../../../../testing/test-dom';
import { button, compose, inSight, isWatched, key, layoutOf, main, newProject, page, pass, places, press, resize, says, setUp, show, showApp, slot, tearDown } from '../../../../testing/overview-grid-kit';
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Placed } from '../../../../shared/src/overview/types';
import type { OverviewLayoutDto } from '../../../../shared/src/remote/dto-overview';
import { askEdit } from './edit/open-edits';
import { readSourcesAgain } from './use-sources';
import type * as Card from './WidgetCard';

const drawn = vi.hoisted(() => vi.fn<(id: string) => void>());
vi.mock('./WidgetCard', async (original) => {
  const real = await original<typeof Card>();
  return {
    ...real,
    WidgetCard: (props: Parameters<typeof real.WidgetCard>[0]) => {
      drawn(props.def.id);
      return <real.WidgetCard {...props} />;
    },
  };
});

const ITEMS: readonly Placed[] = [
  { id: 'needs', x: 0, y: 0, w: 8, h: 6 },
  { id: 'todos', x: 8, y: 0, w: 4, h: 6 },
  { id: 'quicktodo', x: 0, y: 6, w: 4, h: 3 },
  { id: 'plan', x: 4, y: 6, w: 4, h: 4 },
];

beforeEach(setUp);
afterEach(tearDown);

const card = (id: string): HTMLElement => query(document, `[data-widget="${id}"]`);
const cards = (): string[] => [...document.querySelectorAll('[data-widget]')].map((one) => one.getAttribute('data-widget') ?? '');
const placeOf = (id: string): string[] => [card(id).style.gridColumn, card(id).style.gridRow];
const shape = (): string => query(document, '.ov-w-grid').className;
const byName = (a: string, b: string): number => a.localeCompare(b);
/** The sources asked for since the last time this was called. */
function asked(): SourceName[] {
  const names = main.readOverviewSource.mock.calls.map(([, name]) => name);
  main.readOverviewSource.mockClear();
  return names.sort(byName);
}

describe('its layout', () => {
  test('nothing is said while it is read, then each widget is where it was put', async () => {
    const answer = deferred<OverviewLayoutDto>();
    main.getOverviewLayout.mockReturnValue(answer.promise);
    const project = newProject();
    await show(project);
    expect(main.getOverviewLayout.mock.calls).toEqual([[project.id]]);
    expect(cards()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Edit overview' })).toBeNull();
    expect(screen.queryByText('This Overview has no widgets')).toBeNull();

    answer.resolve(layoutOf(ITEMS));
    await pass();
    // In the order they are read: that of Tab, too.
    expect(cards()).toEqual(['needs', 'todos', 'quicktodo', 'plan']);
    expect(placeOf('needs')).toEqual(['1 / span 8', '1 / span 6']);
    expect(placeOf('plan')).toEqual(['5 / span 4', '7 / span 4']);
    expect(button('Edit overview')).toBeVisible();
  });

  test('one that cannot be read says why, and is read again when asked', async () => {
    main.getOverviewLayout.mockResolvedValueOnce({ error: 'The database is locked' });
    await show(newProject());
    expect(screen.getByRole('alert')).toHaveTextContent('Could not read the layout of the OverviewThe database is locked');
    expect(screen.queryByRole('button', { name: 'Edit overview' })).toBeNull();

    main.getOverviewLayout.mockRejectedValueOnce(new Error('No answer'));
    await press('Try again');
    expect(screen.getByRole('alert')).toHaveTextContent('No answer');

    main.getOverviewLayout.mockResolvedValueOnce(layoutOf(ITEMS));
    await press('Try again');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(cards()).toHaveLength(4);
  });

  test('a card that fills less than its place makes the grid fit its cards, told once per size', async () => {
    await show(newProject(), layoutOf(ITEMS));
    expect(query(document, '.ov-w-grid').dataset.fitted).toBeUndefined();
    Object.defineProperty(card('needs'), 'offsetHeight', { configurable: true, value: 40 });
    resize(page.width);
    expect(query(document, '.ov-w-grid').dataset.fitted).toBe('true');
    const rows = card('needs').style.gridRow;
    resize(page.width);
    expect(card('needs').style.gridRow).toBe(rows);
  });

  test('one with nothing in it says how to fill it', async () => {
    await show(newProject(), layoutOf([]));
    expect(screen.getByText('This Overview has no widgets')).toBeVisible();
    expect(button('Edit overview')).toBeVisible();
  });

  test('a widget of a newer version is not drawn, and leaves no hole', async () => {
    await show(
      newProject(),
      layoutOf([
        { id: 'from-the-future', x: 0, y: 0, w: 12, h: 5 },
        { id: 'plan', x: 0, y: 5, w: 4, h: 3 },
      ]),
    );
    expect(cards()).toEqual(['plan']);
    expect(placeOf('plan')).toEqual(['1 / span 4', '1 / span 3']);
  });

  test('it is read again when it, or the common one, is saved anywhere', async () => {
    const project = newProject();
    await show(project, layoutOf(ITEMS));
    main.getOverviewLayout.mockClear();
    says.layoutChanged('another project');
    await pass();
    expect(main.getOverviewLayout).not.toHaveBeenCalled();

    main.getOverviewLayout.mockResolvedValue(layoutOf(ITEMS.slice(0, 1)));
    says.layoutChanged(project.id);
    await pass();
    expect(cards()).toEqual(['needs']);

    main.getOverviewLayout.mockResolvedValue(layoutOf(ITEMS.slice(1, 2)));
    says.layoutChanged(null);
    await pass();
    expect(cards()).toEqual(['todos']);

    // What is on screen stays there when it cannot be read again.
    main.getOverviewLayout.mockResolvedValue({ error: 'The database is locked' });
    says.layoutChanged(null);
    await pass();
    expect(cards()).toEqual(['todos']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('the last one asked for is the one shown, whichever comes last', async () => {
    const [first, second] = [deferred<OverviewLayoutDto>(), deferred<OverviewLayoutDto>()];
    main.getOverviewLayout.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await show(newProject());
    says.layoutChanged(null);
    second.resolve(layoutOf(ITEMS.slice(0, 1)));
    await pass();
    first.resolve(layoutOf(ITEMS));
    await pass();
    expect(cards()).toEqual(['needs']);
  });

  test('opened again, it is there at once, and read again', async () => {
    const project = newProject();
    const { unmount } = await show(project, layoutOf(ITEMS));
    unmount();
    const answer = deferred<OverviewLayoutDto>();
    main.getOverviewLayout.mockReturnValue(answer.promise);
    await show(project);
    expect(cards()).toHaveLength(4);
    answer.resolve(layoutOf(ITEMS.slice(0, 1)));
    await pass();
    expect(cards()).toEqual(['needs']);
  });
});

describe('its shape', () => {
  test('is the grid from 900 pixels, two columns from 600 and one under that', async () => {
    page.width = 900;
    await show(newProject(), layoutOf(ITEMS));
    expect(shape()).toBe('ov-w-grid is-grid');

    resize(899);
    expect(shape()).toBe('ov-w-grid is-two');
    // One wider than half of the grid takes the row; two in a row are as high as the higher one.
    expect(placeOf('needs')).toEqual(['span 2', 'span 6']);
    expect(placeOf('todos')).toEqual(['span 1', 'span 6']);
    expect(placeOf('quicktodo')).toEqual(['span 1', 'span 6']);
    resize(600);
    expect(shape()).toBe('ov-w-grid is-two');

    resize(599);
    expect(shape()).toBe('ov-w-grid is-one');
    expect(cards()).toEqual(['needs', 'todos', 'quicktodo', 'plan']);
    expect(placeOf('needs')).toEqual(['', '']);
    // Each is as high as what it holds, up to the height it has in the grid.
    expect(card('needs').style.maxHeight).toBe('228px');
  });

  test('stays what it was while its tab is not in front', async () => {
    page.width = 700;
    await show(newProject(), layoutOf(ITEMS));
    resize(0);
    expect(shape()).toBe('ov-w-grid is-two');
  });

  test('is that of its first width where nothing tells of another', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    page.width = 700;
    await show(newProject(), layoutOf(ITEMS));
    expect(shape()).toBe('ov-w-grid is-two');
  });
});

describe('its sources', () => {
  const PLAN: Placed = { id: 'plan', x: 0, y: 0, w: 4, h: 3 };
  const PHASE: Placed = { id: 'phase', x: 4, y: 0, w: 4, h: 6 };
  const RECENT: Placed = { id: 'recentfiles', x: 8, y: 0, w: 4, h: 6 };

  test('are read for the widgets in sight, each once however many need it', async () => {
    const project = newProject();
    await show(project, layoutOf([PLAN, PHASE, RECENT]));
    expect(asked()).toEqual([]);
    inSight(['plan']);
    inSight(['phase']);
    expect(main.readOverviewSource.mock.calls).toEqual([[project.id, 'plan', { force: false }]]);
    expect(asked()).toEqual(['plan']);
    inSight(['recentfiles']);
    expect(asked()).toEqual(['recent']);
  });

  test('one that changed is read again now when its widget is in sight, and else when it comes there', async () => {
    const project = newProject();
    await show(project, layoutOf([PLAN, RECENT]));
    inSight(['plan', 'recentfiles']);
    await pass();
    asked();
    inSight(['recentfiles'], false);
    says.sourceChanged('another project', ['plan', 'recent']);
    expect(asked()).toEqual([]);
    says.sourceChanged(project.id, ['plan', 'recent']);
    expect(asked()).toEqual(['plan']);
    inSight(['recentfiles']);
    expect(asked()).toEqual(['recent']);
    await pass();
    says.sourceChanged(null, ['recent']);
    expect(asked()).toEqual(['recent']);
  });

  test('those of files are read again every minute, and none while the app is hidden', async () => {
    await show(newProject(), layoutOf([PLAN, RECENT]));
    inSight(['plan', 'recentfiles']);
    await pass();
    asked();
    await pass(60_000);
    expect(asked()).toEqual(['recent']);

    showApp(false);
    await pass(120_000);
    expect(asked()).toEqual([]);
    showApp(true);
    // What is older than a minute, whatever it is.
    expect(asked()).toEqual(['plan', 'recent']);
  });

  test('nothing is read once the Overview is closed', async () => {
    const { unmount } = await show(newProject(), layoutOf([PLAN, RECENT]));
    inSight(['plan', 'recentfiles']);
    await pass();
    asked();
    unmount();
    await pass(120_000);
    showApp(true);
    expect(asked()).toEqual([]);
  });

  test('where nobody can tell what is in sight, all of them are', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    await show(newProject(), layoutOf([PLAN, RECENT]));
    expect(asked()).toEqual(['plan', 'recent']);
  });

  test('one that could not be read is said by its widget, and an action has it read again whatever is known', async () => {
    main.readOverviewSource.mockRejectedValue(new Error('No answer from the worker'));
    const project = newProject();
    await show(project, layoutOf([PLAN]));
    inSight(['plan']);
    await pass();
    expect(card('plan')).toHaveTextContent('No answer from the worker');

    main.readOverviewSource.mockClear();
    await act(() => readSourcesAgain(project.id, ['plan']));
    expect(main.readOverviewSource.mock.calls).toEqual([[project.id, 'plan', { force: true }]]);
  });

  test('a widget that comes with another layout is looked at too', async () => {
    const project = newProject();
    await show(project, layoutOf([PLAN]));
    inSight(['plan']);
    expect(isWatched('recentfiles')).toBe(false);
    main.getOverviewLayout.mockResolvedValue(layoutOf([PLAN, RECENT]));
    asked();
    says.layoutChanged(project.id);
    await pass();
    expect(isWatched('recentfiles')).toBe(true);
    inSight(['recentfiles']);
    // The plan was in sight all along: it is not read again.
    expect(asked()).toEqual(['recent']);
  });
});

describe('what is drawn again', () => {
  const draws = (): string[] => {
    const ids = [...new Set(drawn.mock.calls.map(([id]) => id))].sort(byName);
    drawn.mockClear();
    return ids;
  };

  test('is only the widgets whose source answered', async () => {
    await show(newProject(), layoutOf(ITEMS));
    inSight(['needs', 'todos', 'quicktodo', 'plan']);
    await pass();
    draws();
    main.readOverviewSource.mockResolvedValue({ state: 'error', message: 'It failed again' });
    says.sourceChanged(null, ['plan']);
    await pass();
    // The todos are in the plan's source too.
    expect(draws()).toEqual(['plan', 'quicktodo', 'todos']);
  });

  test('is every widget when time goes by, and when the project changed', async () => {
    const project = newProject();
    const { again } = await show(project, layoutOf(ITEMS));
    draws();
    await pass(30_000);
    expect(draws()).toEqual(['needs', 'plan', 'quicktodo', 'todos']);
    again(project);
    expect(draws()).toEqual([]);
    again({ ...project, name: 'Shop, renamed' });
    expect(draws()).toEqual(['needs', 'plan', 'quicktodo', 'todos']);
  });

  test('is only the one that has another height, while the Overview is composed', async () => {
    await compose(
      layoutOf([
        { id: 'needs', x: 0, y: 0, w: 4, h: 6 },
        { id: 'todos', x: 4, y: 0, w: 4, h: 6 },
      ]),
    );
    slot('needs').focus();
    draws();
    key('ArrowRight');
    expect(places()['needs']).toBe('1,0 4x6');
    expect(draws()).toEqual([]);
    key('ArrowDown', { shiftKey: true });
    expect(places()['needs']).toBe('1,0 4x7');
    expect(draws()).toEqual(['needs']);
  });
});

describe('to its editor and back', () => {
  test('its command starts it, before the layout is read too', async () => {
    const project = newProject();
    askEdit(project.id);
    await show(project, layoutOf(ITEMS));
    expect(screen.getByRole('region', { name: 'Edit overview' })).toBeVisible();
  });

  test('its command starts it on a page that is there, and only for its project', async () => {
    const project = newProject();
    await show(project, layoutOf(ITEMS));
    act(() => {
      askEdit('another project');
    });
    expect(screen.queryByRole('region', { name: 'Edit overview' })).toBeNull();
    act(() => {
      askEdit(project.id);
    });
    expect(screen.getByRole('region', { name: 'Edit overview' })).toBeVisible();
  });

  test('its command, while it is composed, changes nothing of what was composed', async () => {
    const { project } = await compose(layoutOf(ITEMS));
    slot('plan').focus();
    key('Delete');
    act(() => {
      askEdit(project.id);
    });
    expect(Object.keys(places())).toEqual(['needs', 'quicktodo', 'todos']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('one that was asked for long ago does not start by itself', async () => {
    const project = newProject();
    askEdit(project.id);
    await pass(10_000);
    await show(project, layoutOf(ITEMS));
    expect(screen.queryByRole('region', { name: 'Edit overview' })).toBeNull();
  });

  test('what was read is not read again there, and it comes back scrolled where it was, on its button', async () => {
    const project = newProject();
    await show(project, layoutOf(ITEMS));
    inSight(['plan']);
    await pass();
    asked();
    screen.getByTestId('page').scrollTop = 340;
    button('Edit overview').focus();
    await press('Edit overview');
    await press('Continue');
    const stage = query(document, '.ov-e-stage');
    expect(stage.scrollTop).toBe(340);
    expect(asked()).toEqual([]);

    screen.getByTestId('page').scrollTop = 0;
    stage.scrollTop = 120;
    button('Cancel').focus();
    await press('Cancel');
    expect(screen.queryByRole('region', { name: 'Edit overview' })).toBeNull();
    expect(screen.getByTestId('page').scrollTop).toBe(120);
    expect(button('Edit overview')).toHaveFocus();
  });

  test('the focus stays where the user has it by then', async () => {
    const project = newProject();
    await compose(layoutOf(ITEMS), project);
    button('Another view').focus();
    await press('Cancel');
    expect(button('Another view')).toHaveFocus();
  });
});
