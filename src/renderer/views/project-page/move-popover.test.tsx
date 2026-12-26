// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// move-popover.ts: the popover of the Sessions tab's Move button: the open one, closing it on a press outside, and the menu it shows.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  const call = { showContextMenu: vi.fn<(items: MenuItem[], at: { anchor: Element }) => void>() };
  return { own: spyBag('closeProjectPopover'), more: spyBag('sessionMoveItems'), call };
});

vi.mock('./shell-page', () => ({ call: bags.call }));
vi.mock('./tabs-calls', () => ({ own: bags.own }));
vi.mock('./tabs-page', () => ({ more: bags.more }));

import type { MenuItem } from '../../ui/context-menu';
import { closeProjectPopover, dismissProjectPopover, projectPopoverState, showMovePopover } from './move-popover';
import type { PSession } from './tabs-page';
import { partly } from '../../../../testing/stand-in';

const { own, more, call } = bags;
let popover: HTMLElement;
let anchor: HTMLElement;

/** A press on `target`, as the event the document hears. */
function pressOn(target: EventTarget): Event {
  const event = new Event('pointerdown');
  target.dispatchEvent(event);
  return event;
}

function openPopover(): void {
  popover = document.createElement('div');
  anchor = document.createElement('button');
  document.body.append(popover, anchor);
  projectPopoverState().set({ element: popover, anchor });
}

beforeEach(() => {
  vi.resetAllMocks();
  document.body.replaceChildren();
});

afterEach(() => {
  projectPopoverState().set(null);
});

describe('the open popover', () => {
  test('is kept and read through its state, and is none at first', () => {
    expect(projectPopoverState().get()).toBeNull();
    openPopover();
    expect(projectPopoverState().get()).toEqual({ element: popover, anchor });
  });

  test('closeProjectPopover removes it and forgets it, and does nothing when none is open', () => {
    closeProjectPopover();
    openPopover();
    const remove = vi.spyOn(document, 'removeEventListener');
    closeProjectPopover();
    expect(popover.isConnected).toBe(false);
    expect(projectPopoverState().get()).toBeNull();
    expect(remove).toHaveBeenCalledWith('pointerdown', dismissProjectPopover);
  });
});

describe('dismissProjectPopover', () => {
  test('closes the popover for a press outside it and its anchor', () => {
    openPopover();
    const outside = document.createElement('div');
    document.body.append(outside);
    dismissProjectPopover(pressOn(outside));
    expect(own.closeProjectPopover).toHaveBeenCalledTimes(1);
  });

  test('keeps it for a press inside it or on its anchor, or when none is open', () => {
    dismissProjectPopover(pressOn(document.body));
    openPopover();
    dismissProjectPopover(pressOn(popover));
    dismissProjectPopover(pressOn(anchor));
    expect(own.closeProjectPopover).not.toHaveBeenCalled();
  });
});

describe('showMovePopover', () => {
  const session = partly<PSession>({ sessionId: 's1' });

  test('shows the move menu of the session under the button', () => {
    const items = [{ label: 'Alpha' }];
    more.sessionMoveItems.mockReturnValue(items);
    const button = document.createElement('button');
    showMovePopover(session, button);
    expect(more.sessionMoveItems).toHaveBeenCalledWith(session);
    expect(call.showContextMenu).toHaveBeenCalledWith(items, { anchor: button });
  });

  test('says there is no project when the menu has none to move to', () => {
    more.sessionMoveItems.mockReturnValue([]);
    showMovePopover(session, document.createElement('button'));
    const [items] = must(call.showContextMenu.mock.calls[0]);
    expect(items).toEqual([{ label: 'No projects yet. Create one from the Projects tab.', disabled: true }]);
  });
});
