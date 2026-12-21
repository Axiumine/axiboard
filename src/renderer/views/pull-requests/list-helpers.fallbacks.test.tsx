// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests' list helpers (list-helpers.ts) where the data is thin: no states to name, a repository read with no
// items, and a single draft.
import { expect, test } from 'vitest';
import { prMultiSummaryText, prPagedWords } from './list-helpers';
import type { MultiEntry } from './list-helpers';
import { unchecked } from '../../../../testing/stand-in';

const entry = (data: Record<string, unknown>): Pick<MultiEntry, 'data'> => unchecked<Pick<MultiEntry, 'data'>>({ data });

test('the states of the pages\' footer: none is nothing, two are joined', () => {
  expect(prPagedWords(null)).toBe('');
  expect(prPagedWords(undefined)).toBe('');
  expect(prPagedWords(['Closed', 'Merged'])).toBe('closed and merged');
});

test('a repository read with no items counts none, and one draft is not "drafts"', () => {
  expect(prMultiSummaryText([entry({ open: {} })])).toBe('1 repositories · 0 open');
  const one = prMultiSummaryText([entry({ open: { items: [{ isDraft: true }, { isDraft: false }] } })]);
  expect(one).toBe('1 repositories · 1 open, 1 draft');
  const two = prMultiSummaryText([entry({ open: { items: [{ isDraft: true }, { isDraft: true }] } }), entry({ loading: true })]);
  expect(two).toBe('2 repositories · 0 open, 2 drafts · reading…');
});

test('nothing read yet is "Reading pull requests…" while one is loading, and nothing otherwise', () => {
  expect(prMultiSummaryText([entry({ loading: true })])).toBe('Reading pull requests…');
  expect(prMultiSummaryText([entry({})])).toBe('');
});
