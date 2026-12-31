// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pure helpers of the Git Graph tab (unit-tested directly; no DOM): the Find
// widget's matcher, the Escape priority, the right-click target reader.
// Ported 1:1 from project-git-graph-view.js.
import type { GgRow } from './types';
import { gitGraphRefName } from './render';
import { pageDeps } from './page-deps';
import { textOr } from '../../../common/unknown-values';

/**
 * Case-sensitive/-insensitive substring match across message/date/author/hash/branch/tag;
 * with several repositories, their names too (nameOf: what the History calls one, by its path).
 */
export function gitGraphFindMatches(rows: GgRow[], query: string, caseSensitive: boolean, nameOf: (path: string) => string = (path) => pageDeps.pathBasename(path)): number[] {
  if (!query) return [];
  const q = caseSensitive ? query : query.toLowerCase();
  const norm = (v: unknown): string => (caseSensitive ? textOr(v) : textOr(v).toLowerCase());
  const matches: number[] = [];
  rows.forEach((row, index) => {
    const refNames = [...(row.refs?.heads || []).map(gitGraphRefName), ...(row.refs?.remotes || []).map((r) => r.name), ...(row.refs?.tags || []).map(gitGraphRefName)];
    // A History of several repositories: the repository's name and the hash git knows count too.
    const repoName = row.repoPath ? nameOf(row.repoPath) : '';
    const haystacks = [row.subject, row.authorDate, row.commitDate, row.authorName, row.hash, row.sha, repoName, ...refNames];
    if (haystacks.some((h) => norm(h).includes(q))) matches.push(index);
  });
  return matches;
}

/** The closers Escape tries, each returning true if it closed something. */
export interface GgEscapeHooks {
  closeDialog?: () => boolean;
  closeMenu?: () => boolean;
  closeDetails?: () => boolean;
  closeFind?: () => boolean;
}

/**
 * Escape → dialog, then context menu, then Commit Details/Comparison view, in
 * that priority order. `hooks` are the closers for whichever
 * of those is actually open; each returns true if it closed something.
 */
export function gitGraphHandleEscapePriority(hooks: GgEscapeHooks): 'dialog' | 'menu' | 'details' | 'find' | null {
  if (hooks.closeDialog && hooks.closeDialog()) return 'dialog';
  if (hooks.closeMenu && hooks.closeMenu()) return 'menu';
  if (hooks.closeDetails && hooks.closeDetails()) return 'details';
  if (hooks.closeFind && hooks.closeFind()) return 'find';
  return null;
}

export function gitGraphIsEditableTarget(target: (EventTarget & Partial<Pick<HTMLElement, 'tagName' | 'isContentEditable'>>) | null | undefined): boolean | undefined {
  if (!target) return false;
  const el = target;
  const tag = (el.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || el.isContentEditable;
}

/** What the frozen data-gg-* contract carries: the closest carrying element and its attributes. */
export interface GgTargetData {
  el: Element;
  kind: string | null;
  hash: string | null;
  refName: string | null;
  remote: string | null;
  refType: string | null;
  filePath: string | null;
}

/** An attribute of the contract: null when the element lacks it or it is empty. */
const attribute = (value: string | undefined): string | null => value || null;

/** Reads the frozen data-gg-* contract off the closest carrying element. */
export function gitGraphReadTargetData(target: Element | null | undefined): GgTargetData | null {
  const el = target && typeof target.closest === 'function' ? target.closest<Element & { dataset?: DOMStringMap }>('[data-gg-kind]') : null;
  if (!el) return null;
  const ds: DOMStringMap = el.dataset || {};
  return {
    el,
    kind: attribute(ds.ggKind),
    hash: attribute(ds.ggHash),
    refName: attribute(ds.ggRefName),
    remote: attribute(ds.ggRemote),
    refType: attribute(ds.ggRefType),
    filePath: attribute(ds.ggFilePath),
  };
}
