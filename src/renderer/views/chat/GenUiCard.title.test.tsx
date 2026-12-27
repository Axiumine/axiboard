// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The title in the head of show_ui's card: not said again above an interface that heads itself with it.
import { render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import type { GenUiRef } from '../../../../shared/src/chat/genui';
import { GenUiCard } from './GenUiCard';

vi.mock('../../genui/GenUiView', () => ({ GenUiView: () => null }));
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: vi.fn() }));
vi.mock('./send-line', () => ({ sendLine: vi.fn() }));

const ui = (extra: Partial<GenUiRef>): GenUiRef => ({ title: 'Plan', source: 'root = Card()', id: 'aB3dE6gH9j', error: null, running: false, ...extra });
const head = () => document.querySelector('.chat-genui-title')?.textContent;

describe('the title of the card', () => {
  test('is left to an interface that heads itself with it', () => {
    const { rerender } = render(<GenUiCard ui={ui({ source: 'root = Card([h])\nh = CardHeader("plan", "Q3")' })} sessionId="s1" />);
    expect(head()).toBe('');
    rerender(<GenUiCard ui={ui({ title: 'The "big" plan', source: 'h = InlineHeader( "The \\"big\\" plan ")' })} sessionId="s1" />);
    expect(head()).toBe('');
  });

  test('stays when the interface says another one, or is not drawn', () => {
    const { rerender } = render(<GenUiCard ui={ui({ source: 'h = CardHeader("Budget")\nt = TextContent("Plan")' })} sessionId="s1" />);
    expect(head()).toBe('Plan');
    for (const extra of [
      { running: true, id: null },
      { error: 'Parse error', id: null },
    ]) {
      rerender(<GenUiCard ui={ui({ source: 'h = CardHeader("Plan")', ...extra })} sessionId="s1" />);
      expect(head()).toBe('Plan');
    }
    // A string the parser would not read either.
    rerender(<GenUiCard ui={ui({ source: 'h = CardHeader("\\q")' })} sessionId="s1" />);
    expect(head()).toBe('Plan');
  });
});
