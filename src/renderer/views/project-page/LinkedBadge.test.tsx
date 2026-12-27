// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "N sessions" badge of a plan item: nothing without a linked session, a click opens the only session or lists
// several in a menu, as a React element and as the element of its own the legacy builder returned.
import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { MenuItem } from '../../ui/menu-model';

const h = vi.hoisted(() => ({
  linked: [] as Array<{ session: { sessionId: string; title: string }; link: { kind: string; at: number | string; file: string; itemText: string; sessionId: string } }>,
  selectSession: vi.fn(),
  showContextMenu: vi.fn<(rows: MenuItem[], options: { anchor: Element }) => void>(),
}));

vi.mock('./tabs-calls', () => ({ own: { linkedSessions: () => h.linked } }));
vi.mock('./shell-page', () => ({ call: { sessionTitle: (session: { title: string }) => session.title, showContextMenu: h.showContextMenu } }));
vi.mock('./tabs-page', () => ({ more: { selectSession: h.selectSession, cliIcon: (session: { sessionId: string }, size: number) => `icon:${session.sessionId}:${size}` } }));
vi.mock('../../ui/utils', () => ({ formatDate: (date: Date) => `d${date.getTime()}` }));

import { LinkedBadge, linkedBadge } from './LinkedBadge';
import type { ShellProject } from './shell-state';
import { must, pick } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1' });
const entry = (id: string, title: string, kind: string, at: number | string) => ({
  session: { sessionId: id, title },
  link: { file: 'plan.md', itemText: 'x', sessionId: id, kind, at },
});

beforeEach(() => {
  h.linked = [];
  h.selectSession.mockReset();
  h.showContextMenu.mockReset();
});

describe('LinkedBadge', () => {
  test('nothing when no known session worked on the item', () => {
    const view = render(<LinkedBadge data={null} kind="plan" text="x" />);
    expect(view.container.innerHTML).toBe('');
    expect(linkedBadge(project, null, 'plan', 'x')).toBeNull();
  });

  test('one session: the text, the title, and a click opens it without bubbling', () => {
    h.linked = [entry('s1', 'Fix login', 'started', 5)];
    const onParent = vi.fn();
    const view = render(
      <div onClick={onParent}>
        <LinkedBadge data={null} kind="plan" text="x" />
      </div>,
    );
    const button = pick(view.container, 'button');
    expect(button.textContent).toBe('1 session');
    expect(button.title).toBe('Fix login');
    fireEvent.click(button);
    expect(h.selectSession).toHaveBeenCalledWith(must(h.linked.at(0)).session);
    expect(h.showContextMenu).not.toHaveBeenCalled();
    expect(onParent).not.toHaveBeenCalled();
  });

  test('several sessions: a menu with each, started or ticked, and the button as its anchor', () => {
    h.linked = [entry('s1', 'Fix login', 'started', 5), entry('s2', 'Review', 'ticked', '2026-01-02T00:00:00Z')];
    const view = render(<LinkedBadge data={null} kind="plan" text="x" />);
    const button = pick(view.container, 'button');
    expect(button.textContent).toBe('2 sessions');
    expect(button.title).toBe('Fix login\nReview');
    fireEvent.click(button);
    const [rows, options] = must(h.showContextMenu.mock.calls.at(0));
    expect(options.anchor).toBe(button);
    expect(rows[0]).toEqual({ head: 'Sessions that worked on this' });
    expect(rows[1]).toMatchObject({ label: 'Fix login', icon: 'icon:s1:13', hint: 'started · d5' });
    expect(rows[2]).toMatchObject({ label: 'Review', icon: 'icon:s2:13', hint: `ticked · d${new Date('2026-01-02T00:00:00Z').getTime()}` });
    must(must(rows.at(2)).onClick)();
    expect(h.selectSession).toHaveBeenCalledWith(must(h.linked.at(1)).session);
  });
});

describe('linkedBadge', () => {
  test('a button of its own with the text and the title, a click opens the only session', () => {
    h.linked = [entry('s1', 'Fix login', 'started', 5)];
    const badge = must(linkedBadge(project, null, 'plan', 'x'));
    expect(badge.tagName).toBe('BUTTON');
    expect(badge.type).toBe('button');
    expect(badge.className).toBe('ws-plan-links');
    expect(badge.title).toBe('Fix login');
    expect(badge.textContent).toBe('1 session');
    const parent = document.createElement('div');
    const onParent = vi.fn();
    parent.addEventListener('click', onParent);
    parent.appendChild(badge);
    badge.click();
    expect(h.selectSession).toHaveBeenCalledWith(must(h.linked.at(0)).session);
    expect(onParent).not.toHaveBeenCalled();
  });

  test('several sessions: the click lists them in a menu anchored on the button', () => {
    h.linked = [entry('s1', 'A', 'started', 1), entry('s2', 'B', 'ticked', 2)];
    const badge = must(linkedBadge(project, null, 'plan', 'x'));
    expect(badge.textContent).toBe('2 sessions');
    badge.click();
    const [rows, options] = must(h.showContextMenu.mock.calls.at(0));
    expect(rows).toHaveLength(3);
    expect(options.anchor).toBe(badge);
  });
});
