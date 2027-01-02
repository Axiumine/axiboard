// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { ProjectSessionRow } from '@/components/projects/ListRows';
import { SessionRow } from '@/components/SessionRow';
import { OverviewCard } from '@/components/sessions/OverviewCard';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('@/store/connection', () => ({ request: jest.fn(), useConnection: (pick: (s: unknown) => unknown) => pick({ live: {} }), useCapability: () => true }));
jest.mock('@/projects/queries', () => ({ useProjectIcon: () => null }));
jest.mock('@/components/session-extras/SessionMarks', () => ({ SessionMarks: () => null }));
jest.mock('@/sessions/useLaunchIndex', () => ({ useLaunchIndex: () => new Map() }));
jest.mock('@/components/reorder/Reorder', () => ({ ReorderHandle: () => null }));
jest.mock('@/components/SearchStopBar', () => ({ LeaveOutButton: () => null }));
jest.mock('@/components/TerminalView', () => ({ TerminalView: () => null }));

afterEach(unmountAll);

const project = { id: 'p', name: 'Fernwood Shop', root: '/demo/shop', tracks: [{ id: 't', name: 'Checkout' }] } as never;

const nothing = () => {};
const rows: [string, (agentName?: string) => React.ReactElement][] = [
  ['the session row', (agentName) => <SessionRow session={{ sessionId: 's', projectPath: '/demo/shop', agentName }} state="running" onPress={nothing} onLongPress={nothing} />],
  ["a project's session row", (agentName) => <ProjectSessionRow session={{ sessionId: 's', projectPath: '/demo/shop', agentName }} project={null} showTrack={false} state="running" onPress={nothing} onLongPress={nothing} />],
  ['the Overview card', (agentName) => <OverviewCard session={{ sessionId: 's', projectPath: '/demo/shop', agentName }} state="running" live={false} width={300} attach={false} folder="shop" earlier={0} onOpen={nothing} onMaximize={nothing} onMore={nothing} onStop={nothing} />],
];

const spoken = (renderer: Awaited<ReturnType<typeof show>>) => [...textsOf(renderer), ...renderer.container.queryAll((node) => typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string)].join('\n');

describe.each(rows)('%s', (_name, row) => {
  it('names the agent of its session, and nothing for a session of none', async () => {
    expect(spoken(await show(row('Reviewer')))).toContain('Reviewer');
    expect(spoken(await show(row(undefined)))).not.toContain('agent');
  });
});

describe("a project's session row with its track and messages", () => {
  it.each([
    ['t', 'Checkout'],
    [undefined, 'General'],
  ])('says them with the agent: track %s', async (trackId, track) => {
    const row = <ProjectSessionRow session={{ sessionId: 's', projectPath: '/demo/shop', trackId, messageCount: 3, agentName: 'Reviewer' }} project={project} showTrack state="running" onPress={nothing} onLongPress={nothing} />;
    expect(spoken(await show(row))).toMatch(new RegExp(`Open, ${track}, agent Reviewer, .*3 msgs`));
  });
});
