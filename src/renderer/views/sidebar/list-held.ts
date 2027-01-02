// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a list opened over the page waits for before it closes: a menu, a choice or a dialog opened from it.
import { openContextMenu } from '../../ui/context-menu';
import { MENU_CLASSES } from '../../ui/overlay-target';

const ABOVE = [...MENU_CLASSES.map((name) => `.${name}`), '[class*="-popover"]', '[class*="-overlay"]', 'dialog[open]'].map((each) => `${each}:not([hidden])`).join(', ');

const isSeen = (element: Element): boolean => element.getClientRects().length > 0;

export const isListHeld = (): boolean => openContextMenu() !== null || [...document.querySelectorAll(ABOVE)].some(isSeen);
