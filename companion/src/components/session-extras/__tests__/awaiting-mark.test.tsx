// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { ProjectSessionRow } from '@/components/projects/ListRows';
import { SessionRow } from '@/components/SessionRow';
import { OverviewCard } from '@/components/sessions/OverviewCard';
import { shownState } from '@/sessions/model';
import type { LiveState } from '@axiboard/shared/remote/dto';
import { AwaitingMark } from '../AwaitingMark';

// What a session awaits, or runs in the background, on the phone's rows and cards.

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/projects/queries', () => ({ useProjectIcon: () => null, useMinute: () => 12 * 60_000 }));
jest.mock('@/session-extras/later', () => ({ useSessionsLater: () => ({ bySession: {} }) }));
jest.mock('@/session-extras/pull-requests', () => ({ useSessionPullRequests: () => ({ bySession: {} }) }));
jest.mock('@/components/agents/away/SendBackMark', () => ({ SendBackMark: () => null }));
jest.mock('@/components/agents/quality/ConflictMark', () => ({ ConflictMark: () => null }));
jest.mock('@/sessions/useLaunchIndex', () => ({ useLaunchIndex: () => new Map() }));
jest.mock('@/components/reorder/Reorder', () => ({ ReorderHandle: () => null }));
jest.mock('@/components/SearchStopBar', () => ({ LeaveOutButton: () => null }));
jest.mock('@/components/TerminalView', () => ({ TerminalView: () => null }));

const awaiting: LiveState['awaiting'] = { since: 0, until: 20 * 60_000, for: [{ kind: 'session', sessionId: 'a', title: 'Fix the cart' }] };
const background: LiveState['background'] = { count: 2, since: 0 };
const SHORT = 'Awaiting Fix the cart · 12m';

type Shown = Awaited<ReturnType<typeof show>>;
const labels = (renderer: Shown) => renderer.container.queryAll((node) => typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string);
/** The computer's word on the session, and the mark for it. */
const mark = async (live: object | undefined, attention: string[] = []) => {
  desktop.state.live = live ? { s1: live } : {};
  desktop.state.notices = { ready: new Set<string>(), attention: new Set(attention) };
  return show(<AwaitingMark sessionId="s1" />);
};

beforeEach(newDesktop);
afterEach(async () => {
  await unmountAll();
  desktop.state.live = {};
  desktop.state.notices = { ready: new Set<string>(), attention: new Set<string>() };
});

describe('the mark of a session that awaits', () => {
  it('says what it waits for and for how long, and that nothing is asked', async () => {
    const renderer = await mark({ awaiting, background });
    expect(textsOf(renderer)).toEqual([SHORT]);
    expect(labels(renderer).join()).toMatch(/^Awaiting Fix the cart since .* It goes on by itself: nothing is asked of you\.$/);
  });

  it('says what runs in the background when nothing is awaited', async () => {
    const renderer = await mark({ background });
    expect(textsOf(renderer)).toEqual(['2 background tasks running · 12m']);
    expect(labels(renderer).join()).toContain('The session itself has finished its turn.');
  });

  it('counts from the minute it was told, when that is newer than the clock of the page', async () => {
    const since = 13 * 60_000;
    expect(textsOf(await mark({ background: { count: 1, since } })).join()).toMatch(/^Background task running · /);
    expect(textsOf(await mark({ awaiting: { ...awaiting, since } })).join()).toMatch(/^Awaiting Fix the cart · /);
  });

  it.each([
    ['works', { awaiting, background, busy: true }, []],
    ['has a subagent at work', { awaiting, subagents: 1 }, []],
    ['asks', { awaiting, attention: true }, []],
    ['has a question kept by the computer', { awaiting }, ['s1']],
    ['is over', { awaiting, exited: true }, []],
    ['has neither', {}, []],
    ['is not known', undefined, []],
  ])('is absent while the session %s', async (_what, live, attention) => {
    expect(textsOf(await mark(live, attention))).toEqual([]);
  });
});

describe('a session that awaits', () => {
  const session = { sessionId: 's1', projectPath: '/demo/app', name: 'Ship it' };
  const nothing = () => {};
  const row = { session, state: 'awaiting', onPress: nothing, onLongPress: nothing } as const;
  const rows: [string, React.ReactElement][] = [
    ['the session row', <SessionRow key="row" {...row} />],
    ["a project's session row", <ProjectSessionRow key="project" {...row} project={null} showTrack={false} />],
    ['the Overview card', <OverviewCard key="card" session={session} state="awaiting" live width={300} attach={false} folder="app" earlier={0} onOpen={nothing} onMaximize={nothing} onMore={nothing} onStop={nothing} />],
  ];

  it.each(rows)('says it once to the eye and in the words read aloud, on %s', async (_name, element) => {
    desktop.state.live = { s1: { awaiting } };
    const renderer = await show(element);
    expect(textsOf(renderer).filter((text) => /awaiting/i.test(text))).toEqual([SHORT]);
    expect(labels(renderer).filter((label) => label.startsWith('Ship it'))).toEqual([expect.stringMatching(/awaiting/i)]);
  });

  it.each(rows.slice(0, 2))('says aloud what it waits for and until when, in place of the word, on %s', async (_name, element) => {
    desktop.state.live = { s1: { awaiting } };
    const [label] = labels(await show(element)).filter((one) => one.startsWith('Ship it'));
    expect(label).toMatch(/^Ship it, Awaiting Fix the cart since \d\d:\d\d, until \d\d:\d\d at most\. It goes on by itself: nothing is asked of you, \w/);
    expect(label).not.toMatch(/, awaiting/);
  });

  it('has a dot of its own: an outline, where the other states are full', async () => {
    desktop.state.live = { s1: { awaiting } };
    const dots = async (element: React.ReactElement) => (await show(element)).container.queryAll((node) => [node.props.style].flat(3).some((style: any) => style?.borderWidth === 1.5 && !style.backgroundColor)).length;
    expect(await dots(<SessionRow {...row} />)).toBe(1);
    expect(await dots(<SessionRow {...row} state="busy" />)).toBe(0);
  });

  it('is what the lists read from the computer', () => {
    expect(shownState('s1', { busy: false, attention: false, exited: false, starting: false, awaiting }, { ready: new Set(['s1']), attention: new Set() })).toBe('awaiting');
  });
});
