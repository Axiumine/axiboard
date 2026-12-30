// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page around the Git Graph menus for their goldens (menus.golden.test.tsx): the dialogs, the shared menu and
// window.api are stand-ins that record, the ctx the view builds, and how the items of a menu are written down.
import * as menus from './menus';
import type { GgMenuItem } from './menus';
import { answerWith, invoke, isPromise, isSet } from '../../../../../testing/git-graph/kit';
import { narrowed } from '../../../../common/narrow';
import { fieldsIn, isList, isObject } from '../../../../common/unknown-values';

/** What a builder gives: the items of a menu, every field of which an item may lack. */
const isItems = (value: unknown): value is GgMenuItem[] => isList(value) && value.every(isObject);
/** A builder of menus.ts, by name. */
export const call = (name: string, ...args: unknown[]): unknown => invoke(menus, name, ...args);
export const itemsOf = (name: string, ...args: unknown[]): GgMenuItem[] => narrowed(call(name, ...args), isItems, name);
/** The dispatch's: null for a target with no menu. */
export const itemsOrNone = (name: string, ...args: unknown[]): GgMenuItem[] | null => (call(name, ...args) === null ? null : itemsOf(name, ...args));

// --- The page around the menus: dialogs and the shared menu are stand-ins that record ---

export const DIALOGS = [
  'AddTag',
  'ApplyStash',
  'CheckoutCommit',
  'CheckoutRemoteBranch',
  'CherryPick',
  'CleanUntracked',
  'CreateBranch',
  'DeleteBranch',
  'DeleteRemoteBranch',
  'DeleteTag',
  'DropCommit',
  'DropStash',
  'FetchIntoLocalBranch',
  'Merge',
  'PopStash',
  'PullBranch',
  'PushBranch',
  'PushTag',
  'Rebase',
  'RenameBranch',
  'ResetFileToRevision',
  'ResetToCommit',
  'ResetUncommitted',
  'Revert',
  'StashCreateBranch',
  'StashPush',
  'TagDetails',
].map((name) => `gitGraphShow${name}Dialog`);
const ICON_NAMES = ['tag', 'branch', 'cherryPick', 'revert', 'merge', 'rebase', 'reset', 'stash', 'push', 'archive', 'check'];

/** What the stand-ins record. */
export const rec = { calls: [] as unknown[][] };

/** A value as data: functions as '[fn]', sets as lists. */
export const plain = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value === undefined ? null : value, (_key, v: unknown) => {
      if (typeof v === 'function') return '[fn]';
      if (isSet(v)) return { set: [...v] };
      return v;
    }),
  );

export function setPage(opts: { icons?: boolean; kn?: boolean; menu?: boolean } = {}) {
  for (const name of DIALOGS)
    Reflect.set(window, name, (params: unknown) => {
      rec.calls.push([name, plain(params)]);
      return `${name} done`;
    });
  Reflect.set(window, 'PICONS', opts.icons === false ? {} : Object.fromEntries(ICON_NAMES.map((n) => [n, (size?: number) => `<svg data-icon="${n}" data-size="${size}"></svg>`])));
  if (opts.menu === false) Reflect.deleteProperty(window, 'showContextMenu');
  else
    Reflect.set(window, 'showContextMenu', (items: GgMenuItem[], position: unknown) => {
      rec.calls.push(['showContextMenu', items.map((i) => i.label || i.head || (i.sep ? '---' : '?')), plain(position)]);
    });
  if (opts.kn)
    Reflect.set(window, 'knGitMenuItems', (ctx: { projectId?: string }, kind: string, commit?: { hash?: string }) => {
      rec.calls.push(['knGitMenuItems', kind, commit?.hash ?? null]);
      return [{ id: 'kn', label: `Knowledge ${kind}`, onClick: () => rec.calls.push(['kn click', ctx.projectId]) }];
    });
  else Reflect.deleteProperty(window, 'knGitMenuItems');
}

export function setApi(answers: Record<string, unknown> | null) {
  if (answers === null) {
    Reflect.set(window, 'api', undefined);
    return {};
  }
  const api: Record<string, unknown> = {};
  for (const [name, answer] of Object.entries(answers)) {
    api[name] = (...args: unknown[]) => {
      rec.calls.push([name, plain(args)]);
      const value = answerWith(answer, args);
      return isPromise(value) ? value : Promise.resolve(value);
    };
  }
  Reflect.set(window, 'api', api);
  return api;
}
export const writeApi = (extra: Record<string, unknown> = {}) => {
  // eslint-disable-next-line sonarjs/publicly-writable-directories -- a path the stand-in answers with: nothing is written there
  const api: Record<string, unknown> = { runGitGraphAction: { ok: true }, saveGitGraphArchive: { ok: true, path: '/tmp/x.zip' }, ...extra };
  Object.assign(setApi(api), {
    writeClipboard: (text: unknown) => {
      rec.calls.push(['writeClipboard', text]);
    },
    openExternal: (url: unknown) => {
      rec.calls.push(['openExternal', url]);
    },
  });
};

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** The ctx the view builds, with the callbacks recording what they are given. */
export function ctxOf(over: Record<string, unknown> = {}) {
  const note =
    (name: string) =>
    (...args: unknown[]) => {
      rec.calls.push([name, plain(args)]);
    };
  return {
    projectId: 'p1',
    folderPath: '/work/shop',
    refresh: note('refresh'),
    onActionError: note('onActionError'),
    head: { hash: 'h0', branch: 'main' },
    remotes: [
      { name: 'origin', url: 'https://github.com/acme/shop.git' },
      { name: 'fork', url: 'git@gitlab.com:me/shop.git' },
    ],
    defaultRemoteName: 'origin',
    defaultBranch: 'main',
    dialogDefaults: { merge: { squash: true }, addTag: { push: true }, createBranch: { checkout: true } },
    selectedBranchKeys: 'all',
    onSelectBranch: note('onSelectBranch'),
    onUnselectBranch: note('onUnselectBranch'),
    onColumnVisibilityChange: note('onColumnVisibilityChange'),
    onCommitsOrderChange: note('onCommitsOrderChange'),
    onOpenSourceControlView: note('onOpenSourceControlView'),
    onSelectForCompare: note('onSelectForCompare'),
    onCompare: note('onCompare'),
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a made-up commit hash of a test scenario, which is no secret
    isChecked: (hash: string) => hash === 'ticked',
    onViewDiff: note('onViewDiff'),
    onViewFileAtRevision: note('onViewFileAtRevision'),
    onViewDiffWithWorkingFile: note('onViewDiffWithWorkingFile'),
    onOpenFile: note('onOpenFile'),
    onMarkFileReviewed: note('onMarkFileReviewed'),
    ...over,
  };
}

/** The items as data, then each click: the calls it makes (the async ones awaited). */
export async function describeItems(items: GgMenuItem[] | null): Promise<unknown> {
  if (!items) return null;
  const out: unknown[] = [];
  for (const item of items) {
    const { onClick, ...fields } = item;
    const entry: Record<string, unknown> = { fields: plain(fields) };
    if (onClick) {
      rec.calls = [];
      try {
        const result = await onClick();
        await flush();
        entry.click = rec.calls;
        entry.result = plain(result);
      } catch (error) {
        entry.click = rec.calls;
        entry.threw = fieldsIn(error).name;
      }
    }
    out.push(entry);
  }
  rec.calls = [];
  return out;
}
