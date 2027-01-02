// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a comment on a diff is once the file, and so its diff, changed: with its lines wherever they went, or nowhere,
// and never on lines that only look like them.
// Run: npx vitest run src/renderer/views/diff-comments/anchor.test.tsx
import { expect, test } from 'vitest';
import { parseUnifiedDiff } from '../../../../shared/src/git-diff-model';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import { CODE_LINES_MAX, CODE_MAX } from '../../../common/diff-comments';
import { must } from '../../../../testing/must';
import { anchorAt, beyondOf, hunkOf, place, placeIn, spanOf, type CommentSide, type SideDiffs } from './anchor';

/** A diff with one hunk for each list of lines, each hunk from the line given on both sides. */
function diffOf(...hunks: [number, string[]][]): ParsedDiff {
  const body = hunks.flatMap(([start, lines]) => {
    const count = (signs: string): number => lines.filter((line) => signs.includes(line.charAt(0))).length;
    return [`@@ -${start},${count(' -')} +${start},${count(' +')} @@`, ...lines];
  });
  return parseUnifiedDiff(['diff --git a/f b/f', '--- a/f', '+++ b/f', ...body, ''].join('\n'));
}
/** The comment on the lines of `diff` that start and end with these texts. */
function on(diff: ParsedDiff, first: string, last = first) {
  const at = (text: string): number => must(diff.hunks.flatMap((hunk) => hunk.lines).find((line) => line.text === text)).index;
  return must(anchorAt(diff, at(first), at(last)));
}
const DIFF = diffOf([10, [' start', '-old', '+new', '+more', ' end']]);

test('a comment keeps its lines with their signs, the lines beside them and the numbers on both sides', () => {
  expect(on(DIFF, 'new')).toEqual({ old: null, new: [11, 11], code: '+new', more: 0, before: 'old', after: 'more', nth: [0, 1] });
  expect(on(DIFF, 'old')).toEqual({ old: [11, 11], new: null, code: '-old', more: 0, before: 'start', after: 'new', nth: [0, 1] });
  expect(on(DIFF, 'start', 'end')).toEqual({ old: [10, 12], new: [10, 13], code: ' start\n-old\n+new\n+more\n end', more: 0, before: null, after: null, nth: [0, 1] });
  // Picked from the last to the first, they are the same lines.
  expect(on(DIFF, 'end', 'start')).toEqual(on(DIFF, 'start', 'end'));
});

test('lines of two hunks, a line that is not there and the note about the end of the file take no comment', () => {
  const two = diffOf([1, [' a', '+b']], [20, [' c', '+d']]);
  const at = (hunk: number, line: number): number => must(two.hunks[hunk]?.lines[line]).index;
  expect(anchorAt(two, at(0, 1), at(1, 1))).toBeNull();
  expect(anchorAt(two, at(0, 1), 999)).toBeNull();
  expect(hunkOf(two, at(1, 0))).toBe(1);
  expect(hunkOf(two, 0)).toBe(-1);
  const note = parseUnifiedDiff('--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n');
  const [first, eof, second] = must(note.hunks[0]).lines.map((line) => line.index);
  expect(anchorAt(note, must(eof), must(eof))).toBeNull();
  // The note between two lines is no line of the comment.
  expect(anchorAt(note, must(first), must(second))).toMatchObject({ code: '-a\n+b', before: null, after: null });
});

test('lines chosen here and there are one span from the first to the last, in one hunk only', () => {
  const two = diffOf([1, [' a', '+b', ' c']], [20, [' d', '+e']]);
  const at = (hunk: number, line: number): number => must(two.hunks[hunk]?.lines[line]).index;
  expect(spanOf(two, [at(0, 2), at(0, 0)])).toEqual({ first: at(0, 0), last: at(0, 2), count: 3 });
  expect(spanOf(two, [at(1, 1)])).toEqual({ first: at(1, 1), last: at(1, 1), count: 1 });
  expect(spanOf(two, [at(0, 1), at(1, 1)])).toBeNull();
  expect(spanOf(two, [])).toBeNull();
});

test('a comment follows its line when lines are added above it', () => {
  const moved = diffOf([10, [' start', '+one', '+two', '-old', '+new', '+more', ' end']]);
  const found = must(place(on(DIFF, 'new'), moved));
  expect(found).toMatchObject({ old: null, new: [13, 13] });
  expect(moved.lines[found.last]).toBe('+new');
});

