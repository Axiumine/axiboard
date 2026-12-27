// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A card under the hand of the user: what a press does and what it does not, and where the keyboard is after the rows of a
// card changed. How each card looks is in overview-grid.golden.test.tsx.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { menuRow } from '../../../../testing/overview-stand-ins';
import { partly } from '../../../../testing/stand-in';
import { nth, queryOf } from '../../../../testing/test-dom';
import type { CardDef } from '../../../../shared/src/overview/card';
import type { Action, Body, Figure, Row, WidgetView } from '../../../../shared/src/overview/types';
import type * as Menu from '../../ui/context-menu';
import type { RunAction } from './bodies/parts';
import { FieldName } from './bodies/TodoField';
import { BODIES, NOW, readyOf, SEVEN_FIGURES } from './overview.scenarios';
import { WidgetCard } from './WidgetCard';

const showContextMenu = vi.hoisted(() => vi.fn<typeof Menu.showContextMenu>());
vi.mock('../../ui/context-menu', () => ({ showContextMenu }));

const DEF: CardDef = { id: 'pulls', tab: 'git', title: 'Pull requests', about: '', size: { w: 6, h: 5 }, min: { w: 3, h: 2 }, shape: 'rows' };
/** One of the Overview itself, with no tab to open. */
const ITSELF: CardDef = { ...DEF, tab: 'overview' };

/** What each press asked, which waits for the test to say how it went. */
let asked: { action: Action; from: Parameters<RunAction>[1]; end: (isDone: boolean) => Promise<void> }[] = [];
const onAction: RunAction = (action, from) =>
  new Promise((resolve) => {
    asked.push({
      action,
      from,
      end: async (isDone) => {
        await act(async () => {
          resolve(isDone);
          await Promise.resolve();
        });
      },
    });
  });
const actions = (): Action[] => asked.map(({ action }) => action);

const card = (view: WidgetView, over: { h?: number; def?: CardDef; field?: string; grows?: boolean } = {}) => (
  <FieldName value={over.field ?? 'p1:todos'}>
    <WidgetCard def={over.def ?? DEF} view={view} h={over.h ?? 6} grows={over.grows ?? false} now={NOW} onAction={onAction} />
  </FieldName>
);
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

