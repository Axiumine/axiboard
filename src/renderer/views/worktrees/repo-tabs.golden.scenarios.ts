// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The made-up inputs of repo-tabs.golden.test.tsx: sets of repositories, selections and options.
import { unchecked } from '../../../../testing/stand-in';
import type { RepoSelection, RepoTabRepo, RepoTabsOpts } from './repo-tabs';

export type Sel = Partial<RepoSelection> | null | undefined;

export const A = { path: '/work/alpha' };
const B = { path: '/work/beta', label: 'Beta repo' };
const C = { path: '/work/gamma', title: 'The gamma repository' };
const D = { path: '/work/delta/', colorKey: '/work/other' };

export const REPO_SETS: Record<string, RepoTabRepo[] | null | undefined> = {
  undefined: undefined,
  null: null,
  empty: [],
  one: [A],
  two: [A, B],
  three: [A, B, C],
  four: [A, B, C, D],
  longNames: [
    { path: '/a/' + 'very-long-repository-name-'.repeat(8), title: 'T'.repeat(200) },
    { path: '/b', label: 'L'.repeat(120) },
    { path: '/c' },
  ],
  escaping: [
    { path: '/w/a<b>&"q\'', label: 'A <script>alert(1)</script> & "x" \'y\'', title: 'title "q" & <t>' },
    { path: '/w/b&amp;c', label: '&lt;already&gt;' },
    { path: '/w/c', label: '', title: '' },
  ],
  paths: [
    { path: 'C:\\Users\\me\\proj' },
    { path: '/' },
    { path: '/trailing/slash///' },
    { path: 'relative/name' },
    { path: '/üñí/çödé repo' },
  ],
  labelsFallback: [{ path: '/x', label: unchecked<string>(undefined) }, { path: '/y', label: '' }, { path: '/z/', label: 'Z' }],
};

export const SELECTIONS: Record<string, Sel> = {
  undefined: undefined,
  null: null,
  empty: { primary: null, paths: [] },
  primaryOnly: { primary: '/work/alpha' },
  one: { primary: '/work/alpha', paths: ['/work/alpha'] },
  second: { primary: '/work/beta', paths: ['/work/beta'] },
  two: { primary: '/work/alpha', paths: ['/work/alpha', '/work/beta'] },
  twoPrimaryLast: { primary: '/work/beta', paths: ['/work/alpha', '/work/beta'] },
  all: { primary: '/work/gamma', paths: ['/work/alpha', '/work/beta', '/work/gamma', '/work/delta/', '/b', '/c'] },
  primaryNotInPaths: { primary: '/work/gamma', paths: ['/work/alpha'] },
  unknown: { primary: '/nope', paths: ['/nope', '/nada'] },
  pathsNoPrimary: { primary: null, paths: ['/work/beta', '/work/gamma'] },
  forEscaping: { primary: '/w/b&amp;c', paths: ['/w/b&amp;c', '/w/c'] },
  forLong: { primary: '/b', paths: ['/b', '/c'] },
  forPaths: { primary: '/', paths: ['/', 'relative/name', 'C:\\Users\\me\\proj'] },
  forFallback: { primary: '/y', paths: ['/x', '/y'] },
};

const COLORS = {
  '/work/alpha': '#4fb3ff',
  '/work/beta': 'rgb(255, 138, 92)',
  '/work/gamma': 'red',
  '/work/other': '#3fd0a4',
  '/work/delta/': '#ffffff',
  '/b': '',
  '/c': '#abc"; background: url(x)',
  '/w/c': '#e3b341',
};

export const OPTS: Record<string, RepoTabsOpts | undefined> = {
  undefined: undefined,
  empty: {},
  multiFalse: { multi: false },
  multi: { multi: true },
  colors: { colors: COLORS },
  multiColors: { multi: true, colors: COLORS },
  multiNullColors: { multi: true, colors: null },
  falsyMulti: { multi: unchecked<boolean>(0), colors: COLORS },
};