test('a brace that is everywhere is matched by the line beside it, and by which one it was of those that are the same', () => {
  const body = (start: number, text: string): [number, string[]] => [start, [' {', `+${text}`, ' }', ' ']];
  const before = diffOf(body(10, 'a();'), body(50, 'b();'));
  const second = must(anchorAt(before, must(before.hunks[1]?.lines[2]).index, must(before.hunks[1]?.lines[2]).index));
  expect(second).toMatchObject({ code: ' }', before: 'b();', after: '', nth: [1, 2] });
  // Its own line went away with the one above it: none of the other braces is taken, though the line under them is the same.
  const gone = diffOf([10, [' {', '+a();', ' }', '+x']], [50, [' {', '+c();', ' }', '+y']]);
  expect(place(second, gone)).toBeNull();
  // As many as there were: it is the second still, however far they went.
  expect(must(place(second, diffOf(body(20, 'b();'), body(90, 'b();')))).new).toEqual([92, 92]);
  // One more, or one less: which of them it was cannot be told.
  expect(place(second, diffOf(body(20, 'b();'), body(50, 'b();'), body(90, 'b();')))).toBeNull();
  expect(place(second, diffOf(body(50, 'b();')))).toBeNull();
  // Lines taken away too, by their old numbers.
  const removed = (...starts: number[]): ParsedDiff => diffOf(...starts.map((start): [number, string[]] => [start, [' {', '-x();', ' }']]));
  expect(must(place(on(removed(30), 'x();'), removed(28))).old).toEqual([29, 29]);
  expect(place(on(removed(30), 'x();'), removed(5, 29, 60))).toBeNull();
});

/** A new file with a line of its own, then these functions, which all start with the same guard. */
function guarded(imports: number, ...names: string[]): ParsedDiff {
  const body = (name: string): string[] => [`+function ${name}(x) {`, '+  if (!x) {', '+    return null;', '+  }', `+  return ${name}s(x);`, '+}', '+'];
  const lines = [...Array.from({ length: imports }, (_, i) => `+import './${i}';`), '+', ...names.flatMap(body)];
  return parseUnifiedDiff(['diff --git a/f b/f', 'new file mode 100644', '--- /dev/null', '+++ b/f', `@@ -0,0 +1,${lines.length} @@`, ...lines, ''].join('\n'));
}

test('among functions that start alike a comment stays in its own, however many lines are added above, and never goes to another', () => {
  const before = guarded(0, 'a', 'b', 'c');
  const line = must(before.hunks[0]?.lines.find((one) => one.newLine === 11));
  const comment = must(anchorAt(before, line.index, line.index));
  expect(comment).toMatchObject({ code: '+    return null;', nth: [1, 3] });
  for (const added of [0, 1, 3, 4, 5, 7, 40]) expect(must(place(comment, guarded(added, 'a', 'b', 'c'))).new, `${added} lines`).toEqual([11 + added, 11 + added]);
  // The function it was in is gone, or there is another like it.
  expect(place(comment, guarded(0, 'a', 'c'))).toBeNull();
  expect(place(comment, guarded(0, 'a', 'b', 'c', 'd'))).toBeNull();
});

test('a comment kept before it was known which of its like it was is where there is one such place, and nowhere when there are more', () => {
  const { nth, ...comment } = on(DIFF, 'new');
  expect(nth).toEqual([0, 1]);
  expect(must(place(comment, DIFF)).new).toEqual([11, 11]);
  // Nor is it anywhere with numbers that no one wrote.
  expect(place({ ...comment, nth: [3, 1] }, DIFF)).toBeNull();
  const twice = diffOf([10, [' start', '-old', '+new', '+more', ' end']], [40, [' start', '-old', '+new', '+more', ' end']]);
  expect(place(comment, twice)).toBeNull();
});

test('a line that was changed, or whose both neighbours were, is not in the diff any more', () => {
  const comment = on(DIFF, 'new');
  expect(place(comment, diffOf([10, [' start', '-old', '+newer', '+more', ' end']]))).toBeNull();
  expect(place(comment, diffOf([10, [' start', '-older', '+new', '+much more', ' end']]))).toBeNull();
  expect(place(comment, diffOf([10, [' start', '-older', '+new', '+more', ' end']]))).not.toBeNull();
});

test('a line taken away is not the same line put back, and one that was added is when it became context', () => {
  expect(place(on(DIFF, 'old'), diffOf([10, [' start', ' old', '+new', ' end']]))).toBeNull();
  expect(must(place(on(DIFF, 'new'), diffOf([10, [' start', ' old', ' new', '+more', ' end']])))).toMatchObject({ old: [12, 12], new: [12, 12] });
});

