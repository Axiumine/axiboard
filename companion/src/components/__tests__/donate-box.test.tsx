// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { expect, it } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import { DonateBox } from '../DonateBox';

// The stores do not allow a donation in the phone app: its box is nothing there.

it('shows nothing on a phone', async () => {
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<DonateBox onClose={() => {}} />);
  });
  expect(textsOf(renderer)).toEqual([]);
  await act(async () => {
    renderer.unmount();
  });
});
