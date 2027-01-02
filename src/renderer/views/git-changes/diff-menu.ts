// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The right-click menu of a diff in the Changes: what it stages or unstages, and the comment on its lines. And the
// picking of the lines, where a diff can be staged in parts.
import type * as React from 'react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { GICONS } from './changes-html';
import type { DiffEntry, GitRepo, Item } from './changes-model';
import { gitCanStage, gitStageLines, tabState, type GitTabStore } from './changes-store';
import { commentMenuItems } from './comment-menu';
import type { ShownDiff } from './diff-pane';
import { linesInTextSelection, pickingHandlers } from './diff-picking';
import { pageDeps } from './page-deps';

interface DiffMenuItem {
  label?: string;
  icon?: string;
  sep?: boolean;
  onClick?: () => void;
}

/** A diff on screen, with the lines picked in it. */
interface PickedDiff {
  store: GitTabStore;
  repo: GitRepo;
  item: Item;
  cached: DiffEntry;
  picked: Set<number>;
}

/** The lines a Stage Selection takes: those picked in the gutter, else those the mouse selected, else the changed line under the pointer. */
function selectedLines(picked: ReadonlySet<number>, pane: HTMLElement, under: HTMLElement | null | undefined): number[] {
  let lines = [...picked];
  if (!lines.length) lines = linesInTextSelection(pane);
  if (!lines.length && under) lines = [Number(under.dataset.index)];
  lines.sort((a, b) => a - b);
  return lines;
}

/**
 * The right-click menu of a diff that can be staged in parts: Stage (or
 * Unstage) Selection, which is the lines picked in the gutter, else the lines
 * the text selected with the mouse touches, else the changed line under the
 * pointer; the hunk under the pointer; and Clear Selection while lines are picked.
 */
export function diffMenuItems({ store, repo, item, cached, picked }: PickedDiff, pane: HTMLElement, target: Element | null): DiffMenuItem[] {
  const parsed = present(cached.parsed, 'parsed diff');
  const staged = item.side === 'staged';
  const verb = staged ? 'Unstage' : 'Stage';
  const icon = staged ? GICONS.minus(14) : GICONS.plus(14);
  const under = target?.closest<HTMLElement>('.git-dl[data-index]');
  const hunk = target?.closest<HTMLElement>('.git-hunk[data-hunk]');
  const lines = selectedLines(picked, pane, under);
  const items: DiffMenuItem[] = [];
  if (lines.length) {
    const count = lines.length === 1 ? '' : ` (${lines.length} Lines)`;
    items.push({
      label: `${verb} Selection${count}`,
      icon,
      onClick: () => {
        void gitStageLines(store, repo, item, { cached, lines });
      },
    });
  }
  if (hunk) {
    const hunkLines = DiffModel.changedLineIndices(parsed, Number(hunk.dataset.hunk));
    if (hunkLines.length)
      items.push({
        label: `${verb} Hunk`,
        icon,
        onClick: () => {
          void gitStageLines(store, repo, item, { cached, lines: hunkLines });
        },
      });
  }
  if (picked.size) {
    items.push({ sep: true });
    items.push({
      label: 'Clear Selection',
      onClick: () => {
        picked.clear();
        store.emit();
      },
    });
  }
  return items;
}

/** The menu of a diff, and the picking of one that can be staged in parts. */
export function diffHandlers(diff: PickedDiff & ShownDiff, key: string): React.HTMLAttributes<HTMLDivElement> {
  const { store, cached, picked, pickable, comments } = diff;
  const state = tabState(store.project.id);
  const parsed = present(cached.parsed, 'parsed diff');
  const isStaged = pickable && gitCanStage();
  return {
    onContextMenu: (event) => {
      const [pane, target] = [event.currentTarget, present(elementOf(event.target), 'target of the click')];
      // A comment's text has the menu of any text.
      if (target.closest('.git-comment')) return;
      const staging = isStaged ? diffMenuItems(diff, pane, target) : [];
      const commenting = comments ? commentMenuItems({ comments, parsed, picked, pane, target }) : [];
      const items = [...staging, ...(staging.length && commenting.length ? [{ sep: true }] : []), ...commenting];
      if (!items.length) return;
      event.preventDefault();
      event.stopPropagation();
      pageDeps.showContextMenu(items, { x: event.clientX, y: event.clientY });
    },
    ...(isStaged && pickingHandlers({ store, state, key, picked, parsed })),
  };
}
