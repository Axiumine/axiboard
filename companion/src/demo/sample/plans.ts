// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Phase, PlanItem } from '@axiboard/shared/remote/dto';

// The made-up plan and todos of each demo project.

export type DemoPlan = { phases: Phase[]; todos: PlanItem[] };

const item = (id: string, text: string, done = false): PlanItem => ({ id, line: 0, text, done });

const phase = (id: string, title: string, items: PlanItem[]): Phase => ({ id, title, line: 0, headingDone: null, items, ticked: 0, done: false });

export function demoPlans(): Record<string, DemoPlan> {
  return {
    trail: {
      phases: [
        phase('t-p1', 'Phase 1: Notes and photos', [item('t-1', 'Write a note with photos', true), item('t-2', 'Show the note on the map', true)]),
        phase('t-p2', 'Phase 2: Offline maps', [item('t-3', 'Keep map tiles on the phone', true), item('t-4', 'Download button with progress'), item('t-5', 'Show the space a trail takes')]),
        phase('t-p3', 'Phase 3: Share a trail', [item('t-6', 'Export the route as a file'), item('t-7', 'Share a note as a picture')]),
      ],
      todos: [item('t-t1', 'Ask testers about the map colours in sunlight'), item('t-t2', 'Update the screenshots on the website'), item('t-t3', 'Fix photos rotated twice', true)],
    },
    bakery: {
      phases: [phase('b-p1', 'Phase 1: Cake orders', [item('b-1', 'Order form with checks', true), item('b-2', 'Confirmation email')])],
      todos: [item('b-t1', 'New photos of the spring cakes')],
    },
    weather: {
      phases: [phase('w-p1', 'Phase 1: Machine-readable output', [item('w-1', 'Add --json', true), item('w-2', 'Describe the fields in the README')])],
      todos: [],
    },
  };
}
