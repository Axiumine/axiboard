// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useEffect, type ReactNode } from 'react';
import { useNote } from '../../../src/views/settings/use-note';
import { usePoll } from '../../../src/views/settings/use-poll';
import { draw } from '../../support/harness';

function Poller({ active, reload }: { readonly active: boolean; readonly reload: () => void }): ReactNode {
  usePoll(active, reload, 5);
  return <text>polling</text>;
}

test('what sends no event is read again while it shows', async () => {
  let reads = 0;
  const read = (): void => {
    reads += 1;
  };
  const idle = await draw(<Poller active={false} reload={read} />);
  const busy = await draw(<Poller active reload={read} />);
  await new Promise((resolve) => setTimeout(resolve, 40));
  await busy.destroy();
  await idle.destroy();
  assert.ok(reads > 0);
});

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
