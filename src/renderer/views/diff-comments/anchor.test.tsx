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
import { ofFile, renamed, sessionName } from '../../../../shared/src/diff-comment-list';
import { kept, REPO } from '../../../../testing/diff-comments-kit';
import { anchorAt, beyondOf, hunkOf, place, placeIn, spanOf, type CommentSide, type SideDiffs } from './anchor';

type Hunk = [start: number, lines: string[], section?: string];

function bodyOf(hunks: Hunk[]): string[] {
  return hunks.flatMap(([start, lines, section = '']) => {
    const count = (signs: string): number => lines.filter((line) => signs.includes(line.charAt(0))).length;
    return [`@@ -${start},${count(' -')} +${start},${count(' +')} @@ ${section}`, ...lines];
  });
}
/** A diff with one hunk for each list of lines, each hunk from the line given on both sides. */
const diffOf = (...hunks: Hunk[]): ParsedDiff => parseUnifiedDiff(['diff --git a/f b/f', '--- a/f', '+++ b/f', ...bodyOf(hunks), ''].join('\n'));
/** The same, which names the blobs of its two versions as git does. */
const named = (blobs: string, ...hunks: Hunk[]): ParsedDiff => parseUnifiedDiff(['diff --git a/f b/f', `index ${blobs} 100644`, '--- a/f', '+++ b/f', ...bodyOf(hunks), ''].join('\n'));
/** The comment on the lines of `diff` that start and end with these texts. */
function on(diff: ParsedDiff, first: string, last = first) {
  const at = (text: string): number => must(diff.hunks.flatMap((hunk) => hunk.lines).find((line) => line.text === text)).index;
  return must(anchorAt(diff, at(first), at(last)));
}
const DIFF = diffOf([10, [' start', '-old', '+new', '+more', ' end']]);

