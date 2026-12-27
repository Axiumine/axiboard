// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's React pieces: the page header, a group's header and a card's header and footer, the
// closed cards, the group buttons, the hand tool's icon and the panel's markup. Each button hands its click to the
// handler it was given, with the button itself where a menu hangs from it.
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ClosedCard, OlderCard } from './ClosedParts';
import type { ClosedCardProps } from './ClosedParts';
import { GroupActions } from './GroupParts';
import { OverviewPanel } from './OverviewPanel';
import type { OverviewPanelProps } from './OverviewPanel';
import { rekeySessionContext, setSessionContext } from '../../state/session-context';
import { OverviewCardFooter, OverviewCardHeader, OverviewGroupHeader, OverviewHeaderBar } from './OverviewParts';
import type { OverviewCardHeaderProps, OverviewHeaderProps } from './OverviewParts';
import { PanIcon } from './PanParts';
import { first } from '../../../../testing/must';
import { queryOf } from '../../../../testing/test-dom';

const SVG = (name: string): string => `<svg data-name="${name}"></svg>`;

function headerProps(more: Partial<OverviewHeaderProps> = {}): OverviewHeaderProps {
  return {
    count: '3 sessions · 1 running',
    chips: [],
    pagerHidden: false,
    pageLabel: '2 / 3',
    prevDisabled: false,
    nextDisabled: false,
    newHidden: false,
    popOutHidden: false,
    titleHidden: false,
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onNew: vi.fn(),
    onPopOut: vi.fn(),
    ...more,
  };
}

