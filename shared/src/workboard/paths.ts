// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// paths.ts — the files a board names, by their path from a folder of the project.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Check } from './fields';

/** A path from a folder of the project: never one that leads out of it. */
const projectPath: Check = (value, at) => {
  const isInside = typeof value === 'string' && value.length > 0 && value.length <= 1000 && !/^(?:[\\/]|[A-Za-z]:)/.test(value) && !value.split(/[\\/]/).includes('..') && !value.includes('\0');
  return isInside ? null : `${at} must be a path inside the project's folder`;
};

/** What a board, a diagram or a layout kept as a file ends in (file.ts). */
const BOARD_EXT = '.workboard.json';

export { BOARD_EXT, projectPath };