test('a comment keeps its lines with their signs, the lines beside them and the numbers on both sides', () => {
  // Nothing at the margin heads these lines, and the hunk does not start the file.
  const head = { names: [], isReached: false, moved: [] };
  const proof = (at: number, up: string[], down: string[], hasAdded: boolean) => ({ base: '', file: '', at, up, down, within: [], hasAdded, isAtAlone: true, isSole: true, head });
  expect(on(DIFF, 'new')).toEqual({ old: null, new: [11, 11], code: '+new', more: 0, before: 'old', after: 'more', nth: [0, 1], proof: proof(11, ['start'], ['more', 'end'], true) });
  expect(on(DIFF, 'old')).toEqual({ old: [11, 11], new: null, code: '-old', more: 0, before: 'start', after: 'new', nth: [0, 1], proof: proof(10, ['start'], ['new', 'more', 'end'], false) });
  expect(on(DIFF, 'start', 'end')).toEqual({ old: [10, 12], new: [10, 13], code: ' start\n-old\n+new\n+more\n end', more: 0, before: null, after: null, nth: [0, 1], proof: proof(9, [], [], true) });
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

test('a brace that is everywhere is matched by the line beside it, and told from those that are the same by what is around it', () => {
  const body = (start: number, text: string): [number, string[]] => [start, [' {', `+${text}`, ' }', ' ']];
  const before = diffOf(body(10, 'a();'), body(50, 'b();'));
  const second = must(anchorAt(before, must(before.hunks[1]?.lines[2]).index, must(before.hunks[1]?.lines[2]).index));
  expect(second).toMatchObject({ code: ' }', before: 'b();', after: '', nth: [1, 2] });
  // Its own line went away with the one above it: none of the other braces is taken, though the line under them is the same.
  const gone = diffOf([10, [' {', '+a();', ' }', '+x']], [50, [' {', '+c();', ' }', '+y']]);
  expect(place(second, gone)).toBeNull();
  // As many as there were, but both like its own: which of them it was cannot be told.
  expect(place(second, diffOf(body(20, 'b();'), body(90, 'b();')))).toBeNull();
  expect(place(second, diffOf(body(20, 'b();'), body(50, 'b();'), body(90, 'b();')))).toBeNull();
  // One alone with all that was around it is the one.
  expect(must(place(second, diffOf(body(50, 'b();')))).new).toEqual([52, 52]);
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
  // The function it was in is gone.
  expect(place(comment, guarded(0, 'a', 'c'))).toBeNull();
  // One more like it is no trouble: its own is still told by its name.
  expect(must(place(comment, guarded(0, 'a', 'b', 'c', 'd'))).new).toEqual([11, 11]);
});

test('a comment kept before it was known which of its like it was is where there is one such place, and nowhere when there are more', () => {
  const { nth, proof, ...comment } = on(DIFF, 'new');
  expect([nth, proof?.at]).toEqual([[0, 1], 11]);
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
  // Its function is there still, with another like it under it: its own is told by its name.
  expect(nowAt(comment, sides(diffOf([20, [' top', ...added('b'), ...added('c')]]), a))).toEqual(['unstaged', 22]);
  // Its function is staged, and then another is written: it goes with its own, and not to the one on its side.
  const alone = onGuard('unstaged', sides(b, null));
  const another = sides(diffOf([40, added('c')]), b);
  expect(nowAt(alone, another)).toEqual(['staged', 22]);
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
  expect(nowAt(second, sidesOf([], [...a, ...b, ...c], [...a, ...b, ...c]))).toEqual(['staged', 6]);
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

/** Two blocks with the same lines all around: nothing but their numbers tells them apart. */
const block = (start: number): Hunk => [start, [' top', '+new', ' end']];
/** The comment on a line of a hunk, by their places. */
function onBlock(diff: ParsedDiff, which = 0, at = 1) {
  const line = must(diff.hunks[which]?.lines[at]);
  return must(anchorAt(diff, line.index, line.index));
}
const lineIn = (comment: ReturnType<typeof onBlock>, diff: ParsedDiff): number | null => place(comment, diff)?.new?.[0] ?? null;

test('in the same version of the file a line is the one with its numbers, and without it none', () => {
  const comment = onBlock(named('aaaaaaa..bbbbbbb', block(10), block(30)), 1);
  // Git gives a longer name to a blob as the repository grows: it is the same one.
  expect(lineIn(comment, named('aaaaaaa1..bbbbbbb1', block(10), block(30)))).toBe(31);
  expect(lineIn(comment, named('ccccccc..bbbbbbb', block(10), block(50)))).toBeNull();
  // In other versions nothing tells two alike apart, and the one left is not taken for it.
  expect(lineIn(comment, named('ccccccc..ddddddd', block(10), block(30)))).toBeNull();
  expect(lineIn(comment, named('ccccccc..ddddddd', block(30)))).toBeNull();
});

test('over the same old version how far down it is tells two alike apart', () => {
  const comment = onBlock(named('aaaaaaa..bbbbbbb', block(10), block(30)), 1);
  expect(lineIn(comment, named('aaaaaaa..ddddddd', block(30)))).toBe(31);
  expect(lineIn(comment, named('aaaaaaa..ddddddd', block(10)))).toBeNull();
  // Two written in one place of the old version have nothing of it to go by: the first gone, the second is not it.
  const added = (...lines: string[]): Hunk => [10, [' top', ...lines, ' end']];
  const one = ['+x', '+new', '+y'];
  const first = onBlock(named('aaaaaaa..bbbbbbb', added(...one, ...one)), 0, 2);
  expect(first).toMatchObject({ nth: [0, 2], proof: { isAtAlone: false } });
  expect(lineIn(first, named('aaaaaaa..ddddddd', added(...one)))).toBeNull();
});

test('lines of the old version are told by their numbers while it is the same, whatever is around them now', () => {
  const before = named('aaaaaaa..bbbbbbb', [10, [' start', '-old', '+new', ' end']]);
  const removed = on(before, 'old');
  const after = named('aaaaaaa..ddddddd', [10, [' start', '-old', '+other', '+more', ' end']]);
  expect(must(place(removed, after)).old).toEqual([11, 11]);
});

test('what a hunk is in, as git names it, tells two alike apart where the lines that hold them are out of sight', () => {
  const indented = (start: number, section: string): Hunk => [start, ['   top', '+  new', '   end'], section];
  const comment = onBlock(diffOf(indented(10, 'class Cart {'), indented(30, 'class Order {')));
  expect(comment.proof).toMatchObject({ within: ['class Cart {'], isSole: true });
  expect(place(comment, diffOf(indented(12, 'class Cart {'), indented(32, 'class Order {')))?.new).toEqual([13, 13]);
  expect(place(comment, diffOf(indented(32, 'class Order {')))).toBeNull();
});

test('a line with nothing around it, and an empty one, have what proof there is', () => {
  const alone = diffOf([1, ['+']]);
  const comment = onBlock(alone, 0, 0);
  expect(comment.proof).toMatchObject({ up: [], down: [], within: [] });
  expect(place(comment, alone)?.new).toEqual([1, 1]);
  const { nth, ...uncounted } = onBlock(diffOf(block(10)));
  expect(nth).toEqual([0, 1]);
  expect(place(uncounted, diffOf(block(20)))?.new).toEqual([21, 21]);
});

test('of two sides that may have it, the one told by its numbers wins; two told no better are none', () => {
  const comment = { ...onBlock(named('1111111..2222222', block(10))), where: 'unstaged' as const, beyond: 0 };
  const at = (unstaged: ParsedDiff, staged: ParsedDiff): unknown => {
    const found = placeIn(comment, { unstaged, staged, branch: undefined });
    return found && [found.side, found.new?.[0]];
  };
  expect(at(named('3333333..4444444', block(30)), named('5555555..2222222', block(10)))).toEqual(['staged', 11]);
  expect(at(named('1111111..2222222', block(10)), named('5555555..3333333', block(30)))).toEqual(['unstaged', 11]);
  expect(at(named('3333333..4444444', block(30)), named('5555555..6666666', block(50)))).toBeNull();
});

test('where the old version is the file a comment was written on, only its own numbers there are it', () => {
  const comment = onBlock(named('aaaaaaa..bbbbbbb', block(10)));
  const after = (lines: string[]): ParsedDiff => named('bbbbbbb..ccccccc', [10, lines]);
  expect(lineIn(comment, after([' top', ' new', '+more', ' end']))).toBe(11);
  expect(lineIn(comment, named('bbbbbbb..ccccccc', block(30)))).toBeNull();
  // What it saw taken away is not in that file, so nothing taken away since is it.
  const gone = on(named('aaaaaaa..bbbbbbb', [10, [' top', '-old', '+new', ' end']]), 'old', 'new');
  expect(lineIn(gone, after([' top', '-old', '+new', ' end']))).toBeNull();
});

test('a name of what a hunk is in that only begins like another is another, unless git cut it', () => {
  const indented = (section: string): Hunk => [10, ['   top', '+  new', '   end'], section];
  expect(place(onBlock(diffOf(indented('def pay'))), diffOf(indented('def pay_later')))).toBeNull();
  const long = `def ${'pay_the_invoice_of_the_month_'.repeat(3)}`;
  expect(place(onBlock(diffOf(indented(long))), diffOf(indented(long.slice(0, 80))))?.new).toEqual([11, 11]);
});

test('a function moved whole takes its comment where the diff puts its name, not where the name only stands', () => {
  const comment = on(diffOf([10, [' before', ' more', ' function pay(order) {', '+  total();', ' }', ' after']]), '  total();');
  const moved = diffOf([1, [' other', '+function pay(order) {', '+  total();', '+}', ' xx']], [30, [' function pay(order) {', '+  total();', ' }', ' zz']]);
  expect(place(comment, moved)?.new).toEqual([3, 3]);
});

test('a comment goes with a renamed file by either of its names, but one of a new file under the old name', () => {
  const changes = [{ path: 'g.ts', status: 'renamed', oldPath: 'f.ts' }];
  expect(renamed({ path: 'h.ts', from: 'f.ts' }, changes)).toMatchObject({ path: 'g.ts', from: 'f.ts' });
  const proof = { base: '0000000', file: '', at: 0, up: [], down: [], within: [], hasAdded: true, isAtAlone: true, isSole: true };
  const shown = ofFile([kept('a'), kept('b', { proof })], { repo: REPO, path: 'g.ts', from: 'f.ts', where: 'unstaged' });
  expect(shown.map((one) => one.id)).toEqual(['a']);
});

test('two sessions that would read alike are told apart by when they were used, else by number', () => {
  const offered = (sessionId: string, minutes?: number) => ({ sessionId, title: 'Fix', cli: 'claude', isHere: true, state: 'idle' as const, ...(minutes !== undefined && { at: Date.now() - minutes * 60_000 }) });
  const names = (...all: ReturnType<typeof offered>[]) => all.map((one) => sessionName(one, all));
  expect(names(offered('a', 5), offered('b', 180))).toEqual(['Fix · 5m ago', 'Fix · 3h ago']);
  expect(names(offered('a', 5), offered('b', 5))).toEqual(['Fix · 1', 'Fix · 2']);
  expect(names(offered('a'), offered('b'))).toEqual(['Fix · 1', 'Fix · 2']);
  expect(names(offered('a'))).toEqual(['Fix']);
});
