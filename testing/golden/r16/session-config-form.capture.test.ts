// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy session settings form (src/renderer/legacy/session-config-form.js,
// window.SessionConfigForm.mount) into testing/golden/r16/__goldens__/session-config-form-*.json:
// per scenario, the form's normalized HTML after each step, what getOverrides()
// and getOptions() give (or throw), the onChange payloads and the window.api calls.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r16/session-config-form.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import fs from 'node:fs';
import path from 'node:path';
import { FormRecorder, SCENARIOS } from './session-config-form.fixtures';
import type { FormDriver, FormHandle, MountArgs } from './session-config-form.fixtures';
import { captureTest, golden, legacyOrClassic } from '../capture';

const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// Without the legacy file (removed by R16 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'session-config-form.js'));

const hasForm = (w: object): w is { SessionConfigForm: { mount(c: Element, o: object): FormHandle } } => 'SessionConfigForm' in w;

const PAGE = '<!doctype html><html><body><script src="session-config.js"></script><script src="session-config-form.js"></script></body></html>';

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  captureTest(`session config form legacy golden: ${name}`, { skip }, async () => {
    const legacy = await golden.loadLegacy({ html: PAGE, results: scenario.results, time: Date.UTC(2026, 0, 1, 12) });
    const recorder = new FormRecorder();
    const hosts: string[] = [];
    const driver: FormDriver = {
      async mount(args: MountArgs) {
        const id = hosts.length ? `host${hosts.length + 1}` : 'host';
        await legacy.run((w) => {
          const host = w.document.createElement('div');
          host.id = id;
          w.document.body.appendChild(host);
          hosts.push(`#${id}`);
          const onChange = recorder.nextOnChange();
          recorder.mounted(() => {
            if (!hasForm(w)) throw new TypeError('SessionConfigForm is not on the page');
            return w.SessionConfigForm.mount(host, { ...args, onChange });
          });
        });
      },
      click: async (sel) => {
        await legacy.click(sel);
      },
      input: async (sel, value) => {
        await legacy.input(sel, value);
      },
      change: async (sel, value) => {
        await legacy.change(sel, value);
      },
      settle: () => golden.settle(),
      snap(label) {
        recorder.snap(
          label,
          hosts.map((sel) => legacy.html(sel)),
          legacy.fake.take(),
        );
      },
    };
    await scenario.run(driver);
    await golden.settle();
    golden.expectGolden(`session-config-form-${name}`, { steps: recorder.steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
