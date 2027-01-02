// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Text } from 'react-native';

import { pressText, textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import type { ListGroup, SessionFacts } from '@/sessions/view';
import { useStateChips } from '../StateChips';

// The chips of the terminals' page: a session is counted under what it does now.

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const ids = ['works', 'helped', 'waits', 'asks', 'reviewed', 'told', 'rests'];
const groups = [
  { key: 'g', cards: ids.map((id) => ({ id })), older: [] },
  { key: 'empty', cards: [], older: [] },
] as unknown as ListGroup[];
const facts = {
  live: { works: { busy: true }, helped: { subagents: 1 }, waits: { awaiting: { since: 1, until: 2, for: [] } }, asks: { attention: true }, reviewed: {}, told: {}, rests: {} },
  notices: { ready: new Set(['told', 'waits']), attention: new Set() },
  reviewing: new Set(['reviewed']),
} as unknown as SessionFacts;

function Page() {
  const { shown, chips } = useStateChips(groups, facts);
  return (
    <>
      {chips}
      <Text>{`shown: ${shown.flatMap((group) => group.cards.map((card) => card.id)).join(' ')}`}</Text>
    </>
  );
}

afterEach(unmountAll);

describe('the chips of the terminals', () => {
  it.each([
    ['All', ids],
    ['Needs you', ['asks', 'reviewed']],
    ['Working', ['works', 'helped']],
    ['Awaiting', ['waits']],
    ['Unread', ['told']],
  ])('%s shows its own', async (label, expected) => {
    const renderer = await show(<Page />);
    await pressText(renderer, textsOf(renderer).find((text) => text.startsWith(label)) ?? label);
    expect(textsOf(renderer)).toContain(`shown: ${expected.join(' ')}`);
  });
});
