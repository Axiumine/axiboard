// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from 'vitest';
import { terminalOptions } from './terminal-options';

test('a shell is told by where it is listed; a CLI the user added by its id too, and nothing else of it', () => {
  expect(terminalOptions({})).toEqual({ type: 'terminal', projectId: null, trackId: null });
  expect(terminalOptions({ projectId: 'p', trackId: 't', otherCli: { id: 'mine', name: 'Mine' } })).toEqual({ type: 'terminal', projectId: 'p', trackId: 't', otherCliId: 'mine' });
});
