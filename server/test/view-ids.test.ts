// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view is opened by its id, a text: every id named under src/ is one that is registered.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALL_VIEWS } from '../src/views/index';

const SOURCES = fileURLToPath(new URL('../src/', import.meta.url));

const ids = new Set(ALL_VIEWS.map((view) => view.id));
const areas = new Set(ALL_VIEWS.map((view) => view.id.split('.')[0]));

/** The texts of a source that read as the id of a view: an area, a dot and a name. */
const named = (source: string): string[] => [...source.matchAll(/'([a-z-]+)\.[a-z-]+'/g)].filter((found) => areas.has(found[1])).map((found) => found[0].slice(1, -1));

test('every view id named in the sources is registered', () => {
  const files = readdirSync(SOURCES, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file));
  const unknown = files.flatMap((file) =>
    named(readFileSync(join(SOURCES, file), 'utf8'))
      .filter((id) => !ids.has(id))
      .map((id) => `${file}: ${id}`),
  );
  assert.deepEqual(unknown, []);
});
