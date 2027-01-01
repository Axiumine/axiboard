// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A mouse press on a line that has buttons of its own, as the title of a pane or of a card.
import { MouseButton, type MouseEvent } from '@opentui/core';

// As numbers: the button of an event is one.
export const LEFT_BUTTON: number = MouseButton.LEFT;
export const RIGHT_BUTTON: number = MouseButton.RIGHT;

/** A click on a button is the button's alone: the line around it would take the press too. */
export const clicked =
  (run: () => void) =>
  (event: { readonly stopPropagation: () => void }): void => {
    event.stopPropagation();
    run();
  };

/** A press on the line: the right button asks for the menu. */
export const pressed =
  (onPress: () => void, onMenu: () => void) =>
  (event: MouseEvent): void => {
    if (event.button === RIGHT_BUTTON) onMenu();
    else onPress();
  };
