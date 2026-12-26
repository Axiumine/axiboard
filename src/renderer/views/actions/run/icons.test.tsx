// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state icon of the run pages (icons.tsx): the glyph of the state's bucket, coloured by it, with its words for a screen reader.
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { RunStateInfo, StateBucket } from '../../../../../shared/src/actions-model';
import { first } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';
import { ACT_ICONS, StateIcon } from './icons';

afterEach(cleanup);

const icon = (): HTMLElement => first(document, '.act-state');

test('a state gets the glyph of its bucket, its label as the title and its words for a screen reader', () => {
  const state: RunStateInfo = { key: 'queued', bucket: 'queued', label: 'Queued', a11y: 'The run is queued', verb: 'queued' };
  render(<StateIcon state={state} size={20} />);
  expect(icon().className).toBe('act-state act-state--queued');
  expect(icon()).toHaveAttribute('title', 'Queued');
  expect(icon()).toHaveAttribute('aria-label', 'The run is queued');
  expect(icon().innerHTML).toContain('width="20"');
});

test('with no words of its own the label is read out, and the size is 14', () => {
  render(<StateIcon state={{ key: 'queued', bucket: 'queued', label: 'Queued', a11y: '', verb: 'queued' }} />);
  expect(icon()).toHaveAttribute('aria-label', 'Queued');
  expect(icon().innerHTML).toContain('width="14"');
});

test('no state is a queued one with no words', () => {
  render(<StateIcon state={null} />);
  expect(icon().className).toBe('act-state act-state--queued');
  expect(icon()).toHaveAttribute('title', '');
  expect(icon()).toHaveAttribute('aria-label', '');
});

test('a bucket without a glyph of its own is drawn as a queued one', () => {
  expect(ACT_ICONS).not.toHaveProperty('unheard-of');
  render(<StateIcon state={{ key: 'odd', bucket: unchecked<StateBucket>('unheard-of'), label: 'Odd', a11y: 'An odd state', verb: 'odd' }} />);
  expect(icon().className).toBe('act-state act-state--unheard-of');
  expect(icon().innerHTML).toBe(render(<span>{ACT_ICONS.queued(14)}</span>).container.firstElementChild?.innerHTML);
});
