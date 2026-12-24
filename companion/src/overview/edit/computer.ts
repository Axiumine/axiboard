// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Direction, Items } from '@axiboard/shared/overview/edit';

// What composing an Overview takes on a computer besides what a phone has: the keys, the mouse and the page (computer.web.ts).

/** What the keys do on a widget, and anywhere in the editor. */
export type EditKeys = {
  items: Items;
  onArrow: (id: string, to: Direction, isShift: boolean) => void;
  onRemove: (id: string) => void;
  /** Enter, on a widget itself. */
  onPick: (id: string) => void;
  onUndo: () => void;
  onRedo: () => void;
};

/** The editor, and a widget in it, as the page of a computer finds them. */
export const EDITOR = 'overview-editor';
export const widgetNode = (id: string): string => `overview-widget-${id}`;

/** What is in a view with these is not read by a screen reader; on a computer it takes no focus either. */
export const INERT: object = { importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true };

/** What a widget of the grid is for a screen reader: a tap opens its size. */
export const WIDGET_ROLE: object = { accessibilityRole: 'button' };

/** Whether a dialog is over the page. On a phone it is a window of its own, and Back is its own. */
export const isUnderDialog = (): boolean => false;

/** The keys while the editor is in view and nothing is held. */
export function useEditKeys(_isOn: boolean, _keys: EditKeys): void {}

/** While a widget is held the finger that holds it does not scroll the page. */
export function useStillPage(_isHeld: boolean): void {}
