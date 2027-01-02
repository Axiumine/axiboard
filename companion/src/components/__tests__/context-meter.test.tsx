// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import { ProjectSessionRow } from '@/components/projects/ListRows';
import { SessionHeader } from '@/components/session/SessionHeader';
import { SessionRow } from '@/components/SessionRow';
import type { ContextUsage } from '@axiboard/shared/remote/dto';

const mockState: { live: Record<string, { context?: ContextUsage }> } = { live: {} };

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
jest.mock('@/components/session/AboutSession', () => ({ AboutSession: () => null }));
jest.mock('@/components/page/ComputerLine', () => ({ InnerLine: () => null }));
jest.mock('@/store/connection', () => ({ request: jest.fn(), useConnection: (read: (state: typeof mockState) => unknown) => read(mockState), useCapability: () => false }));
jest.mock('@/projects/queries', () => ({ useProjectIcon: () => null }));
jest.mock('@/components/session-extras/SessionMarks', () => ({ SessionMarks: () => null }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => jest.fn() }));
jest.mock('@/sessions/useLaunchIndex', () => ({ useLaunchIndex: () => new Map() }));
jest.mock('@/sessions/refresh', () => ({ refreshSessionLists: jest.fn() }));
jest.mock('@/components/reorder/Reorder', () => ({ ReorderHandle: () => null }));
jest.mock('@/components/SearchStopBar', () => ({ LeaveOutButton: () => null }));
jest.mock('@/components/agents/quality/QualityBar', () => ({ QualityButtons: () => null }));

const session = { sessionId: 's1', projectPath: '/demo/app', name: 'Fix the parser' };
const nothing = () => {};
const rows: [string, React.ReactElement][] = [
  ['the session row', <SessionRow key="row" session={session} state="running" onPress={nothing} onLongPress={nothing} />],
  ["a project's session row", <ProjectSessionRow key="project" session={session} project={null} showTrack={false} state="running" onPress={nothing} onLongPress={nothing} />],
  ["the session's header", <SessionHeader key="header" title="Fix the parser" subtitle="Claude" state="running" tab="chat" onTab={nothing} showTabs={false} session={session} />],
];

const mounted: ReturnType<typeof createRoot>[] = [];
async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(element);
  });
  return renderer;
}
const labels = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string);

beforeEach(() => {
  mockState.live = {};
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
});

describe.each(rows)('the context on %s', (_name, element) => {
  it('is the count, with the words of the desktop', async () => {
    mockState.live = { s1: { context: { tokens: 142_000, window: null } } };
    const renderer = await show(element);
    expect(textsOf(renderer)).toContain('142k ctx');
    expect(labels(renderer).join('\n')).toContain('Context: 142k tokens');
  });

  it('says the share of a known window', async () => {
    mockState.live = { s1: { context: { tokens: 142_000, window: 258_000 } } };
    expect(labels(await show(element)).join('\n')).toContain('Context: 142k of 258k tokens (55%)');
  });

  it('is absent without a value', async () => {
    mockState.live = { s1: {} };
    const renderer = await show(element);
    expect(labels(renderer).join('\n')).not.toContain('Context');
    expect(textsOf(renderer).join('\n')).not.toContain('142k');
  });
});
