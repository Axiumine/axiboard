// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { HOME, ROOTS } from './projects';

// The made-up files of the demo, by folder and then by path inside it.

export type Tree = Record<string, Record<string, string>>;

const MAP_VIEW = `import { Map } from './Map';
import { onlineTiles } from './tiles';
import { cachedTiles } from './tileCache';

export function MapView({ trail, offline }: Props) {
  const tiles = offline ? cachedTiles(trail.id) : onlineTiles;
  return <Map tiles={tiles} route={trail.route} />;
}
`;

const TILE_CACHE = `export async function downloadTiles(trail: Trail, onProgress: (done: number) => void) {
  const tiles = tilesAround(trail.route);
  for (const [index, tile] of tiles.entries()) {
    await cache.put(tile.key, await fetchTile(tile));
    onProgress((index + 1) / tiles.length);
  }
}

export const cachedTiles = (trailId: string) => cache.source(trailId);
`;

const README = `# Trail Notes

A journal for hikers: note what you saw on a trail, with photos and the map of the route.

## Features

- Notes with photos and a place on the map
- "One year ago" reminders
- Offline maps (in progress)

## Run it

    npm install
    npm start
`;

const PROJECT_NOTES = {
  trail: '# Notes\n\nBeta testers meet on Friday.\n',
  bakery: '# Notes\n\nThe shop is closed on Mondays.\n',
  weather: '# Notes\n\nKeep the output short.\n',
};

export function demoFiles(): Tree {
  return {
    [ROOTS.trail]: {
      'README.md': README,
      'CLAUDE.md': '# Trail Notes\n\n- Write a test with every change.\n- Keep screens readable in bright sunlight.\n',
      'package.json': '{\n  "name": "trail-notes",\n  "version": "2.1.0",\n  "scripts": { "start": "expo start", "test": "jest" }\n}\n',
      'src/map/MapView.tsx': MAP_VIEW,
      'src/map/tileCache.ts': TILE_CACHE,
      'src/notes/history.ts': 'export function oneYearAgo(date: Date) {\n  return new Date(date.getFullYear() - 1, date.getMonth(), date.getDate());\n}\n',
    },
    [ROOTS.bakery]: {
      'README.md': '# Bakery Website\n\nOpening hours, the menu, a photo gallery and the cake order form.\n',
      'src/order.html': '<form id="order">\n  <label>Pick-up day <input type="date" required /></label>\n  <button>Order the cake</button>\n</form>\n',
      'src/styles.css': 'body {\n  font-family: system-ui, sans-serif;\n  color: saddlebrown;\n}\n',
    },
    [ROOTS.weather]: {
      'README.md': '# Weather CLI\n\nThe forecast in your terminal: `forecast Oslo --json`.\n',
      'src/forecast.py': 'def forecast(city: str, as_json: bool = False) -> str:\n    days = fetch(city)\n    return to_json(days) if as_json else to_table(days)\n',
    },
    ...Object.fromEntries(Object.entries(PROJECT_NOTES).map(([id, note]) => [`${HOME}/Axiboard/${id}`, { 'note.md': note, 'memory.md': '# Memory\n\n- Test on an old phone before a release.\n' }])),
    [`${HOME}/.claude`]: {
      'CLAUDE.md': '# How I like to work\n\n- Small commits with clear messages.\n- Tell me what you did not check.\n',
      'plans/offline-maps.md': '# Offline maps\n\n1. Keep map tiles on the phone.\n2. A Download button with progress.\n3. Say how much space a trail takes.\n',
      'plans/order-form.md': '# Cake order form\n\n1. Form and checks.\n2. Confirmation email.\n',
    },
  };
}
