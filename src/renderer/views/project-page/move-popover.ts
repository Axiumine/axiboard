// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The popover the Sessions tab's Move button used to open, kept as the legacy kept it: the state
// (`openProjectPopover`, a page value the legacy page held) says which one is open, a press outside it
// and its anchor closes it, and the Move button itself shows the same menu the Projects tab uses.
import { call } from './shell-page';
import { own } from './tabs-calls';
import { more } from './tabs-page';
import type { PSession } from './tabs-page';
import { nodeOf } from '../../ui/event-target';

export interface OpenPopover {
  element: HTMLElement;
  anchor: HTMLElement;
}

/** The popover that is open now (the state the legacy page value `openProjectPopover` held). */
let openPopoverState: OpenPopover | null = null;
const openPopover = {
  get: (): OpenPopover | null => openPopoverState,
  set: (value: OpenPopover | null): void => {
    openPopoverState = value;
  },
};

/** The open popover, and a way to set it (the page value `openProjectPopover` of the tests' page: testing/page-names/views/projects/helpers-island.ts). */
export function projectPopoverState(): { get(): OpenPopover | null; set(value: OpenPopover | null): void } {
  return openPopover;
}

export function closeProjectPopover(): void {
  const open = openPopover.get();
  if (open) {
    open.element.remove();
    document.removeEventListener('pointerdown', dismissProjectPopover as EventListener);
    openPopover.set(null);
  }
}

export function dismissProjectPopover(event: Event): void {
  const open = openPopover.get();
  if (!open) return;
  const pressed = nodeOf(event.target);
  if (open.element.contains(pressed) || open.anchor.contains(pressed)) return;
  own.closeProjectPopover();
}

/** The Sessions tab's Move button: the same menu the Projects tab uses. */
export function showMovePopover(session: PSession, anchor: Element): void {
  const items = more.sessionMoveItems(session);
  if (!items.length) items.push({ label: 'No projects yet. Create one from the Projects tab.', disabled: true });
  call.showContextMenu(items, { anchor });
}
