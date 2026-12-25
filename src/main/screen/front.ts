// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which window is of the app that is named, and whether it is as the user works
// in it: in front, and with nothing of Axiboard over it.

import { touches } from './areas';
import type { SeenWindow } from './eyes';
import { isNamed, isNameless } from './names';

export const hasName = ({ app, program }: SeenWindow, name: string): boolean => isNamed(app, name) || isNamed(program ?? '', name);

/** The first of the app with this whole name. */
export const windowOfApp = (windows: readonly SeenWindow[], app: string): SeenWindow | null =>
  windows.find(window => !window.isOurs && !isNameless(window) && hasName(window, app)) ?? null;

/** Why a window is not looked at yet: another one is in front, or one of Axiboard's is over it. */
export type NotYet = 'behind' | 'covered';
/** The window, once it is as the user works in it; before that, why it is not. */
export type InFront = { window: SeenWindow; why: null } | { window: null; why: NotYet };

const not = (why: NotYet): InFront => ({ window: null, why });

/** `isSign`: whether it is a window of Axiboard's that never takes the keyboard, by the system's number of it: it stays over all the others, and is in nobody's way. */
export function inFront(all: readonly SeenWindow[], app: string, isSign: (id: string) => boolean): InFront {
  const windows = all.filter(({ id }) => !isSign(id));
  // The bars of a desktop are windows too, and have no title.
  const front = windows.find(({ isActive }) => isActive) ?? windows.find(({ title }) => title);
  const window = windowOfApp(windows, app);
  if (!front || !window || windowOfApp([front], app) === null) return not('behind');
  const over = windows.slice(0, windows.indexOf(window));
  return over.some(({ isOurs, area }) => isOurs && touches(area, window.area)) ? not('covered') : { window, why: null };
}
