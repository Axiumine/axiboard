// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { LEVEL_CHANGED, NOTHING_MARKED, autonomyChange, fromLine, runLabel, type AutonomyChange } from './factory-consent-text';
import { AUTONOMY_LEVELS, autonomyLabel } from './factory-labels';
import type { FactoryAutonomy } from './factory-types';
import type { FactoryRemoteAction } from './remote/dto-factory';

// Changing the level of autonomy: the list of the four levels, the confirmation of a change and the request it makes, as the
// desktop's AutonomySelect and AutonomyDialog do. The engine checks everything again (the project's name for L3).

type LevelRow = {
  value: FactoryAutonomy;
  label: string;
  description: string;
  current: boolean;
};

/** The four levels, from L0 to L3, with the one the project is at. */
function levelRows(current: FactoryAutonomy): LevelRow[] {
  return AUTONOMY_LEVELS.map((level) => ({
    value: level.value,
    label: autonomyLabel(level.value),
    description: level.description,
    current: level.value === current,
  }));
}

/** What a screen reader says of the row of the level: its name, the level and what the level does. */
const levelRowLabel = (caption: string, view: { autonomyLabel: string; autonomyNote: string }): string => `${caption}: ${view.autonomyLabel}. ${view.autonomyNote}`;

/** What choosing a level does: nothing for the one it is at, else it opens the confirmation. */
function pickOutcome(row: LevelRow): 'same' | 'confirm' {
  return row.current ? 'same' : 'confirm';
}

type Confirmation = AutonomyChange & { title: string };

/** What the confirmation of going from `from` to `to` says, and whether it asks for the project's name. */
function confirmationOf(from: FactoryAutonomy, to: FactoryAutonomy, projectName: string): Confirmation {
  const change = autonomyChange(from, to);
  return { ...change, intro: fromLine(from, change), title: `${autonomyLabel(to)} — ${projectName}` };
}

/**
 * The request of Apply (and of Apply and run): it names the level the user saw, so the computer leaves it alone when the level moved
 * on, and the project's name only where the engine asks for it (`typed` is undefined elsewhere).
 */
function autonomyAction(move: { from: FactoryAutonomy; to: FactoryAutonomy }, typed: string | undefined, runNow: boolean): FactoryRemoteAction {
  return { op: 'autonomy', from: move.from, to: move.to, ...(typed === undefined ? {} : { typed }), ...(runNow ? { runNow } : {}) };
}

/** Whether the engine's answer says the level changed meanwhile: the confirmation is out of date. */
const levelChanged = (error: string | null): boolean => error?.startsWith(LEVEL_CHANGED) === true;

/** Whether Apply can be pressed: no request is on its way, the level did not change meanwhile, and for L3 the name is exactly the project's. */
function applyState(now: { typed: boolean; text: string; projectName: string; busy: boolean; error: string | null }): { ready: boolean; changed: boolean } {
  const changed = levelChanged(now.error);
  return { changed, ready: !now.busy && !changed && (!now.typed || now.text === now.projectName) };
}

/** The button that applies the level and queues the marked work: off when nothing is marked, and it says why. */
function runChoice(marked: number): { label: string; disabled: boolean; hint: string | null } {
  return { label: runLabel(marked), disabled: marked === 0, hint: marked === 0 ? NOTHING_MARKED : null };
}

export type { LevelRow, Confirmation };
export { levelRows, levelRowLabel, pickOutcome, confirmationOf, autonomyAction, levelChanged, applyState, runChoice };
