// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list-golden-driver.ts: the driver that plays a scenario of the project list against the React view and matches its steps with a
// golden. Here the golden is a spy, so the driver's own steps (the clock, the final step) are what is asserted.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { TIMEOUT, golden, runTwin, skip } from './list-golden-driver';
import { unchecked } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireProjectPage();
wireProjects();
wireSessions();
wireShell();
wireTerminal();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runTwin', () => {
  test('moves the fake clock with the scenario and ends with a step of what it left', { skip, timeout: TIMEOUT }, async () => {
    const matched = vi.spyOn(golden, 'matchGolden').mockReturnValue({ file: 'none' });
    let ticked = 0;
    await runTwin(
      'clock',
      {
        run: async (driver) => {
          await driver.tick(25);
          ticked += 25;
          await driver.settle();
        },
      },
      'list',
    );
    expect(ticked).toBe(25);
    expect(matched).toHaveBeenCalledTimes(1);
    const [name, value] = must(matched.mock.calls[0]);
    expect(name).toBe('list-clock');
    expect(unchecked<{ steps: Array<{ label: string }> }>(value).steps.map((step) => step.label)).toEqual(['end']);
  });
});