describe('the page header', () => {
  test('shows the title, the count, the pager and the New session button', () => {
    const props = headerProps();
    const { container } = render(<OverviewHeaderBar {...props} />);
    expect(container.querySelector('.ov-title')?.textContent).toBe('Session Overview');
    expect(container.querySelector('.ov-count')?.textContent).toBe('3 sessions · 1 running');
    expect(container.querySelector('.ov-pager-label')?.textContent).toBe('2 / 3');
    expect(container.querySelector<HTMLElement>('.ov-pager')?.hidden).toBe(false);
    expect(container.querySelector<HTMLElement>('.ov-new-btn')?.hidden).toBe(false);
    expect(container.querySelector('.ov-chips')?.children).toHaveLength(0);
  });

  test('the pager, the New session button and each chip hand their click on', () => {
    const clear = vi.fn();
    const props = headerProps({
      chips: [
        { label: 'Running', onClear: clear },
        { label: 'Claude', onClear: vi.fn() },
      ],
    });
    const { container } = render(<OverviewHeaderBar {...props} />);
    fireEvent.click(first(container, '.ov-pager-prev'));
    fireEvent.click(first(container, '.ov-pager-next'));
    const button = queryOf(container, '.ov-new-btn', HTMLButtonElement);
    fireEvent.click(button);
    expect(props.onPrev).toHaveBeenCalledTimes(1);
    expect(props.onNext).toHaveBeenCalledTimes(1);
    expect(props.onNew).toHaveBeenCalledWith(button);
    // Right after New session: every session on screen in a window of its own.
    const popOut = queryOf(container, '.ov-new-btn + .ov-pop-out-all', HTMLButtonElement);
    fireEvent.click(popOut);
    expect(props.onPopOut).toHaveBeenCalledTimes(1);
    const chips = container.querySelectorAll('.ov-filter-chip');
    expect(chips).toHaveLength(2);
    const remove = first(container, '.ov-filter-chip-clear');
    expect(remove.getAttribute('aria-label')).toBe('Remove the filter Running');
    fireEvent.click(remove);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  test('a page at its first or last page disables that arrow, and a project page hides what is not its own', () => {
    const { container } = render(<OverviewHeaderBar {...headerProps({ prevDisabled: true, nextDisabled: true, pagerHidden: true, newHidden: true, titleHidden: true })} />);
    expect(container.querySelector<HTMLButtonElement>('.ov-pager-prev')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('.ov-pager-next')?.disabled).toBe(true);
    expect(container.querySelector<HTMLElement>('.ov-pager')?.hidden).toBe(true);
    expect(container.querySelector<HTMLElement>('.ov-new-btn')?.hidden).toBe(true);
    expect(container.querySelector<HTMLElement>('.ov-title')?.hidden).toBe(true);
  });
});

describe('a group header and a card footer', () => {
  test('the header holds the arrow, the name and the count', () => {
    const { container } = render(<OverviewGroupHeader name="Alpha" count="4" />);
    expect(container.querySelector('.ov-group-arrow')).not.toBeNull();
    expect(container.querySelector('.ov-group-name')?.textContent).toBe('Alpha');
    expect(container.querySelector('.ov-group-count')?.textContent).toBe('4');
  });

  test('the footer is two empty spans', () => {
    const { container } = render(<OverviewCardFooter sessionId={() => 's1'} />);
    expect([...container.children].map((child) => child.localName)).toEqual(['span', 'span']);
  });

  test('the context of its session comes after them, and stays when the session takes a new id', () => {
    let id = 'S9';
    const { container } = render(<OverviewCardFooter sessionId={() => id} />);
    act(() => setSessionContext('S9', { tokens: 2000, window: null }));
    act(() => {
      rekeySessionContext('S9', 'S10');
      id = 'S10';
    });
    expect(container.lastElementChild?.textContent).toBe('2k ctx');
    act(() => setSessionContext('S10', null));
    expect(container.children).toHaveLength(2);
  });
});

function cardProps(more: Partial<OverviewCardHeaderProps> = {}): OverviewCardHeaderProps {
  return {
    sessionId: 'S1',
    icons: { split: SVG('split'), maximize: SVG('max'), stop: SVG('stop'), more: SVG('more') },
    commandsIcon: SVG('cmd'),
    improve: { icon: SVG('improve'), visible: true },
    running: true,
    popOutHidden: false,
    splitHidden: false,
    popOutIcon: SVG('pop'),
    onCommands: vi.fn(),
    onImprove: vi.fn(),
    onPopOut: vi.fn(),
    onSplit: vi.fn(),
    onMaximize: vi.fn(),
    onStop: vi.fn(),
    onMore: vi.fn(),
    ...more,
  };
}

describe('a live card header', () => {
  test('every button hands the click to its handler, with the button, and the click goes no further', () => {
    const props = cardProps();
    const outer = vi.fn();
    const { container } = render(
      <div onClick={outer}>
        <OverviewCardHeader {...props} />
      </div>,
    );
    const buttons: [string, keyof OverviewCardHeaderProps][] = [
      ['.grid-card-commands-btn', 'onCommands'],
      ['.grid-card-improve-btn', 'onImprove'],
      ['.ov-btn-window', 'onPopOut'],
      ['.ov-btn-split', 'onSplit'],
      ['.ov-btn-max', 'onMaximize'],
      ['.grid-card-stop-btn', 'onStop'],
      ['.ov-btn-more', 'onMore'],
    ];
    for (const [selector, handler] of buttons) {
      const button = queryOf(container, selector, HTMLButtonElement);
      fireEvent.click(button);
      expect(props[handler], selector).toHaveBeenCalledWith(button);
    }
    expect(outer).not.toHaveBeenCalled();
    expect(container.querySelector<HTMLElement>('.grid-card-improve-btn')?.dataset.sessionId).toBe('S1');
    expect(container.querySelector<HTMLElement>('.grid-card-stop-btn')?.style.display).toBe('');
  });

  test('a session with no commands, no improver and no process shows none of those buttons', () => {
    const { container } = render(<OverviewCardHeader {...cardProps({ commandsIcon: null, improve: null, running: false, popOutHidden: true, splitHidden: true })} />);
    expect(container.querySelector('.grid-card-commands-btn')).toBeNull();
    expect(container.querySelector('.grid-card-improve-btn')).toBeNull();
    expect(container.querySelector<HTMLElement>('.grid-card-stop-btn')?.style.display).toBe('none');
    expect(container.querySelector<HTMLElement>('.ov-btn-window')?.hidden).toBe(true);
    expect(container.querySelector<HTMLElement>('.ov-btn-split')?.hidden).toBe(true);
  });

  test('an improver that cannot be used now stays in the header, hidden', () => {
    const { container } = render(<OverviewCardHeader {...cardProps({ improve: { icon: SVG('improve'), visible: false } })} />);
    expect(container.querySelector<HTMLElement>('.grid-card-improve-btn')?.style.display).toBe('none');
  });
});

function closedProps(more: Partial<ClosedCardProps> = {}): ClosedCardProps {
  return {
    sessionId: 's1',
    cli: 'Claude',
    cliHidden: false,
    preview: 'Done: the tests pass.',
    count: '12 messages',
    time: 'Dec 31',
    earlier: '+2 earlier',
    earlierHidden: false,
    resumeDisabled: false,
    playIcon: SVG('play'),
    moreIcon: SVG('more'),
    onResume: vi.fn(),
    onMore: vi.fn(),
    onEarlier: vi.fn(),
    ...more,
  };
}

describe('a closed card', () => {
  test('shows the CLI, the last message, the count, the time and the earlier sessions', () => {
    const { container } = render(<ClosedCard {...closedProps()} />);
    expect(container.querySelector('.ov-chip-cli')?.textContent).toBe('Claude');
    expect(container.querySelector<HTMLElement>('.ov-preview-text')?.hidden).toBe(false);
    expect(container.querySelector('.ov-preview-text')?.textContent).toBe('Done: the tests pass.');
    expect(container.querySelector('.ov-preview-count')?.textContent).toBe('12 messages');
    expect(container.querySelector('.ov-preview-time')?.textContent).toBe('Dec 31');
    expect(container.querySelector('.ov-earlier-btn')?.textContent).toBe('+2 earlier');
    expect(container.querySelector<HTMLElement>('.ov-earlier-btn')?.hidden).toBe(false);
  });

  test('Resume, ⋯ and "+n earlier" each do their own, with the button for the menus', () => {
    const props = closedProps();
    const { container } = render(<ClosedCard {...props} />);
    fireEvent.click(first(container, '.ov-resume-btn'));
    const more = queryOf(container, '.ov-btn-more', HTMLButtonElement);
    fireEvent.click(more);
    const earlier = queryOf(container, '.ov-earlier-btn', HTMLButtonElement);
    fireEvent.click(earlier);
    expect(props.onResume).toHaveBeenCalledTimes(1);
    expect(props.onMore).toHaveBeenCalledWith(more);
    expect(props.onEarlier).toHaveBeenCalledWith(earlier);
  });

  test('a card with no preview, a hidden CLI and Resume under way shows them so', () => {
    const { container } = render(<ClosedCard {...closedProps({ preview: '', cliHidden: true, earlierHidden: true, resumeDisabled: true })} />);
    expect(container.querySelector<HTMLElement>('.ov-preview-text')?.hidden).toBe(true);
    expect(container.querySelector<HTMLElement>('.ov-chip-cli')?.hidden).toBe(true);
    expect(container.querySelector<HTMLElement>('.ov-earlier-btn')?.hidden).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('.ov-resume-btn')?.disabled).toBe(true);
  });

  test('the "+ N older" card is its label', () => {
    const { container } = render(
      <div>
        <OlderCard label="+ 3 older" />
      </div>,
    );
    expect(container.textContent).toBe('+ 3 older');
  });
});

describe('the group buttons and the hand tool', () => {
  test('+ and ⋯ hand their button on, and the click stays on the button (the header folds on a click)', () => {
    const onNew = vi.fn();
    const onMore = vi.fn();
    const header = vi.fn();
    const { container } = render(
      <div onClick={header}>
        <GroupActions newIcon={SVG('plus')} moreIcon={SVG('dots')} onNew={onNew} onMore={onMore} />
      </div>,
    );
    const plus = queryOf(container, '.ov-group-new', HTMLButtonElement);
    const dots = queryOf(container, '.ov-group-more', HTMLButtonElement);
    fireEvent.click(plus);
    fireEvent.click(dots);
    expect(onNew).toHaveBeenCalledWith(plus);
    expect(onMore).toHaveBeenCalledWith(dots);
    expect(header).not.toHaveBeenCalled();
    expect(plus.getAttribute('aria-label')).toBe('New session');
    expect(dots.getAttribute('aria-label')).toBe('More');
  });

  test('the hand tool is one svg with its four strokes', () => {
    const { container } = render(<PanIcon />);
    expect(container.querySelectorAll('svg path')).toHaveLength(4);
  });
});

function panelProps(more: Partial<OverviewPanelProps> = {}): OverviewPanelProps {
  const list = (...pairs: [string, string][]): [string, string][] => pairs;
  return {
    statusFilters: list(['all', 'All'], ['running', 'Running']),
    pinFilters: list(['all', 'All']),
    periods: list(['any', 'Any time']),
    layouts: list(['grid-fit', 'Grid']),
    sorts: list(['recent', 'Recent']),
    groups: list(['none', 'None']),
    clis: list(['claude', 'Claude'], ['terminal', 'Terminal']),
    place: { all: 'All places', projects: [['p1', 'Alpha']], folders: [['/demo/a', 'a']] },
    limits: { n: ['1', '20'], cols: ['1', '8'], rows: ['1', '6'], cardWidth: ['200', '800'], cardHeight: ['150', '600'] },
    ...more,
  };
}

describe('the panel', () => {
  test('lists the choices it is given, with a group each for the projects and the folders', () => {
    const { container } = render(<OverviewPanel {...panelProps()} />);
    expect(container.querySelectorAll('.ovp-status option')).toHaveLength(2);
    expect(container.querySelectorAll('.ovp-cli input')).toHaveLength(2);
    expect(container.querySelector('.ovp-place optgroup[label="Projects"] option')?.textContent).toBe('Alpha');
    expect(container.querySelector('.ovp-place optgroup[label="Folders"] option')?.textContent).toBe('a');
    expect(container.querySelector('.ovp-place > option')?.textContent).toBe('All places');
    expect(container.querySelector<HTMLInputElement>('.ovp-cols')?.max).toBe('8');
    expect(container.querySelector<HTMLInputElement>('.ovp-card-width')?.min).toBe('200');
    expect(container.querySelectorAll('.ovp-seg')).toHaveLength(3);
    expect(container.querySelectorAll('.ovp-seg[data-pref="fit"] button')).toHaveLength(2);
  });

  test('a project page has no project or folder to place sessions by', () => {
    const { container } = render(<OverviewPanel {...panelProps({ place: { all: 'All', projects: [], folders: [] } })} />);
    expect(container.querySelector('.ovp-place optgroup')).toBeNull();
  });
});
