// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Installing the schedules subscribes to main's 'schedule-due' and to the Conditions switch once, through the model.
import { expect, test, vi } from 'vitest';

const [subscribe, follow] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('./schedules-model', () => ({ subscribeScheduleDue: subscribe, followConditionsSwitch: follow }));

import { installSchedules, installSchedulesIsland } from './island';

test('installSchedules subscribes to schedule-due', () => {
  installSchedules();
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(follow).toHaveBeenCalledTimes(1);
});

test('the island installs exactly what installSchedules does', () => {
  subscribe.mockClear();
  installSchedulesIsland();
  expect(subscribe).toHaveBeenCalledTimes(1);
});
