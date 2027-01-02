// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Commenting from the right-click menu of a diff: the lines picked in the gutter, else those the text selected with the
// mouse touches, else the one under the pointer.
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import type { MenuItem } from '../../ui/context-menu';
import { spanOf } from '../diff-comments/anchor';
import type { LineComments } from '../diff-comments/use-line-comments';

const LINE = '.git-dl[data-line]';

const indexOf = (line: HTMLElement): number => Number(line.dataset.line);

/** Lines that did not change too: a comment can be on those. */
function selectedIn(pane: HTMLElement): number[] {
  const selection = pane.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) return [];
  const range = selection.getRangeAt(0);
  return [...pane.querySelectorAll<HTMLElement>(LINE)].filter((line) => range.intersectsNode(line)).map(indexOf);
}

interface Asked {
  comments: LineComments;
  parsed: ParsedDiff;
  picked: ReadonlySet<number>;
  pane: HTMLElement;
  target: Element;
}

export function commentMenuItems({ comments, parsed, picked, pane, target }: Asked): MenuItem[] {
  const under = target.closest<HTMLElement>(LINE);
  let lines = [...picked];
  if (!lines.length) lines = selectedIn(pane);
  if (!lines.length && under) lines = [indexOf(under)];
  if (!lines.length) return [];
  const span = spanOf(parsed, lines);
  if (!span) return [{ label: 'Comment: select in one hunk', disabled: true }];
  return [
    {
      label: span.count === 1 ? 'Comment on Line' : `Comment on Selection (${span.count} Lines)`,
      onClick: () => comments.start(span.first, span.last),
    },
  ];
}
