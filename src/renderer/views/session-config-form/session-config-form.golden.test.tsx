// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session settings form (SessionConfigForm.tsx, mountSessionConfigForm)
// against the goldens captured from the legacy one (testing/golden/r16/
// session-config-form.capture.test.ts, written from the former session-config-form.js):
// the same steps give the same markup, getOverrides()/getOptions(), onChange
// payloads and window.api calls.
// Run: npx vitest run src/renderer/views/session-config-form
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test } from 'vitest';
import path from 'node:path';
import * as React from 'react';
import { FormRecorder, SCENARIOS } from '../../../../testing/golden/r16/session-config-form.fixtures';
import type { FormDriver, MountArgs } from '../../../../testing/golden/r16/session-config-form.fixtures';
import { mountSessionConfigForm } from './SessionConfigForm';
import { golden } from '../../../../testing/golden-api';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

describe('session config form, React twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: Date.UTC(2026, 0, 1, 12) });
      const recorder = new FormRecorder();
      const hosts: string[] = [];
      const driver: FormDriver = {
        mount(args: MountArgs) {
          const id = hosts.length ? `host${hosts.length + 1}` : 'host';
          return env.run((w: Window & typeof globalThis) => {
            const host = w.document.createElement('div');
            host.id = id;
            w.document.body.appendChild(host);
            hosts.push(`#${id}`);
            const onChange = recorder.nextOnChange();
            recorder.mounted(() => mountSessionConfigForm(host, { ...args, onChange }));
          });
        },
        click: async (sel) => {
          await env.click(sel);
        },
        input: async (sel, value) => {
          await env.input(sel, value);
        },
        change: async (sel, value) => {
          await env.change(sel, value);
        },
        settle: () => golden.settle(),
        snap(label) {
          recorder.snap(
            label,
            hosts.map((sel) => env.html(sel)),
            env.fake.take(),
          );
        },
      };
      await scenario.run(driver);
      await golden.settle();
      golden.matchGolden(`session-config-form-${name}`, { steps: recorder.steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      await env.unmount();
    });
  }
});
