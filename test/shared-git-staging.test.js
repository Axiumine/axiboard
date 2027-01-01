// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { changedLineIndices, parseUnifiedDiff } = require('../shared/src/git-diff-model.ts');
const { diffRows, hunkPick, isConflicted, isStaged, isUnstaged, linesBetween, linesLabel, NO_PICKS, pathsToStage, pickedLines, sectionPaths, sideLetter, stageOutcome, stageVerb, stagingSections, toggleHunk, toggleLine, wholeFileOnlyReason, withLines } = require('../shared/src/git-staging.ts');
const { lineMenu: menu } = require('../shared/src/git-staging.ts');
const lineMenu = (parsed, ...[picked, index, hunk, side]) => menu(parsed, { picked, index, hunk, side });

const status = (code) => {
  if (['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(code)) return 'conflicted';
  if (code === '??') return 'untracked';
  if (/[RC]/.test(code)) return 'renamed';
  if (code.includes('D')) return 'deleted';
  if (code.includes('A')) return 'added';
  return 'modified';
};
const change = (path, code, oldPath = null) => ({
  path,
  oldPath,
  code,
  status: status(code),
  indexStatus: code[0],
  worktreeStatus: code[1],
  staged: code[0] !== ' ' && code[0] !== '?',
});

describe('the lists', () => {
  const changes = [change('a.ts', ' M'), change('b.ts', 'M '), change('c.ts', 'MM'), change('d.txt', '??'), change('e.ts', 'A '), change('f.ts', 'UU'), change('g.ts', ' D'), change('new.ts', 'R ', 'old.ts')];

  it('splits into Merge, Staged and Changes, in that order', () => {
    const sections = stagingSections(changes);
    expect(sections.map((s) => s.title)).toEqual(['Merge Changes', 'Staged Changes', 'Changes']);
    expect(sections[0].changes.map((c) => c.path)).toEqual(['f.ts']);
    expect(sections[1].changes.map((c) => c.path)).toEqual(['b.ts', 'c.ts', 'e.ts', 'new.ts']);
    expect(sections[2].changes.map((c) => c.path)).toEqual(['a.ts', 'c.ts', 'd.txt', 'g.ts']);
  });

  it('lists a file staged and changed again on both sides', () => {
    const both = stagingSections([change('c.ts', 'MM')]);
    expect(both.map((s) => [s.key, s.side])).toEqual([
      ['staged', 'staged'],
      ['changes', 'unstaged'],
    ]);
  });

  it('keeps a conflict out of Staged and Changes, whatever its letters', () => {
    const conflict = change('f.ts', 'AA');
    expect(isStaged(conflict)).toBe(false);
    expect(isUnstaged(conflict)).toBe(false);
    expect(stagingSections([conflict]).map((s) => [s.key, s.side])).toEqual([['merge', null]]);
  });

  it('puts an untracked file in Changes only', () => {
    expect(isUnstaged(change('d.txt', '??'))).toBe(true);
    expect(isStaged(change('d.txt', '??'))).toBe(false);
  });

  it('leaves out empty sections', () => {
    expect(stagingSections([])).toEqual([]);
    expect(stagingSections([change('a.ts', ' M')]).map((s) => s.key)).toEqual(['changes']);
  });

  it('reads an older computer that sends only `staged`', () => {
    const sections = stagingSections([
      { path: 'a.ts', status: 'modified', staged: true },
      { path: 'b.ts', status: 'modified', staged: false },
    ]);
    expect(sections.map((s) => [s.key, s.changes[0].path])).toEqual([
      ['staged', 'a.ts'],
      ['changes', 'b.ts'],
    ]);
  });

  it('names the letter of each side', () => {
    expect(sideLetter(change('c.ts', 'MM'), 'staged')).toBe('M');
    expect(sideLetter(change('e.ts', 'A '), 'staged')).toBe('A');
    expect(sideLetter(change('g.ts', ' D'), 'unstaged')).toBe('D');
    expect(sideLetter(change('d.txt', '??'), 'unstaged')).toBe('U');
    expect(sideLetter(change('f.ts', 'UU'), null)).toBe('!');
  });
});

describe('what staging sends', () => {
  it('names both ends of a rename when unstaging it, one when staging', () => {
    const renamed = change('new.ts', 'R ', 'old.ts');
    expect(pathsToStage([renamed, change('x.ts', 'M ')], false)).toEqual(['new.ts', 'old.ts', 'x.ts']);
    expect(pathsToStage([renamed], true)).toEqual(['new.ts']);
  });

  it('sends null for All when there is no conflict, and the section’s paths when there is one', () => {
    const plain = [change('a.ts', ' M'), change('b.ts', 'M ')];
    const [staged, changes] = stagingSections(plain);
    expect(sectionPaths(staged, plain)).toBeNull();
    expect(sectionPaths(changes, plain)).toBeNull();
    const withConflict = [...plain, change('f.ts', 'UU')];
    const sections = stagingSections(withConflict);
    expect(sectionPaths(sections[0], withConflict)).toEqual(['f.ts']);
    expect(sectionPaths(sections[1], withConflict)).toEqual(['b.ts']);
    expect(sectionPaths(sections[2], withConflict)).toEqual(['a.ts']);
  });

  it('stages what a Merge Changes section lists, even with no other conflict', () => {
    const all = [change('f.ts', 'UU')];
    expect(sectionPaths(stagingSections(all)[0], all)).toEqual(['f.ts']);
  });
});

const DIFF = ['diff --git a/app.ts b/app.ts', 'index 1111111..2222222 100644', '--- a/app.ts', '+++ b/app.ts', '@@ -1,4 +1,5 @@', ' one', '-two', '+TWO', '+extra', ' three', '@@ -20,3 +21,3 @@ function tail() {', ' a', '-b', '+B', ' c'].join('\n') + '\n';

describe('picking lines in a diff', () => {
  const parsed = parseUnifiedDiff(DIFF);
  const first = changedLineIndices(parsed, 0);
  const second = changedLineIndices(parsed, 1);

  it('has the changed lines of each hunk to pick', () => {
    expect(first).toEqual([6, 7, 8]);
    expect(second).toEqual([12, 13]);
  });

  it('picks a line and unpicks it on a second tap', () => {
    const one = toggleLine(NO_PICKS, 7);
    expect([...one]).toEqual([7]);
    expect(toggleLine(one, 7).size).toBe(0);
    expect(NO_PICKS.size).toBe(0);
  });

  it('knows how much of a hunk is picked', () => {
    expect(hunkPick(parsed, 0, NO_PICKS)).toBe('none');
    expect(hunkPick(parsed, 0, new Set([7]))).toBe('some');
    expect(hunkPick(parsed, 0, new Set(first))).toBe('all');
    expect(hunkPick(parsed, 1, new Set(first))).toBe('none');
  });

  it('selects a hunk, completing a part-picked one, and clears it when all is picked', () => {
    const partly = toggleLine(NO_PICKS, 7);
    const all = toggleHunk(parsed, 0, partly);
    expect([...all].sort()).toEqual(first);
    expect(toggleHunk(parsed, 0, all).size).toBe(0);
    const both = toggleHunk(parsed, 1, all);
    expect(both.size).toBe(5);
    expect([...toggleHunk(parsed, 0, both)].sort()).toEqual(second);
  });

  it('lists the picked lines in order', () => {
    expect(pickedLines(parsed, new Set([13, 7, 99]))).toEqual([7, 13]);
  });

  it('labels the actions', () => {
    expect(linesLabel('unstaged', 3)).toBe('Stage 3 lines');
    expect(linesLabel('staged', 1)).toBe('Unstage 1 line');
  });
});

describe('the sheet of a long press on a line', () => {
  const parsed = parseUnifiedDiff(DIFF);
  const first = changedLineIndices(parsed, 0);
  const second = changedLineIndices(parsed, 1);

  it('offers the line itself and its hunk when nothing is picked', () => {
    const entries = lineMenu(parsed, NO_PICKS, 7, 0, 'unstaged');
    expect(entries.map((e) => e.label)).toEqual(['Stage selection', 'Stage hunk']);
    expect(entries[0]).toMatchObject({ key: 'selection', lines: [7], hint: 'this line' });
    expect(entries[1]).toMatchObject({ key: 'hunk', lines: first });
  });

  it('stages the picked lines, wherever the press was, and offers to clear them', () => {
    const entries = lineMenu(parsed, new Set([13, 7]), 12, 1, 'unstaged');
    expect(entries.map((e) => e.key)).toEqual(['selection', 'hunk', 'clear']);
    expect(entries[0]).toMatchObject({ lines: [7, 13], hint: '2 lines' });
    expect(entries[1]).toMatchObject({ lines: second });
    expect(entries[2].label).toBe('Clear selection');
  });

  it('says Unstage on the staged side', () => {
    expect(lineMenu(parsed, new Set([8]), 8, 0, 'staged').map((e) => e.label)).toEqual(['Unstage selection', 'Unstage hunk', 'Clear selection']);
    expect(lineMenu(parsed, new Set([8]), 8, 0, 'staged')[0]).toMatchObject({ hint: '1 line' });
  });
});

describe('the rows of a diff', () => {
  it('tells header lines, hunk lines and changed lines apart, in order', () => {
    const rows = diffRows(parseUnifiedDiff(DIFF));
    expect(rows.map((r) => (r.kind === 'line' ? r.lineKind : r.kind))).toEqual(['meta', 'meta', 'meta', 'meta', 'hunk', 'context', 'remove', 'add', 'add', 'context', 'hunk', 'context', 'remove', 'add', 'context']);
    expect(rows[4]).toMatchObject({ kind: 'hunk', hunk: 0, text: '@@ -1,4 +1,5 @@' });
    expect(rows[10]).toMatchObject({ kind: 'hunk', hunk: 1 });
    expect(rows[6]).toMatchObject({ kind: 'line', hunk: 0, index: 6, text: '-two' });
    expect(rows[13]).toMatchObject({ kind: 'line', hunk: 1, index: 13, text: '+B' });
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('keeps the no-newline note with its hunk, and has no row for what follows the last newline', () => {
    const rows = diffRows(parseUnifiedDiff('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file\n'));
    expect(rows.map((r) => (r.kind === 'line' ? r.lineKind : r.kind))).toEqual(['meta', 'meta', 'hunk', 'remove', 'add', 'eof']);
  });

  it('has no rows for no diff', () => {
    expect(diffRows(parseUnifiedDiff(''))).toEqual([]);
  });
});

describe('when only the whole file can go', () => {
  it('allows lines in an ordinary diff', () => {
    expect(wholeFileOnlyReason(parseUnifiedDiff(DIFF), false)).toBeNull();
  });

  it('says so for a cut-short diff, a binary file, a rename and a mode change', () => {
    expect(wholeFileOnlyReason(parseUnifiedDiff(DIFF), true)).toMatch(/cut short/);
    expect(wholeFileOnlyReason(parseUnifiedDiff('diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ\n'), false)).toMatch(/binary/i);
    expect(wholeFileOnlyReason(parseUnifiedDiff('diff --git a/a b/b\nsimilarity index 100%\nrename from a\nrename to b\n'), false)).toMatch(/renamed/);
    expect(wholeFileOnlyReason(parseUnifiedDiff('diff --git a/a b/a\nold mode 100644\nnew mode 100755\n'), false)).toMatch(/mode/);
  });
});

describe('the answer of a stage request', () => {
  it('is ok, or says why not', () => {
    expect(stageOutcome({ ok: true })).toEqual({ ok: true });
    expect(stageOutcome({ ok: false, error: 'index.lock exists' })).toEqual({ ok: false, error: 'index.lock exists', stale: false });
  });

  it('tells a changed file (STALE) from other failures', () => {
    expect(stageOutcome({ ok: false, error: 'The file changed', code: 'STALE' })).toEqual({ ok: false, error: 'The file changed', stale: true });
  });

  it('does not take nothing for success', () => {
    expect(stageOutcome(undefined).ok).toBe(false);
    expect(stageOutcome(null).ok).toBe(false);
  });
});

describe('what a row is and what is done with it', () => {
  it('says a conflict apart from a change, and which way each side goes', () => {
    expect(isConflicted(change('f.ts', 'UU'))).toBe(true);
    expect(isConflicted(change('a.ts', ' M'))).toBe(false);
    expect(stageVerb('staged')).toBe('Unstage');
    expect(stageVerb('unstaged')).toBe('Stage');
  });

  it('marks a side with nothing on it as unknown', () => {
    expect(sideLetter(change('b.ts', 'M '), 'unstaged')).toBe('?');
  });

  it('stages only the whole of a conflict, or of a diff with nothing to pick', () => {
    const combined = 'diff --cc f.txt\nindex 1111111,2222222..0000000\n--- a/f.txt\n+++ b/f.txt\n@@@ -1,1 -1,1 +1,1 @@@\n++both\n';
    expect(wholeFileOnlyReason(parseUnifiedDiff(combined), false)).toBe('A file in conflict can only be staged whole.');
    expect(wholeFileOnlyReason(parseUnifiedDiff(''), false)).toBe('Only the whole file can be staged.');
  });
});

describe('a range of lines, as Shift and a drag pick it', () => {
  const parsed = parseUnifiedDiff('--- a/f\n+++ b/f\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n');

  it('takes the changed lines between the two, in either order', () => {
    expect(linesBetween(parsed, 3, 6)).toEqual([4, 5]);
    expect(linesBetween(parsed, 6, 5)).toEqual([5]);
  });

  it('adds them to what was picked, or drops them from it', () => {
    expect([...withLines(new Set([4]), [5], true)]).toEqual([4, 5]);
    expect([...withLines(new Set([4, 5]), [4], false)]).toEqual([5]);
  });
});
