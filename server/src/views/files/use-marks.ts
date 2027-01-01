// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The change marks of an editor: drawn a moment after the text changes, and the keys that go to the next and previous
// change, take one back and show the lines it replaced.
import type { LineSign, TextareaRenderable } from '@opentui/core';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { useTheme, type Theme } from '../../ui/theme';
import { changeAt, changesBetween, marksOf, oldLines, reverted, stepChange, type Change, type Mark } from './change-marks';

const PAUSE_MS = 150;

/** A sign as well as a colour: a state is never told by colour alone. */
const signsOf = (marks: ReadonlyMap<number, Mark>, theme: Theme): Map<number, LineSign> => {
  const signs: Readonly<Record<Mark, LineSign>> = { added: { before: '+', beforeColor: theme.ok }, changed: { before: '~', beforeColor: theme.info }, removed: { before: '-', beforeColor: theme.danger } };
  return new Map([...marks].map(([line, mark]) => [line, signs[mark]]));
};

interface Found {
  readonly marks: ReadonlyMap<number, Mark>;
  readonly changes: readonly Change[];
  /** How many lines the compared text had. */
  readonly lines: number;
  readonly tooMany: boolean;
}

const NONE: Found = { marks: new Map(), changes: [], lines: 0, tooMany: false };

function found(base: string | null, text: string): Found {
  if (base === null) return NONE;
  const changes = changesBetween(base, text);
  return changes ? { marks: marksOf(base, text, changes), changes, lines: text.split('\n').length, tooMany: false } : { ...NONE, tooMany: true };
}

/** What the marks say now, compared again a moment after each change. */
function useFound(area: RefObject<TextareaRenderable | null>, base: string | null): { now: Found; changed: () => void } {
  const [now, setNow] = useState(NONE);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const changed = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const box = area.current;
      // Closed meanwhile: nothing to mark.
      if (box && !box.isDestroyed) setNow(found(base, box.plainText));
    }, PAUSE_MS);
  }, [area, base]);
  useEffect(() => {
    changed();
    return () => clearTimeout(timer.current);
  }, [changed]);
  return { now, changed };
}

export interface Marks {
  readonly signs: Map<number, LineSign>;
  /** Call when the text changed. */
  readonly changed: () => void;
  /** Call with the line of the cursor, from 0. */
  readonly moved: (line: number) => void;
  /** The lines the change under the cursor replaced, while they are asked for; empty with none. */
  readonly replaced: readonly string[];
  readonly tooMany: boolean;
  readonly keys: readonly KeyBinding[];
}

interface Acting {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly base: string;
  readonly notice: (text: string) => void;
}

/** Runs on the changes of the text as it is this moment, not as it was last compared. */
function acting({ area, base, notice }: Acting, run: (box: TextareaRenderable, changes: readonly Change[]) => void): () => void {
  return () => {
    const box = area.current;
    if (!box) return;
    const changes = changesBetween(base, box.plainText);
    if (changes) run(box, changes);
    else notice('Too many changes to go through');
  };
}

function goKeys(on: Acting): KeyBinding[] {
  const go = (direction: 1 | -1): (() => void) =>
    acting(on, (box, changes) => {
      const change = stepChange(changes, box.logicalCursor.row, direction, box.lineCount);
      if (change) box.gotoLine(change.from);
      else on.notice('No changes');
    });
  return [
    { key: 'ctrl+n', label: 'next change', run: go(1) },
    { key: 'alt+down', run: go(1) },
    { key: 'ctrl+p', label: 'previous change', run: go(-1) },
    { key: 'alt+up', run: go(-1) },
  ];
}

const revertRun = (on: Acting): (() => void) =>
  acting(on, (box, changes) => {
    const change = changeAt(changes, box.logicalCursor.row, box.lineCount);
    if (!change) {
      on.notice('The cursor is on no change');
      return;
    }
    // One edit of the whole text, so that one undo brings the change back.
    box.replaceText(reverted(on.base, box.plainText, change));
    box.gotoLine(change.from);
    on.notice('The change is taken back: ctrl+- brings it again');
  });

/** `base` is what the text is measured from; with none, there are no marks and no keys. */
export function useChangeMarks(area: RefObject<TextareaRenderable | null>, base: string | null): Marks {
  const { dialogs } = useShell();
  const theme = useTheme();
  const { now, changed } = useFound(area, base);
  // The cursor is followed only while the old lines are shown: a move draws nothing else.
  const [cursor, setCursor] = useState<number | null>(null);
  const signs = useMemo(() => signsOf(now.marks, theme), [now.marks, theme]);
  const toggle = (): void => setCursor((was) => (was === null ? (area.current?.logicalCursor.row ?? 0) : null));
  const keysFrom = (from: string): KeyBinding[] => {
    const on: Acting = { area, base: from, notice: (text) => dialogs.notice(text) };
    return [...goKeys(on), { key: 'alt+z', label: 'revert change', run: revertRun(on) }, { key: 'ctrl+o', label: 'old lines', run: toggle }];
  };
  const under = cursor === null ? undefined : changeAt(now.changes, cursor, now.lines);
  return {
    signs,
    changed,
    moved: (line) => setCursor((was) => (was === null ? null : line)),
    replaced: under ? oldLines(String(base), under) : [],
    tooMany: now.tooMany,
    keys: base === null ? [] : keysFrom(base),
  };
}
