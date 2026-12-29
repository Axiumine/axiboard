// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { discardPlan, discardQuestion, ignorePattern } = require('../shared/src/git-change-actions.ts');
const { changeMenu, sectionChangesIn } = require('../shared/src/git-change-menu.ts');
const { stagingSections } = require('../shared/src/git-staging.ts');

const statusOf = (code) => {
  if (code === '??') return 'untracked';
  return code === 'UU' ? 'conflicted' : 'modified';
};
const change = (path, code) => ({
  path,
  code,
  indexStatus: code[0],
  worktreeStatus: code[1],
  status: statusOf(code),
  staged: code[0] !== ' ' && code[0] !== '?',
});

const all = [change('src/a.js', ' M'), change('src/new.txt', '??'), change('b.js', 'M '), change('c.txt', 'UU')];
const sections = Object.fromEntries(stagingSections(all).map((section) => [section.key, section]));
const can = { stage: true, discard: true, ignore: true };
const labels = (entries) => entries.map((entry) => entry.label);

describe('changeMenu', () => {
  it('offers Discard in Changes and the .gitignore entry that fits', () => {
    expect(labels(changeMenu(sections.changes, { path: 'src/new.txt', dir: false }, all, can))).toEqual(['Stage Changes', 'Discard Changes…', 'Add to .gitignore']);
    expect(labels(changeMenu(sections.changes, { path: 'src/a.js', dir: false }, all, can))).toEqual(['Stage Changes', 'Discard Changes…', 'Add to .gitignore and Remove from Git…']);
    expect(labels(changeMenu(sections.changes, { path: 'src', dir: true }, all, can))).toEqual(['Stage Changes', 'Discard Changes…', 'Add to .gitignore', 'Add to .gitignore and Remove from Git…']);
  });

  it('names a row that stands for a whole folder', () => {
    const folder = [change('build/', '??')];
    const section = stagingSections(folder).find((item) => item.key === 'changes');
    expect(labels(changeMenu(section, { path: 'build/', dir: false }, folder, can))).toEqual(['Stage Changes', 'Discard Changes…', 'Add Folder to .gitignore']);
    // With the short list the computer refuses to discard it, so it is not offered; a file still is.
    expect(labels(changeMenu(section, { path: 'build/', dir: false }, folder, { ...can, folded: true }))).toEqual(['Stage Changes', 'Add Folder to .gitignore']);
    expect(labels(changeMenu(sections.changes, { path: 'src/new.txt', dir: false }, all, { ...can, folded: true }))).toContain('Discard Changes…');
  });

  it('offers Discard on a folder row that holds a change to discard even with the short list, and not where it holds only new folders', () => {
    const mixed = [change('a/x.txt', ' M'), change('a/newdir/', '??'), change('b/new/', '??')];
    const section = stagingSections(mixed).find((item) => item.key === 'changes');
    const folded = { ...can, folded: true };
    expect(labels(changeMenu(section, { path: 'a', dir: true }, mixed, folded))).toContain('Discard Changes…');
    expect(labels(changeMenu(section, { path: 'b', dir: true }, mixed, folded))).not.toContain('Discard Changes…');
    expect(labels(changeMenu(section, { path: 'b', dir: true }, mixed, can))).toContain('Discard Changes…');
  });

  it('has no Discard in Staged Changes and nothing but staging on a conflict', () => {
    expect(labels(changeMenu(sections.staged, { path: 'b.js', dir: false }, all, can))).toEqual(['Unstage Changes', 'Add to .gitignore and Remove from Git…']);
    expect(labels(changeMenu(sections.merge, { path: 'c.txt', dir: false }, all, can))).toEqual(['Stage (Mark as Resolved)']);
  });

  it('keeps to what an older computer can do', () => {
    expect(labels(changeMenu(sections.changes, { path: 'src', dir: true }, all, { stage: true, discard: false, ignore: false }))).toEqual(['Stage Changes']);
  });

  it('marks what loses work as destructive', () => {
    const entries = changeMenu(sections.changes, { path: 'src', dir: true }, all, can);
    expect(entries.filter((entry) => entry.destructive).map((entry) => entry.action)).toEqual(['discard', 'untrack']);
  });
});

describe('sectionChangesIn', () => {
  it('takes the files of a folder from its own section only', () => {
    expect(sectionChangesIn(sections.changes, { path: 'src', dir: true }).map((item) => item.path)).toEqual(['src/a.js', 'src/new.txt']);
    expect(sectionChangesIn(sections.staged, { path: 'src', dir: true })).toEqual([]);
  });
});

describe('the shared rules, as the phone reads them', () => {
  it('asks the same question as the desktop and writes the same line', () => {
    expect(discardQuestion([change('src/new.txt', '??')]).confirm).toBe('Move to Trash');
    expect(ignorePattern('dist', true)).toBe('/dist/');
  });

  it('plans a Discard of what can be named and says what it leaves, in the short list', () => {
    const mixed = [change('a/x.txt', ' M'), change('a/newdir/', '??'), change('b/new/', '??')];
    const plan = discardPlan(mixed, null, true);
    expect(plan?.paths).toEqual(['a/x.txt']);
    expect(plan?.left).toBe(2);
    expect(plan?.question.detail).toBe('It goes back to its last staged or committed version. This cannot be undone. 2 folders with too many new files to list are left as they are.');
    expect(discardPlan(mixed, { path: 'b', dir: true }, true)).toBeNull();
    expect(discardPlan(mixed, null)?.paths).toEqual(['a/x.txt', 'a/newdir/', 'b/new/']);
  });
});

describe('what a row is not offered', () => {
  it('has no staging entry for a row that holds no change, or when nothing can stage', () => {
    expect(labels(changeMenu(sections.changes, { path: 'gone.txt', dir: false }, all, can))).toEqual([]);
    expect(labels(changeMenu(sections.changes, { path: 'src/new.txt', dir: false }, all, { ...can, stage: false }))).toEqual(['Discard Changes…', 'Add to .gitignore']);
  });

  it('speaks of Mercurial and its own ignore file, which is not offered to itself', () => {
    const hg = { ...can, hg: true };
    const changes = [change('.hgignore', '??'), change('note.txt', '??'), change('kept.txt', ' M')];
    const [section] = stagingSections(changes);
    expect(labels(changeMenu(section, { path: '.hgignore', dir: false }, changes, hg))).toEqual(['Stage Changes', 'Discard Changes…']);
    expect(labels(changeMenu(section, { path: 'note.txt', dir: false }, changes, hg))).toContain('Add to .hgignore');
    expect(labels(changeMenu(section, { path: 'kept.txt', dir: false }, changes, hg))).toContain('Add to .hgignore and Remove from Mercurial…');
  });
});