test('a comment on a whole hunk is found only as a whole hunk', () => {
  const alone = diffOf([1, ['+only']]);
  const comment = on(alone, 'only');
  expect(comment).toMatchObject({ before: null, after: null });
  expect(place(comment, alone)).toMatchObject({ new: [1, 1] });
  expect(place(comment, diffOf([1, ['+first', '+only']]))).toBeNull();
});

test('lines that are too many or too long to keep are still found by those kept', () => {
  const many = Array.from({ length: CODE_LINES_MAX + 5 }, (_, i) => `+line ${i}`);
  const comment = on(diffOf([1, [' top', ...many, ' bottom']]), 'line 0', `line ${CODE_LINES_MAX + 4}`);
  expect(comment).toMatchObject({ more: 5, after: 'bottom' });
  const moved = diffOf([1, [' other', ' top', ...many, ' bottom']]);
  expect(must(place(comment, moved)).new).toEqual([3, CODE_LINES_MAX + 7]);
  // The hunk is too short now to hold them all.
  expect(place(comment, diffOf([1, [' top', ...many.slice(0, CODE_LINES_MAX + 2)]]))).toBeNull();
  const long = diffOf([1, [' top', `+${'z'.repeat(CODE_MAX * 2)}`, ' bottom']]);
  expect(place(must(anchorAt(long, must(long.hunks[0]?.lines[1]).index, must(long.hunks[0]?.lines[1]).index)), long)).not.toBeNull();
});

test('a comment is looked for on its own side first, then on the other, where staging its line took it', () => {
  const comment = { ...on(DIFF, 'new'), where: 'unstaged' as const, beyond: 0 };
  const without = diffOf([30, [' x', '+y']]);
  const branch = undefined;
  expect(placeIn(comment, { unstaged: DIFF, staged: without, branch })).toMatchObject({ side: 'unstaged' });
  expect(placeIn(comment, { unstaged: without, staged: DIFF, branch })).toMatchObject({ side: 'staged', new: [11, 11] });
  expect(placeIn(comment, { unstaged: null, staged: DIFF, branch })).toMatchObject({ side: 'staged' });
  expect(placeIn({ ...comment, where: 'staged' }, { unstaged: DIFF, staged: without, branch })).toMatchObject({ side: 'unstaged' });
  expect(placeIn(comment, { unstaged: without, staged: null, branch })).toBeNull();
  expect(placeIn(comment, { unstaged: null, staged: null, branch })).toBeNull();
  // A side that is still being read may have it.
  expect(placeIn(comment, { unstaged: without, staged: undefined, branch })).toBeUndefined();
  expect(placeIn(comment, { unstaged: undefined, staged: DIFF, branch })).toBeUndefined();
});

test('a comment on the diff of a branch is looked for there alone, and no other is', () => {
  const comment = { ...on(DIFF, 'new'), where: 'branch' as const };
  expect(placeIn(comment, { unstaged: null, staged: null, branch: DIFF })).toMatchObject({ side: 'branch', new: [11, 11] });
  expect(placeIn(comment, { unstaged: DIFF, staged: DIFF, branch: null })).toBeNull();
  expect(placeIn(comment, { unstaged: DIFF, staged: DIFF, branch: undefined })).toBeUndefined();
  for (const where of ['unstaged', 'staged'] as const) expect(placeIn({ ...comment, where }, { unstaged: null, staged: null, branch: DIFF })).toBeNull();
});

