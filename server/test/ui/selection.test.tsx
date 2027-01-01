// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A selection is what lies between the two places of the caret, as in the desktop app: the character under the cursor is
// not part of it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { useState } from 'react';
import { fileURLToPath } from 'node:url';
import { TextField } from '../../src/ui/text-field';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const SOURCES = fileURLToPath(new URL('../../src/', import.meta.url));

test('what is typed or erased takes what is selected and no more, in a field of one line and of many', async () => {
  for (const multiline of [false, true]) {
    let written = 'abc';
    function Field() {
      const [value, setValue] = useState(written);
      const change = (next: string): void => {
        written = next;
        setValue(next);
      };
      return <TextField value={value} onChange={change} focused multiline={multiline} />;
    }
    const screen = await renderInShell(<Field />, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height: 8 });
    await screen.press('home', 'shift+right');
    await screen.type('X');
    assert.equal(written, 'Xbc');
    await screen.press('shift+right', 'backspace');
    assert.equal(written, 'Xc');
    // Backwards too.
    await screen.press('end', 'shift+left');
    await screen.type('Y');
    assert.equal(written, 'XY');
    await screen.destroy();
  }
});

test('every text area and input of the program selects that way', () => {
  const fields = readdirSync(SOURCES, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx'))
    .flatMap((name) =>
      readFileSync(`${SOURCES}${name}`, 'utf8')
        .split(/<(?:textarea|input)\b/)
        .slice(1)
        .map((rest) => ({ name, element: rest.split('/>', 1).join('') })),
    );
  assert.ok(fields.length >= 5);
  for (const { name, element } of fields) assert.ok(element.includes('selectionOccupancy="boundary"'), name);
  // The same files take the program's own elements, which have the keys of Home, End and undo (ui/text-keys.ts).
  for (const { name } of fields) assert.match(readFileSync(`${SOURCES}${name}`, 'utf8'), /\/text-keys';/, name);
});
