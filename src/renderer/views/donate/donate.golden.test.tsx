// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box of the Settings (src/renderer/views/donate, the React rewrite of donate-box.js) against its golden:
// the same box, the same api call for Donate, and nothing saved; and another amount, with its own PayPal page.
// Run: npx vitest run src/renderer/views/donate/donate.golden.test.tsx
/// <reference types="node" />
import { expect, test } from 'vitest';
import path from 'node:path';
import * as React from 'react';
import { golden } from '../../../../testing/golden-api';
import type { GoldenPage } from '../../../../testing/golden-api';
import { DonateBoxContent } from './DonateBox';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r6/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

const box = (): Promise<GoldenPage> => golden.renderReact(
  React.createElement('div', { className: 'donate-box' }, React.createElement(DonateBoxContent)), { localStorage: {} },
);

test('the box of the Settings, and Donate', { skip, timeout: TIMEOUT }, async () => {
  const view = await box();
  await view.click('.donate-btn');
  const out = { ...view.snapshot('.donate-box', {}), storage: view.localStorage.dump() };
  await view.unmount();
  golden.matchGolden('donate-box-settings', out, { dir: GOLDENS });
});

test('another amount opens its own PayPal page', { skip, timeout: TIMEOUT }, async () => {
  const view = await box();
  await view.change('.donate-amount', '4.99');
  await view.click('.donate-btn');
  const { calls } = view.snapshot('.donate-box', {});
  await view.unmount();
  expect(calls).toEqual([{ method: 'openExternal', args: ['https://www.paypal.com/paypalme/vinf/4.99EUR'] }]);
});
