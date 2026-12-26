// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the scenarios of the Git Graph dialogs goldens are made of (dialogs.scenarios.ts).
/// <reference types="node" />
import path from 'node:path';

export const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r12b/__goldens__');

/** What a test gets of the dialogs module: its functions and constants by their global names. */
export type Dialogs = Record<string, unknown>;

export interface Ctx {
  /** Things the scenario's callbacks recorded. */
  log: unknown[];
  /** The params every dialog shares (projectId, folderPath, refresh), plus `more`. */
  params(more?: Record<string, unknown>): Record<string, unknown>;
}

export type Responder = ((params: unknown, n: number) => unknown) | Record<string, unknown> | null;

export type Step =
  | { type: [selector: string, text: string] }
  | { check: [selector: string, checked: boolean] }
  | { select: [selector: string, value: string] }
  | { click: string }
  | { key: string; target?: string; init?: KeyboardEventInit }
  | { confirm: boolean }
  | { release: true }
  | { flush: true };

export interface Scenario {
  open(d: Dialogs, ctx: Ctx): unknown;
  /** window.api.runGitGraphAction results by action id; a function gets (params, call number of that action). */
  responses?: Record<string, Responder>;
  steps?: Step[];
}

export const REMOTES = [{ name: 'origin' }, { name: 'backup' }];

export const call = (d: Dialogs, name: string, ...args: unknown[]): unknown => {
  const fn = d[name];
  if (typeof fn !== 'function') throw new Error(`no ${name}`);
  return Reflect.apply(fn, undefined, args);
};
export const show = (name: string, more: Record<string, unknown> = {}) => (d: Dialogs, ctx: Ctx) => call(d, name, ctx.params(more));

export const PRIMARY = '.gg-dialog-primary';
export const CANCEL = '.gg-dialog-cancel';
export const primary: Step = { click: PRIMARY };
