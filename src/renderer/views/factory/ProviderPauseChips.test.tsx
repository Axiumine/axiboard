// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import type { FactoryState } from '../../../common/factory/types';
import { stateOf } from './panels.scenarios';
import { ProviderPauseChips } from './ProviderPauseChips';
import type { ProviderPause } from './ProviderPauseChips';

const paused = (providerPause: ProviderPause): FactoryState => ({ ...stateOf(), providerPause } as FactoryState);

describe('the chips of a provider that is paused', () => {
  test('are none when no provider is paused', () => {
    expect(render(<ProviderPauseChips state={stateOf()} />).container.innerHTML).toBe('');
    expect(render(<ProviderPauseChips state={paused({})} />).container.innerHTML).toBe('');
  });

  test('name the provider and the reason', () => {
    render(<ProviderPauseChips state={paused({ codex: { reason: 'quota used up' }, opencode: { reason: 'login refused', until: '2026-12-19T08:00:00.000Z' } })} />);
    expect(screen.getByText('Codex paused: quota used up').title).toBe('');
    expect(screen.getByText('OpenCode paused: login refused').title).toMatch(/^Until /);
  });
});
