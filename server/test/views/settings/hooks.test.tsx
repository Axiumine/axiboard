// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useEffect, type ReactNode } from 'react';
import { useNote } from '../../../src/views/settings/use-note';
import { draw } from '../../support/harness';

function Failing(): ReactNode {
  const { note, report } = useNote();
  useEffect(() => {
    report('a', Promise.reject(new Error('It broke.')), () => undefined);
  }, [report]);
  return <text>{note && 'error' in note.note ? note.note.error : 'nothing'}</text>;
}

test('a change that fails without an answer is noted', async (t) => {
  const screen = await draw(<Failing />);
  t.after(screen.destroy);
  assert.match(await screen.frame(), /It broke\./);
});
