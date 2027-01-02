// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's menus tell from what they are given alone: what is selected, checked out or droppable, and the
// data-gg-* attributes of the element clicked. A leaf: it imports no module of the view but for types.
import { isList } from '../../../../common/unknown-values';
import { isKeySet } from './menu-values';
import type { MenuCtx } from './menu-types';

export { commitDropVisible as gitGraphCommitDropVisible } from '../../../../../shared/src/git-graph-actions';

export function gitGraphIsBranchSelected(selectedBranchKeys: unknown, key: string | undefined): boolean {
  if (selectedBranchKeys === 'all') return true;
  if (!selectedBranchKeys) return false;
  if (isKeySet(selectedBranchKeys)) return selectedBranchKeys.has(key);
  if (isList(selectedBranchKeys)) return selectedBranchKeys.includes(key);
  return false;
}

export function gitGraphIsHeadCommit(ctx: MenuCtx): boolean {
  return !!(ctx.head && ctx.commit && ctx.head.hash && ctx.head.hash === ctx.commit.hash);
}

export function gitGraphIsCurrentBranchTip(ctx: MenuCtx): boolean {
  return !!(ctx.head && ctx.head.branch && ctx.commit && ctx.head.hash === ctx.commit.hash);
}

export function gitGraphClosestAttr(el: Element | null | undefined, attr: string): string | null {
  let node: Element | null | undefined = el;
  while (node && typeof node.getAttribute === 'function') {
    const value = node.getAttribute(attr);
    if (value != null) return value;
    node = node.parentElement;
  }
  return null;
}

export interface TargetAttrs {
  kind: string | null;
  hash: string | null;
  refName: string | null;
  remote: string | null;
  refType: string | null;
  filePath: string | null;
}

export function gitGraphReadTargetAttrs(el: Element | null | undefined): TargetAttrs {
  return {
    kind: gitGraphClosestAttr(el, 'data-gg-kind'),
    hash: gitGraphClosestAttr(el, 'data-gg-hash'),
    refName: gitGraphClosestAttr(el, 'data-gg-ref-name'),
    remote: gitGraphClosestAttr(el, 'data-gg-remote'),
    refType: gitGraphClosestAttr(el, 'data-gg-ref-type'),
    filePath: gitGraphClosestAttr(el, 'data-gg-file-path'),
  };
}
