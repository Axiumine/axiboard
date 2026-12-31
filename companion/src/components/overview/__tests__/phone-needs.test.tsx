// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import type { WidgetCell } from '@axiboard/shared/overview/cells';
import { usePhoneNeeds } from '../PhoneNeeds';

let mockNeeds: { projectId: string }[] = [];
const mockRead = jest.fn<(inView: boolean) => void>();
jest.mock('@/needs/useEveryNeeds', () => ({
  useEveryNeeds: (inView: boolean) => (mockRead(inView), { needs: mockNeeds, projects: [], refresh: async () => {} }),
}));
jest.mock('@/needs/useEverySession', () => ({ useEverySession: () => [] }));
jest.mock('@/components/needs/NeedList', () => {
  const { Text: Line } = jest.requireActual<typeof import('react-native')>('react-native');
  return { NeedList: ({ needs, inProject }: { needs: unknown[]; inProject?: boolean }) => <Line>{`${needs.length} cards${inProject ? ' in the project' : ''}`}</Line> };
});

const cells = ['kpi', 'needs', 'phase', 'working', 'waiting', 'todos'].map((id) => ({ id, h: 4, grows: true, place: { shape: 'one' } }) as WidgetCell);

function Page({ phone }: { phone: boolean }) {
  const drawn = usePhoneNeeds('p1', cells, { phone, inView: true });
  return (
    <>
      {drawn.top}
      <Text>{drawn.cells.map(({ id }) => id).join(' ')}</Text>
    </>
  );
}

beforeEach(() => {
  mockNeeds = [{ projectId: 'p1' }, { projectId: 'other' }];
  mockRead.mockClear();
});
afterEach(unmountAll);

describe('what waits on a phone’s Overview', () => {
  it('goes on top as cards, with Working first and no widget that says it again', async () => {
    expect(textsOf(await show(<Page phone />))).toEqual(['1 cards in the project', 'working kpi phase todos']);
  });

  it('leaves the widgets as they were while nothing of this project waits', async () => {
    mockNeeds = [{ projectId: 'other' }];
    expect(textsOf(await show(<Page phone />))).toEqual(['kpi needs phase working waiting todos']);
  });

  it('is not read where the Overview is wider than a phone', async () => {
    expect(textsOf(await show(<Page phone={false} />))).toEqual(['kpi needs phase working waiting todos']);
    expect(mockRead).toHaveBeenCalledWith(false);
    expect(mockRead).not.toHaveBeenCalledWith(true);
  });
});
