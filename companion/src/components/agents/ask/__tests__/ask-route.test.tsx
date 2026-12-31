// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';
import { act } from 'react';

import AskRoute from '@/app/agents/ask';

let mockProps: object = {};
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ profileId: 'a1', sessionId: '../x', projectId: 'p', actionId: 'two words' }) }));
jest.mock('../AskScreen', () => ({
  AskScreen: (props: object) => {
    mockProps = props;
    return null;
  },
}));

describe('the address of Ask', () => {
  it('gives the screen ids alone', async () => {
    await act(async () => createRoot().render(<AskRoute />));
    expect(mockProps).toEqual({ profileId: 'a1', sessionId: undefined, projectId: 'p', actionId: undefined });
  });
});
