// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page around the settings for their goldens (settings.golden.test.tsx and settings-data.golden.test.tsx): the
// view's functions and the dialogs are stand-ins that record, and how a case is run and compared with its golden.
/// <reference types="node" />
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../../ui/utils';
import * as settings from './settings';
import { pageDeps } from '../page-deps';
import { answerWith, golden, invoke, isPromise } from '../../../../../testing/git-graph/kit';
import { plain } from './settings.scenarios';

const require = createRequire(import.meta.url);

type Json = Record<string, unknown>;

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r12b/__goldens__');

/** A function of settings.ts, by name. */
export const call = (name: string, ...args: unknown[]): unknown => invoke(settings, name, ...args);

/** What the stand-ins record, and what they answer. */
export const rec = {
  calls: [] as unknown[][],
  apiAnswers: {} as Record<string, unknown>,
  dialogAnswers: {} as Record<string, unknown>,
  consoleErrors: [] as unknown[][],
  active: true,
};

const DIALOGS = ['gitGraphShowAddRemoteDialog', 'gitGraphShowEditRemoteDialog', 'gitGraphShowDeleteRemoteDialog', 'gitGraphShowFetchRemoteDialog', 'gitGraphShowUserDetailsDialog', 'gitGraphShowIssueLinkingDialog', 'gitGraphShowPullRequestConfigDialog', 'gitGraphShowTrustRepoConfigDialog'];

export function setPage(opts: { multi?: boolean; noPlain?: boolean; noDialogs?: boolean; noDetails?: boolean } = {}) {
  Reflect.set(window, 'escapeHtml', escapeHtml);
  Reflect.set(window, 'escapeAttr', escapeAttr);
  Reflect.set(window, 'pathBasename', (p: string) => (p || '').split('/').filter(Boolean).pop() || '');
  Reflect.set(window, 'gitGraphIcon', (name: string, size: number) => `<i class="ic ic-${name}" data-size="${size}"></i>`);
  Reflect.set(window, 'gitGraphApi', (name: string, ...args: unknown[]) => {
    rec.calls.push(['gitGraphApi', name, plain(args)]);
    const answer = rec.apiAnswers[name];
    const value = answerWith(answer, args);
    if (isPromise(value)) return value;
    return Promise.resolve(value === undefined ? { ok: true } : value);
  });
  for (const name of ['gitGraphPaint', 'gitGraphPaintDetailsOnly', 'gitGraphLoadGraph', 'gitGraphToggleSettings']) {
    Reflect.set(window, name, (...args: unknown[]) => {
      rec.calls.push([name, plain(args.slice(2))]);
    });
  }
  Reflect.set(window, 'gitGraphStillActive', () => rec.active);
  Reflect.set(window, 'gitGraphIsMulti', opts.multi ? () => true : undefined);
  if (opts.noPlain) Reflect.deleteProperty(window, 'gitGraphPlainHash');
  else Reflect.set(window, 'gitGraphPlainHash', (key: string) => key.replace(/^r\d+:/, ''));
  Reflect.set(window, 'gitGraphDetailsView', opts.noDetails ? undefined : (state: Json) => state.detailsSlice || state);
  Reflect.set(window, 'gitGraphDetailsRepoPath', opts.noDetails ? undefined : (state: Json) => state.detailsPath || state.selectedRepo);
  for (const name of DIALOGS) {
    if (opts.noDialogs) Reflect.deleteProperty(window, name);
    else
      Reflect.set(window, name, (...args: unknown[]) => {
        rec.calls.push([name, plain(args)]);
        return Promise.resolve(rec.dialogAnswers[name]);
      });
  }
}

const origConsoleError = console.error;

/** The page of the settings for the tests of a `describe`: set up before them, taken down after. */
export function installSettingsPage(): void {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 0, 1, 12));
    rec.consoleErrors = [];
    console.error = (...args: unknown[]) => {
      rec.consoleErrors.push(args);
    };
    setPage();
    // The settings ask the page through page-deps.ts: the scenario's window is the page. A dialog it lacks is declined
    // (null: not there), a page without the plain hash keeps the key, without the details view the state itself, and not several repositories.
    const { bindPageDeps, pageLacking } = require('../../../../../testing/page-deps.js') as {
      bindPageDeps: (deps: object, source?: () => unknown) => () => void;
      pageLacking: (holder: () => unknown, fallbacks: Record<string, unknown>) => () => unknown;
    };
    bindPageDeps(
      pageDeps,
      pageLacking(() => window, {
        gitGraphPlainHash: (hash: string) => hash,
        gitGraphDetailsView: (state: unknown) => state,
        gitGraphDetailsRepoPath: (state: { selectedRepo?: string }) => state.selectedRepo,
        gitGraphIsMulti: () => false,
        ...Object.fromEntries(DIALOGS.map((name: string) => [name, null])),
      }),
    );
  });
  afterAll(() => {
    vi.useRealTimers();
    console.error = origConsoleError;
    for (const name of ['escapeHtml', 'escapeAttr', 'pathBasename', 'gitGraphIcon', 'gitGraphApi', 'gitGraphPaint', 'gitGraphPaintDetailsOnly', 'gitGraphLoadGraph', 'gitGraphToggleSettings', 'gitGraphStillActive', 'gitGraphIsMulti', 'gitGraphPlainHash', 'gitGraphDetailsView', 'gitGraphDetailsRepoPath', ...DIALOGS])
      Reflect.deleteProperty(window, name);
    document.body.innerHTML = '';
  });
}

const skip = !!golden.missingDeps();

/** A case of the settings, compared with its golden (testing/golden/r12b/__goldens__/settings-<name>.json). */
export function settingsCase(name: string, run: () => unknown, page: Parameters<typeof setPage>[0] = {}): void {
  test.skipIf(skip)(name, async () => {
    rec.calls = [];
    rec.consoleErrors = [];
    rec.apiAnswers = {};
    rec.dialogAnswers = {};
    rec.active = true;
    document.body.innerHTML = '';
    setPage(page);
    const value = plain(await run());
    golden.matchGolden(`settings-${name}`, value, { dir: GOLDENS });
    expect(value).toBeTruthy();
  });
}