beforeEach(() => {
  asked = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a button', () => {
  const OPEN = readyOf(BODIES['rows with buttons'] ?? { kind: 'own' });

  test('does one thing at a time, and is named with its row', async () => {
    render(card(OPEN));
    const allow = button(/^Allow: Move the checkout/);
    fireEvent.click(allow, { detail: 1 });
    fireEvent.click(allow, { detail: 1 });
    expect(asked).toHaveLength(1);
    expect(nth(asked, 0).from).toEqual({ anchor: allow, confirm: undefined });
    // It keeps the focus, so it is not disabled.
    expect(allow).toHaveAttribute('aria-busy', 'true');
    expect(allow).toHaveAttribute('aria-disabled', 'true');
    expect(allow).toHaveClass('is-running');
    expect(allow).not.toBeDisabled();
    // The others are free.
    fireEvent.click(button(/^Don't allow: /));
    expect(asked).toHaveLength(2);
    await nth(asked, 0).end(false);
    expect(allow).not.toHaveAttribute('aria-busy');
    fireEvent.click(allow);
    expect(asked).toHaveLength(3);
  });

  test('takes no notice of the second press of a double click, as another row may be there by then', () => {
    render(card(OPEN));
    fireEvent.click(button(/^Answer: /), { detail: 2 });
    expect(asked).toEqual([]);
  });

  test('gives its question to who asks it', () => {
    const { rerender } = render(card(readyOf({ kind: 'rows', rows: [{ key: 'a', icon: 'server', text: 'dev', buttons: [{ label: 'Restart', action: { op: 'pick-task' }, confirm: 'Really?' }] }] })));
    fireEvent.click(button('Restart: dev'));
    rerender(card({ state: 'off', text: 'It is off.', act: { label: 'Turn on', action: { op: 'pick-task' }, confirm: 'Turn it on?' } }));
    fireEvent.click(button('Turn on'));
    expect(asked.map(({ from }) => from.confirm)).toEqual(['Really?', 'Turn it on?']);
  });

  test('of the head opens the tab, or what the widget or its view says', async () => {
    const { rerender } = render(card(OPEN));
    const open = async (): Promise<void> => {
      fireEvent.click(button('Open Pull requests'));
      await nth(asked, -1).end(true);
    };
    await open();
    rerender(card(OPEN, { def: { ...DEF, opens: { op: 'open-page', page: 'stats' } } }));
    await open();
    rerender(card({ ...OPEN, opens: { op: 'open-url', url: 'https://example.com' } }, { def: { ...DEF, opens: { op: 'pick-task' } } }));
    await open();
    expect(actions()).toEqual([
      { op: 'open-tab', tab: 'git' },
      { op: 'open-page', page: 'stats' },
      { op: 'open-url', url: 'https://example.com' },
    ]);
    rerender(card(OPEN, { def: ITSELF }));
    expect(screen.queryByRole('button', { name: /^Open/ })).toBeNull();
  });
});

describe('a box to tick', () => {
  const rows = (done = false): Row[] => [{ key: 'a', icon: 'todo', text: 'Call the bank', check: { done, action: { op: 'set-plan-item', id: 'a', done: !done } } }];
  const box = (): HTMLInputElement => screen.getByRole('checkbox', { name: 'Call the bank' });
  const view = (done = false): WidgetView => readyOf({ kind: 'rows', rows: rows(done) });

  test('is ticked at once, and stays so until the list says the same', async () => {
    const { rerender } = render(card(view()));
    fireEvent.click(box());
    expect(box()).toBeChecked();
    expect(box()).toHaveAttribute('aria-busy', 'true');
    // An older answer comes meanwhile.
    rerender(card(readyOf({ kind: 'rows', rows: rows(), heading: 'Todos' })));
    expect(box()).toBeChecked();
    fireEvent.click(box());
    expect(actions()).toEqual([{ op: 'set-plan-item', id: 'a', done: true }]);
    rerender(card(view(true)));
    await nth(asked, 0).end(true);
    expect(box()).toBeChecked();
    expect(box()).not.toHaveAttribute('aria-busy');
  });

  test('goes back when it could not be ticked', async () => {
    render(card(view()));
    fireEvent.click(box());
    await nth(asked, 0).end(false);
    expect(box()).not.toBeChecked();
  });

  test('is ticked by Enter too, once for each press', () => {
    render(card(view()));
    fireEvent.keyDown(box(), { key: 'a' });
    fireEvent.keyDown(box(), { key: 'Enter', repeat: true });
    fireEvent.click(box(), { detail: 2 });
    expect(asked).toEqual([]);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(asked).toHaveLength(1);
    expect(nth(asked, 0).from.anchor).toBe(box());
  });
});

describe('the field for a todo', () => {
  const view = readyOf({ kind: 'rows', rows: [], addTodo: true, none: 'No open todos' });
  const input = (): HTMLInputElement => screen.getByRole('textbox', { name: 'Add a todo' });
  const write = (value: string): void => {
    fireEvent.change(input(), { target: { value } });
  };
  const enter = (): void => {
    fireEvent.submit(queryOf(document, 'form', HTMLFormElement));
  };

  test('adds what is written, and is ready for the next one', async () => {
    render(card(view, { field: 'p1:one' }));
    write('   ');
    enter();
    expect(asked).toEqual([]);
    write('  Call the bank ');
    enter();
    enter();
    expect(actions()).toEqual([{ op: 'add-todo', text: 'Call the bank' }]);
    expect(input()).toHaveAttribute('aria-busy', 'true');
    expect(input()).toHaveValue('  Call the bank ');
    await nth(asked, 0).end(true);
    expect(input()).toHaveValue('');
    expect(input()).not.toHaveAttribute('aria-busy');
  });

  test('keeps what could not be added, and what was written meanwhile', async () => {
    render(card(view, { field: 'p1:two' }));
    write('Call the bank');
    enter();
    await nth(asked, 0).end(false);
    expect(input()).toHaveValue('Call the bank');
    enter();
    write('Call the bank and the shop');
    await nth(asked, 1).end(true);
    expect(input()).toHaveValue('and the shop');
  });

  test('keeps what is being written when it goes with its tab, for its own project', () => {
    const { unmount } = render(card(view, { field: 'p1:three' }));
    write('Call');
    unmount();
    const other = render(card(view, { field: 'p2:three' }));
    expect(input()).toHaveValue('');
    other.unmount();
    render(card(view, { field: 'p1:three' }));
    expect(input()).toHaveValue('Call');
  });
});

describe('figures', () => {
  /** The card says how wide it is. */
  let resize: (width: number) => void;
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(heard: ResizeObserverCallback) {
          resize = (width) =>
            act(() => {
              heard([partly<ResizeObserverEntry>({ contentRect: new DOMRect(0, 0, width, 40) })], partly<ResizeObserver>(this));
            });
        }
        observe(): void {
          /* The test says when. */
        }
        disconnect(): void {
          resize = () => undefined;
        }
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const SEVEN: Body = { kind: 'figures', figures: SEVEN_FIGURES.map((figure, index): Figure => (index === 6 ? { ...figure, isFirst: true } : figure)) };
  const names = (): (string | null)[] =>
    screen
      .getAllByRole('button')
      .filter((one) => one.classList.contains('ov-w-figure'))
      .map((one) => one.getAttribute('aria-label'));

  test('are as many as have room, the ones that matter first, and all of them where there is', () => {
    render(card(readyOf(SEVEN), { h: 3 }));
    expect(names()).toHaveLength(6);
    resize(260);
    expect(names()).toEqual(['2 working', '5 need you', '+4 more: open Pull requests']);
    expect(document.querySelector('.ov-w-figures')?.firstElementChild).toHaveTextContent('$39.30');
    // Out of sight it has no width: it stays as it was.
    resize(0);
    expect(names()).toHaveLength(3);
    resize(2000);
    expect(names()).toHaveLength(6);
  });

  test('without a place open the tab of the widget', () => {
    render(card(readyOf(SEVEN), { h: 3 }));
    resize(260);
    const more = button('+4 more: open Pull requests');
    expect(more.title).toBe('4/7 phases done\n9 todos open\n4 pull requests\n1 checks failed');
    fireEvent.click(more);
    expect(actions()).toEqual([{ op: 'open-tab', tab: 'git' }]);
  });

  test('without a place are in a menu, where the widget has no tab', () => {
    const plain = { kind: 'figures', figures: SEVEN_FIGURES } as const;
    render(card(readyOf(plain), { h: 3, def: ITSELF }));
    resize(260);
    const more = button(/^\+4 more: 9 todos open, 4 pull requests, /);
    expect(more).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.click(more, { detail: 2 });
    expect(showContextMenu).not.toHaveBeenCalled();
    fireEvent.click(more, { detail: 1 });
    const [entries, at] = nth(showContextMenu.mock.calls, 0);
    const lines = entries.map((_, index) => menuRow(entries, index));
    expect(at?.anchor).toBe(more);
    // The last one opens nothing.
    expect(lines.map(({ label, disabled }) => [label, !!disabled])).toEqual([
      ['9 todos open', false],
      ['4 pull requests', false],
      ['1 checks failed', false],
      ['$39.30 this week', true],
    ]);
    nth(lines, 0).onClick?.();
    expect(actions()).toEqual([SEVEN_FIGURES[3]?.open]);
    expect(nth(asked, 0).from.anchor).toBe(more);
  });
});

test('what has no place to be opened is only told', () => {
  const rows: Row[] = Array.from({ length: 9 }, (_, index) => ({ key: String(index), icon: 'note', text: `Line ${index}` }));
  render(card(readyOf({ kind: 'rows', rows }), { h: 3, def: ITSELF }));
  expect(screen.queryAllByRole('button')).toEqual([]);
  expect(screen.getByText('+8 more').tagName).toBe('P');
});

test('a body of its own is drawn in the room there is, and nothing where there is none', () => {
  const own = vi.fn((room: number) => <p>{room} px</p>);
  const at = (view: WidgetView, isOwn: boolean) => <WidgetCard def={DEF} view={view} h={4} now={NOW} {...(isOwn && { own })} onAction={onAction} />;
  const { rerender, container } = render(at({ state: 'ready', body: { kind: 'own' } }, true));
  expect(screen.getByText('96 px')).toBeInTheDocument();
  // The line under it takes its part.
  rerender(at({ state: 'ready', body: { kind: 'own' }, note: 'Read once a day' }, true));
  expect(screen.getByText('72 px')).toBeInTheDocument();
  rerender(at({ state: 'ready', body: { kind: 'own' } }, false));
  expect(container.querySelector('.ov-w-content')).toBeEmptyDOMElement();
});

describe('the keyboard', () => {
  const row = (key: string, over: Partial<Row> = {}): Row => ({ key, icon: 'todo', text: key, check: { done: false, action: { op: 'set-plan-item', id: key, done: true } }, ...over });
  const waiting = (key: string): Row => ({
    key,
    icon: 'shield',
    text: key,
    detail: 'It asks',
    buttons: [
      { label: "Don't allow", action: { op: 'pick-task' } },
      { label: 'Allow', action: { op: 'pick-task' } },
    ],
  });
  const show = (rows: Row[]) => card(readyOf({ kind: 'rows', rows }), { h: 8 });
  const boxOf = (name: string): HTMLElement => screen.getByRole('checkbox', { name });

  test('goes to the row that takes the place of the one that went', () => {
    const { rerender } = render(show([row('a'), row('b'), row('c')]));
    act(() => {
      boxOf('b').focus();
    });
    rerender(show([row('a'), row('c')]));
    expect(boxOf('c')).toHaveFocus();
    // The last one: to the one before.
    rerender(show([row('a')]));
    expect(boxOf('a')).toHaveFocus();
    // The only one: to the button that opens the tab.
    rerender(card({ state: 'empty', text: 'No open todos' }));
    expect(button('Open Pull requests')).toHaveFocus();
  });

  test('goes past a row where nothing can be pressed', () => {
    const { rerender } = render(show([waiting('one'), waiting('two'), waiting('three')]));
    act(() => {
      button('Allow: two').focus();
    });
    rerender(show([waiting('one'), { key: 'x', icon: 'note', text: 'x' }, waiting('three')]));
    expect(button("Don't allow: three")).toHaveFocus();
    rerender(show([waiting('one'), { key: 'x', icon: 'note', text: 'x' }]));
    expect(button("Don't allow: one")).toHaveFocus();
  });

  test('follows its row when that moves', () => {
    const { rerender } = render(show([row('a'), row('b'), row('c')]));
    act(() => {
      boxOf('a').focus();
    });
    rerender(show([row('b'), row('c'), row('a')]));
    expect(boxOf('a')).toHaveFocus();
    rerender(show([row('b'), row('c'), row('d')]));
    expect(boxOf('d')).toHaveFocus();
  });

  test('stays where the user took it', () => {
    const { rerender } = render(
      <>
        <input aria-label="elsewhere" />
        {show([row('a'), row('b')])}
      </>,
    );
    act(() => {
      boxOf('a').focus();
    });
    act(() => {
      screen.getByLabelText('elsewhere').focus();
    });
    rerender(
      <>
        <input aria-label="elsewhere" />
        {show([row('b')])}
      </>,
    );
    expect(screen.getByLabelText('elsewhere')).toHaveFocus();
    // On no row, as on the button of the head, there is nothing to keep.
    act(() => {
      button('Open Pull requests').focus();
    });
    rerender(
      <>
        <input aria-label="elsewhere" />
        {show([row('c')])}
      </>,
    );
    expect(button('Open Pull requests')).toHaveFocus();
  });

  test('is not taken from something that took it while the row went', () => {
    const { rerender } = render(
      <div>
        <dialog open>
          <input aria-label="asked" />
        </dialog>
        {show([row('a'), row('b')])}
      </div>,
    );
    act(() => {
      boxOf('a').focus();
    });
    // The row goes, and says nothing of it, when the focus is in a dialog already.
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(screen.getByLabelText('asked'));
    rerender(
      <div>
        <dialog open>
          <input aria-label="asked" />
        </dialog>
        {show([row('b')])}
      </div>,
    );
    vi.restoreAllMocks();
    expect(boxOf('b')).not.toHaveFocus();
  });

  test('is still in its row when another window comes in front', () => {
    const { rerender } = render(show([row('a'), row('b')]));
    act(() => {
      boxOf('a').focus();
    });
    // The window loses the focus, and its element does not.
    fireEvent.focusOut(boxOf('a'));
    rerender(show([row('b')]));
    expect(boxOf('b')).toHaveFocus();
  });

  test('has nowhere to go in a card with nothing to press', () => {
    const { rerender } = render(card(readyOf({ kind: 'rows', rows: [row('a')] }), { def: ITSELF }));
    act(() => {
      boxOf('a').focus();
    });
    rerender(card({ state: 'empty', text: 'No open todos' }, { def: ITSELF }));
    expect(document.body).toHaveFocus();
  });
});

test('a card is a section with its name, and says when it is being read', () => {
  const { rerender } = render(card({ state: 'loading' }));
  const section = screen.getByRole('region', { name: 'Pull requests' });
  expect(section).toHaveAttribute('aria-busy', 'true');
  expect(within(section).getByText('Reading…')).toHaveClass('ov-w-hidden');
  rerender(card({ state: 'empty', text: 'None' }));
  // The same element: the grid knows by it that it is in sight.
  expect(screen.getByRole('region', { name: 'Pull requests' })).toBe(section);
  expect(section).not.toHaveAttribute('aria-busy');
});
