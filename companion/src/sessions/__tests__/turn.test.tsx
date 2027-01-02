// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useCardsPage } from '@/components/sessions/useCardsPage';
import type { SessionView } from '@/projects/tabs';
import type { Session } from '../model';
import { useViewOverTurn, useWholeCard } from '../turn';

// What is on show across a turn of the phone, which builds the page again: its view, and a card enlarged to the whole page.

let mockWidth = 412;
jest.mock('@/layout/size', () => ({ useWindowWidth: () => mockWidth, useLayoutClass: () => 'compact' }));

type Show = (view: SessionView) => void;

async function mount(element: ReactElement) {
  const renderer = createRoot();
  const draw = async (next: ReactElement) => {
    await act(async () => renderer.render(next));
  };
  await draw(element);
  return { again: draw, leave: () => draw(<></>) };
}

function View({ id, view, show }: { id: string | null; view: SessionView; show: Show }) {
  useViewOverTurn(id, view, show);
  return null;
}

/** A page of `id` opened on Chat, switched to the terminal, and gone. */
async function leftOnTerminal(id: string | null) {
  const show = jest.fn<Show>();
  const page = await mount(<View id={id} view="chat" show={show} />);
  await page.again(<View id={id} view="terminal" show={show} />);
  await page.leave();
}

/** What a new page of `id` is told to show. */
async function toldOn(id: string | null) {
  const show = jest.fn<Show>();
  await mount(<View id={id} view="chat" show={show} />);
  return show.mock.calls;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockWidth = 412;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the view across a turn', () => {
  it('goes to the page the turn builds', async () => {
    await leftOnTerminal('a');
    mockWidth = 915;
    expect(await toldOn('a')).toEqual([['terminal']]);
  });

  it('is not for another session, nor for a page opened again without a turn', async () => {
    await leftOnTerminal('b');
    expect(await toldOn('b')).toEqual([]);
    await leftOnTerminal('b');
    mockWidth = 915;
    expect(await toldOn('c')).toEqual([]);
  });

  it('is gone when the page was left: nobody took it in time', async () => {
    await leftOnTerminal('d');
    jest.advanceTimersByTime(1000);
    mockWidth = 915;
    expect(await toldOn('d')).toEqual([]);
  });

  it('is not kept of a view that is not on the screen', async () => {
    await leftOnTerminal(null);
    mockWidth = 915;
    expect(await toldOn(null)).toEqual([]);
  });
});

type Seen = { card: Session | null; set: (card: Session | null) => void; cards: boolean };
const drawn = jest.fn<(seen: Seen) => void>();
const seen = () => drawn.mock.lastCall?.[0];

function Page() {
  const [card, set] = useWholeCard('p1');
  const cards = useCardsPage('p1');
  useEffect(() => drawn({ card, set, cards }));
  return null;
}

const session: Session = { sessionId: 's1', projectPath: '/demo/shop' };

describe('a card over the whole page', () => {
  it('stays on the page a turn builds, the cards even in a narrow window', async () => {
    const page = await mount(<Page />);
    expect(seen()).toMatchObject({ card: null, cards: false });
    await act(async () => seen()?.set(session));
    await page.leave();
    await page.again(<Page />);
    jest.advanceTimersByTime(5000);
    expect(seen()).toMatchObject({ card: session, cards: true });
    await act(async () => seen()?.set(null));
    expect(seen()).toMatchObject({ card: null, cards: false });
    await page.leave();
  });

  it('is forgotten once no page shows it', async () => {
    const page = await mount(<Page />);
    await act(async () => seen()?.set(session));
    await page.leave();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await page.again(<Page />);
    expect(seen()).toMatchObject({ card: null, cards: false });
    await page.leave();
  });

  it('stays while another page of the same project shows it', async () => {
    const under = await mount(<Page />);
    await act(async () => seen()?.set(session));
    const over = await mount(<Page />);
    await over.leave();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await under.again(<Page />);
    expect(seen()).toMatchObject({ card: session, cards: true });
    await act(async () => seen()?.set(null));
    await under.leave();
  });
});
