// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where Axiboard has the mouse and the keyboard. A version for everyone has
// them only on a system where a person tried them for real, on a computer of
// theirs. A test package and the source have them on every system, or nobody
// could try them.
//
// On a Mac the program that has them keeps the same rule by itself
// (hasHands, in mac/screen/source/Desk.swift): both change together.

import * as path from 'node:path';
import { fieldsOf } from '../../common/unknown-values';
import { isTestPackage } from '../test-package';

/** One more goes here once it was tried, and in test/hands-tried.test.js. On Linux it takes X11 too (screen-wiring.ts). */
const TRIED: readonly string[] = ['linux', 'darwin'];

const WHY = 'For now this works only on a Mac and on Linux with X11, so it stays off on this computer.';

/** The computer, and the program that runs: both are of `process`. */
export interface Here {
  platform: string;
  execPath: string;
}

/** Electron's own program runs the source. */
const isSource = (execPath: string): boolean => path.basename(execPath, path.extname(execPath)).toLowerCase() === 'electron';

/** Why there are none here yet, for the user; '' where they may be. */
export const whyNotTried = ({ platform, execPath }: Here = process): string => (TRIED.includes(platform) || isTestPackage(execPath) || isSource(execPath) ? '' : WHY);

/** The switches that are not for this computer yet, each with why. */
export function notHere(here?: Here): Readonly<Record<string, string>> {
  const axiboardUsesScreen = whyNotTried(here);
  return axiboardUsesScreen ? { axiboardUsesScreen } : {};
}

/** Whether the user turned them on. Where there are none it is off, whatever is saved. */
export const isActingOn = (settings: unknown, here?: Here): boolean => fieldsOf(settings).axiboardUsesScreen === true && !whyNotTried(here);
