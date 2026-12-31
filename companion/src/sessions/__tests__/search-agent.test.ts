// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { titleMatches } from '../search-stop';

jest.mock('@/store/connection', () => ({ useConnection: {}, request: jest.fn() }));

describe('session search', () => {
  it('finds a session by the name of its agent', () => {
    const session = { name: 'Basket', agentName: 'Night triage' };
    expect(titleMatches(session, ' night ')).toBe(true);
    expect(titleMatches(session, 'reviewer')).toBe(false);
    expect(titleMatches({ name: 'Basket' }, 'night')).toBe(false);
    expect(titleMatches(session, ' ')).toBe(false);
  });
});
