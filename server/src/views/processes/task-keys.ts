// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the line the cursor is on.
import type { KeyBinding } from '../../ui/contract';
import type { OwnerLine, ProcessLine, TaskLine } from './owner-lines';

export interface TaskActions {
  readonly stop: (line: OwnerLine) => void;
  readonly force: (line: OwnerLine) => void;
  readonly kill: (line: ProcessLine) => void;
  readonly openSession: (line: OwnerLine) => void;
  readonly refresh: () => void;
}

function ownerKeys(line: OwnerLine, actions: TaskActions): KeyBinding[] {
  const keys: KeyBinding[] = [];
  if (line.step === 'stop') keys.push({ key: 'x', label: 'stop', run: () => actions.stop(line) });
  if (line.step === 'force') keys.push({ key: 'x', label: 'force kill', run: () => actions.force(line) });
  if (line.owner.kind === 'session') keys.push({ key: 'o', label: 'open session', run: () => actions.openSession(line) });
  return keys;
}

function processKeys(line: ProcessLine, actions: TaskActions): KeyBinding[] {
  if (line.step === 'root') return [];
  return [{ key: 'x', label: line.step === 'force' ? 'force kill' : 'kill', run: () => actions.kill(line) }];
}

export function taskKeys(line: TaskLine | undefined, actions: TaskActions): KeyBinding[] {
  const refresh: KeyBinding = { key: 'r', label: 'refresh', run: actions.refresh };
  if (line?.kind === 'owner') return [...ownerKeys(line, actions), refresh];
  if (line?.kind === 'process') return [...processKeys(line, actions), refresh];
  return [refresh];
}
