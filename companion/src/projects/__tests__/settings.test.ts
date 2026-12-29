// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import type { Project, Track } from '../model';
import { projectHue, trackColor } from '../settings';

const track = (id: string): Track => ({ id, name: id, status: 'active', cwd: null, cli: null, sessions: [] });

test("tracks of a project get different colors, from the project's hue", () => {
  const p = { id: 'p1', tracks: [track('a'), track('b')] } as Project;
  expect(projectHue('p1')).toBe(projectHue('p1'));
  expect(trackColor(p, p.tracks[0])).not.toBe(trackColor(p, p.tracks[1]));
  expect(trackColor(p, p.tracks[0])).toMatch(/^hsl\(\d+, 78%, 72%\)$/);
});