/** The two diffs of a file between three versions of it: what is staged, then what is not. Each is one hunk that holds all of it. */
function sidesOf(committed: string[], index: string[], disk: string[]): SideDiffs {
  const diff = (before: string[], after: string[]): ParsedDiff | null => {
    if (before.join() === after.join()) return null;
    const lines: string[] = [];
    let at = 0;
    for (const line of after) {
      const same = before.indexOf(line, at);
      if (same < 0) lines.push(`+${line}`);
      else {
        lines.push(...before.slice(at, same).map((gone) => `-${gone}`), ` ${line}`);
        at = same + 1;
      }
    }
    return diffOf([1, [...lines, ...before.slice(at).map((gone) => `-${gone}`)]]);
  };
  return { unstaged: diff(index, disk), staged: diff(committed, index), branch: undefined };
}
const fn = (name: string, hasGuard = true): string[] => [`${name}(x) {`, ...(hasGuard ? [`if (!x) {`, 'return null;'] : []), `} // ${name}`];
/** The comment on the guard of a function, which is the last one on its side of these diffs. */
function onGuard(where: CommentSide, sides: SideDiffs) {
  const line = must(
    must(sides[where])
      .hunks.flatMap((hunk) => hunk.lines)
      .findLast((one) => one.kind === 'add' && one.text === 'if (!x) {'),
  );
  const comment = { ...must(anchorAt(must(sides[where]), line.index, line.index)), where };
  return { ...comment, beyond: must(beyondOf(comment, sides)) };
}
/** Where it is now: its side and its number there. */
const nowAt = (comment: ReturnType<typeof onGuard>, sides: SideDiffs): unknown => {
  const at = placeIn(comment, sides);
  return at ? [at.side, at.new?.[0]] : at;
};

const added = (name: string, hasGuard = true): string[] => fn(name, hasGuard).map((line) => `+${line}`);

test('a comment does not go to a function that is like its own on the other side, and says it is outdated', () => {
  const sides = (unstaged: ParsedDiff | null, staged: ParsedDiff | null): SideDiffs => ({ unstaged, staged, branch: undefined });
  const a = diffOf([1, added('a')]);
  const b = diffOf([20, [' top', ...added('b')]]);
  const comment = onGuard('unstaged', sides(b, a));
  expect(comment).toMatchObject({ nth: [0, 1], beyond: 1 });
  expect(nowAt(comment, sides(b, a))).toEqual(['unstaged', 22]);
  // The guard of its function goes away, and that of the one that is staged is not taken.
  expect(nowAt(comment, sides(diffOf([20, [' top', ...added('b', false)]]), a))).toBeNull();
  // Its function is there still, with another like it under it.
  expect(nowAt(comment, sides(diffOf([20, [' top', ...added('b'), ...added('c')]]), a))).toBeNull();
  // Its function is staged, and then another is written: there is one on its side, as before, and it is not its own.
  const alone = onGuard('unstaged', sides(b, null));
  const another = sides(diffOf([40, added('c')]), b);
  expect(nowAt(alone, another)).toBeNull();
  // Nor is it taken when it was not known how many were on the other side.
  const { beyond, ...older } = alone;
  expect(beyond).toBe(0);
  expect(placeIn(older, another)).toBeNull();
});

test('a comment stays in its function when what changes is another, and goes with it to the other side and back', () => {
  const [a, b, c] = [fn('a'), fn('b'), fn('c')];
  const comment = onGuard('unstaged', sidesOf([], a, [...a, ...b]));
  // The other one is committed.
  expect(nowAt(comment, sidesOf(a, a, [...a, ...b]))).toEqual(['unstaged', 6]);
  const alone = onGuard('unstaged', sidesOf(['top'], ['top'], ['top', ...b]));
  expect(nowAt(alone, sidesOf(['top'], ['top', ...b], ['top', ...b]))).toEqual(['staged', 3]);
  // With more of its file to stage, its lines are in both diffs: they are one place, on the side it was written on.
  expect(nowAt(alone, sidesOf(['top'], ['top', ...b], ['top', ...b, 'later']))).toEqual(['unstaged', 3]);
  const back = onGuard('staged', sidesOf(['top'], ['top', ...b], ['top', ...b]));
  expect(nowAt(back, sidesOf(['top'], ['top'], ['top', ...b]))).toEqual(['unstaged', 3]);
  // All those alike go together: it is the second of them there too.
  const second = onGuard('unstaged', sidesOf([], [], [...a, ...b]));
  expect(nowAt(second, sidesOf([], [...a, ...b], [...a, ...b]))).toEqual(['staged', 6]);
  expect(nowAt(second, sidesOf([], [...a, ...b, ...c], [...a, ...b, ...c]))).toBeNull();
});

test('a comment written before the other side was read never goes there, and stays while nothing there is like it', () => {
  const b = fn('b');
  const { beyond, ...comment } = onGuard('unstaged', sidesOf([], [], b));
  expect(beyond).toBe(0);
  expect(placeIn(comment, sidesOf([], [], b))).toMatchObject({ side: 'unstaged' });
  expect(placeIn(comment, sidesOf([], b, b))).toBeNull();
  // Nor can it be told how many are there while it is being read.
  expect(beyondOf(comment, { ...sidesOf([], [], b), staged: undefined })).toBeUndefined();
});
