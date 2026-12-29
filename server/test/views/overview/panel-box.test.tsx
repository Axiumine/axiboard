// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A panel drawn: its frame, its lines and the one under the cursor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PanelBox } from '../../../src/views/overview/panel-box';
import type { Panel } from '../../../src/views/overview/panel-model';
import { draw } from '../../support/harness';
import { held } from '../../support/work';

const panel: Panel = {
  id: 'note',
  title: 'Note',
  count: '2 lines',
  opens: null,
  entries: [
    { key: 'a', text: 'A heading', strong: true },
    { key: 'b', text: 'A row', detail: 'with more\nunder it', open: { op: 'new-session' } },
  ],
};

test('headings are loud, a detail stands under its row and the selected row is marked', async () => {
  const chosen: string[] = [];
  const screen = await draw(
    <box flexDirection="column">
      <PanelBox panel={panel} current selected="b" onSelect={(entry) => chosen.push(entry.key)} />
      <PanelBox panel={{ ...panel, id: 'plan', count: '' }} current={false} selected="b" onSelect={() => undefined} />
    </box>,
    { width: 60, height: 14 },
  );
  const destroy = held(screen.destroy);
  const frame = await screen.frame();
  for (const words of ['● Note · 2 lines', 'A HEADING', '› A row', 'with more under it']) assert.ok(frame.includes(words), words);
  await screen.click('A row');
  assert.deepEqual(chosen, ['b']);
  await destroy();
});
