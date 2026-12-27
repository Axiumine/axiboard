// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useViewing } from '../viewing';

const mockState = {
  viewing: null as string | null,
  setViewing: (id: string | null) => {
    mockState.viewing = id;
  },
};
jest.mock('@/store/connection', () => ({ useConnection: { getState: () => mockState } }));

const touch: Record<string, () => void> = {};
const keep = (id: string, touched: () => void) => {
  touch[id] = touched;
};
function Screen({ id, shown = true, on }: { id: string; shown?: boolean; on: typeof keep }) {
  on(id, useViewing(id, shown));
  return null;
}

let renderer: ReturnType<typeof createRoot>;
const show = (...screens: { id: string; shown?: boolean }[]) =>
  act(async () => {
    renderer.render(
      <>
        {screens.map((screen) => (
          <Screen key={screen.id} {...screen} on={keep} />
        ))}
      </>,
    );
  });

beforeEach(() => {
  renderer = createRoot();
});

it('the session used last is the one seen, and the one before takes its place when it closes', async () => {
  await show({ id: 'main' });
  expect(mockState.viewing).toBe('main');
  await show({ id: 'main' }, { id: 'own' });
  expect(mockState.viewing).toBe('own');
  touch.main!();
  expect(mockState.viewing).toBe('main');
  touch.own!();
  await show({ id: 'main' });
  expect(mockState.viewing).toBe('main');
  await show();
  expect(mockState.viewing).toBeNull();
});

it('a screen out of sight is not seen, whatever touches it', async () => {
  await show({ id: 'main', shown: false });
  touch.main!();
  expect(mockState.viewing).toBeNull();
  await show({ id: 'main' });
  expect(mockState.viewing).toBe('main');
  await show({ id: 'main', shown: false });
  expect(mockState.viewing).toBeNull();
});
