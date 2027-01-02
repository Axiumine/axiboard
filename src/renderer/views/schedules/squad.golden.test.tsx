// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "New squad" dialog (squad-dialog.tsx, installed through island.ts)
// against the goldens captured from the legacy squad-dialog.js
// (testing/golden/r16/squad.capture.test.ts): the same steps give the same
// markup, return values, window.api calls, reloads, alert calls and focus.
// Run: npx vitest run src/renderer/views/schedules/squad
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as React from 'react';
import ts from 'typescript';
import { SCENARIOS, playScenario } from '../../../../testing/golden/r16/squad.fixtures';
import { installSquad } from '../../../../testing/page-names/views/schedules/island';
import { golden } from '../../../../testing/golden-api';
import { unchecked } from '../../../../testing/stand-in';

// R23e: the module imports what it calls; the world's stubs on window stand for it.
vi.mock('../../app/shell/projects', async () => (await import('../../../../testing/window-forward')).callsToWindow(['loadProjects']));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const COMMON = path.join(import.meta.dirname, '../../../common');
const skip = !!golden.missingDeps();

/** As JSON.parse revives it: without the read of the folder whose mode the dialog tells, which the legacy one did not (SquadModes.test.tsx). */
function asLegacyHad(_key: string, value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const list: unknown[] = value;
  return list.filter((one) => unchecked<{ method?: string } | null>(one)?.method !== 'getScheduleContext');
}

/** squad-presets.ts as the page loads it: a classic script, types stripped. */
const squadPresets = (): string => ts.transpileModule(fs.readFileSync(path.join(COMMON, 'squad-presets.ts'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

describe('squad dialog, React twin against the legacy goldens', () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(name, { skip }, async () => {
      const scenario = make();
      const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: Date.UTC(2026, 0, 1, 12) });
      new vm.Script(squadPresets()).runInContext(env.dom.getInternalVMContext());
      installSquad();
      const steps = await playScenario(env, scenario);
      const had: unknown = JSON.parse(JSON.stringify({ steps }), asLegacyHad);
      expect(() => golden.matchGolden(`squad-${name}`, had, { dir: GOLDENS })).not.toThrow();
      await env.unmount();
    });
  }
});
