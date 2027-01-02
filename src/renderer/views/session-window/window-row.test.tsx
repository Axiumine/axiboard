// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from 'vitest';
import { rowOfState } from './window-row';

test('a live session no list holds yet: a CLI, a shell, and a CLI the user added, which keeps its name', () => {
  const pick = ({ summary, type, runtime, otherCli }: ReturnType<typeof rowOfState>) => ({ summary, type, runtime, otherCli });
  expect(pick(rowOfState('a', { sessionId: 'a', runtime: 'codex', projectPath: '/p' }))).toEqual({ summary: 'New session', type: undefined, runtime: 'codex', otherCli: undefined });
  expect(pick(rowOfState('b', { sessionId: 'b', type: 'terminal' }))).toEqual({ summary: 'Terminal', type: 'terminal', runtime: undefined, otherCli: undefined });
  const otherCli = { id: 'mine', name: 'Mine' };
  expect(pick(rowOfState('c', { sessionId: 'c', type: 'terminal', otherCli }))).toEqual({ summary: 'Mine', type: 'terminal', runtime: undefined, otherCli });
});
