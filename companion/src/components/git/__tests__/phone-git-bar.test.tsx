// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone's row over the history: Pull, Push, the branches shown and the other actions.
import { act } from 'react';
import { expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { GraphTools, PhoneGitBar } from '../GraphTools';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));

const tools = (push: (() => void) | null) => <GraphTools push={push} busy={false} names={['main']} chosen="all" onChoose={() => {}} />;

it('has Pull, Push, the branches and the other actions in one row', async () => {
  const pull = jest.fn();
  const push = jest.fn();
  const more = jest.fn();
  const renderer = createRoot();
  await act(async () => renderer.render(<PhoneGitBar above={null} pull={{ branch: 'main', upstream: 'origin/main', onPress: pull }} busy={false} tools={tools(push)} onMore={more} />));
  expect(textsOf(renderer)).toEqual(['Pull', 'Push', 'All branches']);
  await pressLabel(renderer, 'Pull origin/main into main');
  await pressLabel(renderer, 'Push');
  await pressLabel(renderer, 'Selection and repository actions');
  expect([pull, push, more].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1]);
});

it('has no Pull without an upstream', async () => {
  const renderer = createRoot();
  await act(async () => renderer.render(<PhoneGitBar above={null} pull={null} busy={false} tools={tools(null)} onMore={() => {}} />));
  expect(textsOf(renderer)).toEqual(['All branches']);
});
