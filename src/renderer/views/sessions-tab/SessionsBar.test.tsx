// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar under a project's tabs: the Chat / Terminal / Cards switch, the Add to split button, the cards' tools and Stop N running.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { SessionsBar, SessionsViewPopover, initialSessionsBarState } from './SessionsBar';
import type { SessionsBarActions, SessionsBarState } from './SessionsBar';
import { instance, must } from '../../../../testing/must';

afterEach(cleanup);

const SORTS = [
  ['recent', 'Recent'],
  ['name', 'Name'],
] as const;

function actions(): { [K in keyof SessionsBarActions]: Mock<SessionsBarActions[K]> } {
  return {
    onSegClick: vi.fn<SessionsBarActions['onSegClick']>(),
    onAdd: vi.fn<SessionsBarActions['onAdd']>(),
    onSort: vi.fn<SessionsBarActions['onSort']>(),
    onDir: vi.fn<SessionsBarActions['onDir']>(),
    onView: vi.fn<SessionsBarActions['onView']>(),
    onResort: vi.fn<SessionsBarActions['onResort']>(),
    onStop: vi.fn<SessionsBarActions['onStop']>(),
  };
}

const bar = (state: Partial<SessionsBarState> = {}, handlers = actions()) => {
  const full: SessionsBarState = { ...initialSessionsBarState(SORTS), ...state };
  return { handlers, ...render(<SessionsBar state={full} actions={handlers} />) };
};

test('a bar that was not refreshed yet has no pressed state, no sort choices and a hidden Stop', () => {
  const { container } = bar({ sortChoices: null });
  expect(container.querySelector('[data-mode="terminal"]')?.getAttribute('aria-pressed')).toBeNull();
  expect(container.querySelectorAll('.ax-sort option')).toHaveLength(0);
  expect(container.querySelector<HTMLElement>('.ax-stop')?.hidden).toBe(true);
  expect(container.querySelector<HTMLElement>('.ax-badge')?.hidden).toBe(true);
});

test('the view on screen is the pressed one', () => {
  const { container } = bar({ mode: 'cards' });
  const pressed = [...container.querySelectorAll('.ax-seg button')].map((b) => `${b.getAttribute('data-mode')}:${b.getAttribute('aria-pressed')}:${b.className}`);
  expect(pressed).toEqual(['chat:false:', 'terminal:false:', 'cards:true:active']);
  expect([...container.querySelectorAll('.ax-sort option')].map((o) => o.textContent)).toEqual(['Recent', 'Name']);
});

test('Chat says why it is off, and a click in the switch goes to the handler', () => {
  const { container, handlers } = bar({ mode: 'terminal', chatDisabledReason: 'No agent here' });
  const chat = container.querySelector<HTMLButtonElement>('[data-mode="chat"]');
  expect(chat?.disabled).toBe(true);
  expect(chat?.title).toBe('No agent here');
  fireEvent.click(screen.getByText('Terminal'));
  expect(handlers.onSegClick).toHaveBeenCalledTimes(1);
  expect(container.querySelector<HTMLButtonElement>('[data-mode="chat"]')?.title).not.toBe('');
});

test('Chat has its own title when it is on', () => {
  const { container } = bar({ mode: 'chat' });
  expect(container.querySelector<HTMLButtonElement>('[data-mode="chat"]')?.title).toBe('The conversation of the session in focus, as a chat');
  expect(container.querySelector<HTMLButtonElement>('[data-mode="chat"]')?.disabled).toBe(false);
});

test('Add to split passes its own button and can be off', () => {
  const { handlers } = bar();
  fireEvent.click(screen.getByText('+ Add to split'));
  expect(handlers.onAdd).toHaveBeenCalledTimes(1);
  expect(instance(handlers.onAdd.mock.calls[0]?.[0], HTMLElement).className).toBe('ax-btn ax-add');
  cleanup();
  bar({ addDisabled: true });
  expect(screen.getByText('+ Add to split').hasAttribute('disabled')).toBe(true);
});

test("the cards' tools: Sort, Reverse order, Filter & view with its count, Re-sort", () => {
  const { container, handlers } = bar({ mode: 'cards', dirAsc: true, viewOpen: true, badgeHidden: false, badgeText: '3' });
  fireEvent.change(must(container.querySelector<HTMLSelectElement>('.ax-sort')), { target: { value: 'name' } });
  expect(handlers.onSort).toHaveBeenCalledWith('name');
  const dir = screen.getByRole('button', { name: 'Reverse order' });
  expect(dir.className).toBe('ax-icon-btn ax-dir active');
  expect(dir.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(dir);
  expect(handlers.onDir).toHaveBeenCalledTimes(1);
  const view = container.querySelector<HTMLButtonElement>('.ax-view');
  expect(view?.className).toBe('ax-btn ax-view active');
  expect(view?.getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelector('.ax-badge')?.textContent).toBe('3');
  fireEvent.click(must(view));
  expect(handlers.onView).toHaveBeenCalledWith(view);
  fireEvent.click(screen.getByText('Re-sort'));
  expect(handlers.onResort).toHaveBeenCalledTimes(1);
});

test("the cards' tools when the order is not reversed and the popover is shut", () => {
  const { container } = bar();
  expect(container.querySelector('.ax-dir')?.className).toBe('ax-icon-btn ax-dir');
  expect(container.querySelector('.ax-dir')?.getAttribute('aria-pressed')).toBe('false');
  expect(container.querySelector('.ax-view')?.className).toBe('ax-btn ax-view');
  expect(container.querySelector('.ax-view')?.getAttribute('aria-expanded')).toBe('false');
});

test('Stop N running shows its text and stops', () => {
  const { handlers } = bar({ stopHidden: false, stopText: 'Stop 2 running' });
  const stop = screen.getByText('Stop 2 running');
  expect(stop.hidden).toBe(false);
  fireEvent.click(stop);
  expect(handlers.onStop).toHaveBeenCalledTimes(1);
});

test('the popover hosts the panel in one box and hands it to its owner', () => {
  const panelRef = vi.fn();
  const { container } = render(<SessionsViewPopover panelRef={panelRef} />);
  expect(container.querySelector('.ovp-in-bar')).not.toBeNull();
  expect(panelRef).toHaveBeenCalledWith(container.querySelector('.ovp-in-bar'));
});

test('the search of the cards says what is searched, hands on what is typed, and is left alone while it is typed in', () => {
  const search = { read: vi.fn(() => 'login'), type: vi.fn() };
  const draw = (count: number) => <SessionsBar state={{ ...initialSessionsBarState(SORTS), mode: 'cards', badgeText: String(count) }} actions={actions()} search={search} />;
  const { rerender } = render(draw(0));
  const field = instance(screen.getByLabelText('Search sessions'), HTMLInputElement);
  expect(field.value).toBe('login');
  fireEvent.change(field, { target: { value: 'log' } });
  expect(search.type).toHaveBeenCalledWith('log');
  field.focus();
  rerender(draw(1));
  expect(field.value).toBe('log');
  field.blur();
  rerender(draw(2));
  expect(field.value).toBe('login');
});
