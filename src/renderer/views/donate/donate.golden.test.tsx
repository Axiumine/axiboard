// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box (src/renderer/views/donate, the React rewrite of
// donate-box.js) against the goldens captured from the legacy box (the golden
// harness's worked example): the same saved state gives the same bar, box,
// api calls and saved state, at load, after an hour of use, after a new amount
// and Donate, after the X, and for the box of the Settings.
// Run: npx vitest run src/renderer/views/donate/donate.golden.test.tsx
/// <reference types="node" />
import { test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as React from 'react';
import { DonateBar, DonateBox } from './DonateBox';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r6/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

const STATES: Record<string, Record<string, string>> = {
  fresh: {},
  due: { donateBox: JSON.stringify({ usageMs: 61 * 60 * 1000 }) },
  donated: { donateBox: JSON.stringify({ usageMs: 61 * 60 * 1000, donated: true }) },
};

type View = {
  localStorage: { dump(): Record<string, string> };
  snapshot(selector: string): { html: string; calls: unknown[] };
  tick(ms: number): Promise<void>;
  change(selector: string, value: string): Promise<unknown>;
  click(selector: string): Promise<unknown>;
  unmount(): Promise<void>;
};

async function bar(storage: Record<string, string>): Promise<View> {
  const env = golden.createEnv({ localStorage: storage, html: '<!doctype html><html><body><div id="donate-bar" hidden></div></body></html>' });
  const el = env.document.getElementById('donate-bar');
  return golden.renderReact(React.createElement(DonateBar, { bar: el }), { env, container: '#donate-bar', lexical: true });
}

const shot = (view: View, selector: string) => ({ ...view.snapshot(selector), storage: view.localStorage.dump() });

for (const [name, storage] of Object.entries(STATES)) {
  test(`donate bar React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const view = await bar(storage);
    const out: Record<string, unknown> = { loaded: shot(view, '#donate-bar') };
    await view.tick(60 * 60 * 1000);
    out.afterHour = shot(view, '#donate-bar');
    await view.change('#donate-bar .donate-amount', '4.99');
    await view.click('#donate-bar .donate-btn');
    out.afterDonate = shot(view, '#donate-bar');
    await view.unmount();
    golden.matchGolden(`donate-bar-${name}`, out, { dir: GOLDENS });
  });
}

test('donate bar React equals legacy: close', { skip, timeout: TIMEOUT }, async () => {
  const view = await bar(STATES.due!);
  await view.click('#donate-bar .donate-close');
  const out = shot(view, '#donate-bar');
  await view.unmount();
  golden.matchGolden('donate-bar-close', out, { dir: GOLDENS });
});

test('the Settings box (no X) equals buildDonateBox()', { skip, timeout: TIMEOUT }, async () => {
  const view: View = await golden.renderReact(React.createElement(DonateBox), { localStorage: {} });
  await view.click('.donate-btn');
  const out = shot(view, '.donate-box');
  await view.unmount();
  golden.matchGolden('donate-box-settings', out, { dir: GOLDENS });
});
