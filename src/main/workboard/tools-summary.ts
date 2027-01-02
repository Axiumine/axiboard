// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line that says what a call changed, for the list of what agents changed on a board.
import type { BoardOp, Kept, Patch } from '../../../shared/src/workboard/ops';
import { isWidgetId, WIDGETS } from '../../../shared/src/workboard/widgets/registry';
import type { ElementKind, NewElement } from '../../../shared/src/workboard/types';

const NOUNS: Readonly<Record<Exclude<ElementKind, 'widget'>, string>> = { sticky: 'note', text: 'text', shape: 'shape', connector: 'connector', ink: 'drawing', frame: 'frame', group: 'group', image: 'picture', icon: 'icon' };

function nounOf(element: NewElement): string {
  if (element.kind !== 'widget') return NOUNS[element.kind];
  const { widget } = element.props;
  return isWidgetId(widget) ? WIDGETS[widget].title.replace(/^./, (first) => first.toLowerCase()) : 'widget';
}

function counted(nouns: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const noun of nouns) counts.set(noun, (counts.get(noun) ?? 0) + 1);
  const parts = [...counts].map(([noun, count]) => (count === 1 ? `a ${noun}` : `${count} ${noun}s`));
  const last = parts.pop() ?? '';
  return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
}

const isOnlyMoved = (set: Patch): boolean => Object.keys(set).every((name) => name === 'box' || name === 'frame' || name === 'z' || name === 'parent');

/** A connector that only followed what it joins did not change by itself. */
function isFollowing(set: Patch, before: Kept | undefined): boolean {
  return before?.element.kind === 'connector' && Object.keys(set).every((name) => name === 'box');
}

/** `files` is how many files were written over: what they show is not on the board itself. */
export function summaryOf(ops: readonly BoardOp[], before: (id: string) => Kept | undefined, files = 0): string {
  const added = ops.flatMap((op) => (op.op === 'put' ? [nounOf(op.element)] : []));
  const patches = ops.flatMap((op) => (op.op === 'patch' && !isFollowing(op.set, before(op.id)) ? [op.set] : []));
  const moved = patches.filter(isOnlyMoved).length;
  const count = (kind: BoardOp['op']): number => ops.filter(({ op }) => op === kind).length;
  const parts = [
    added.length > 0 ? `added ${counted(added)}` : '',
    moved > 0 ? `moved ${moved}` : '',
    patches.length > moved ? `changed ${patches.length - moved}` : '',
    count('delete') > 0 ? `removed ${count('delete')}` : '',
    count('restore') > 0 ? `restored ${count('restore')}` : '',
    files > 0 ? `wrote in ${counted(Array.from({ length: files }, () => 'file'))}` : '',
  ];
  const line = parts.filter(Boolean).join(', ');
  return line.replace(/^./, (first) => first.toUpperCase());
}
