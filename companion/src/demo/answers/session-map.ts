// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { MapQuestion, MapThing, SessionMapAnswer } from '@axiboard/shared/session-map/types';

import { ROOTS } from '../sample/projects';
import type { Answers } from '../types';

// What the demo's session map has beside the lists: two questions to agents, some files, a document and a served page,
// and a session that carries on another. Every name here is invented.

const question = (id: string, sessionId: string, name: string, rest: Pick<MapQuestion, 'text' | 'outcome'> & { minutes: number }, now: number): MapQuestion => ({
  id,
  sessionId,
  agent: { id: null, name },
  cli: 'claude',
  text: rest.text,
  at: now - rest.minutes * 60_000,
  outcome: rest.outcome,
});

const file = (sessionId: string, path: string, kind: 'file' | 'document', changes: string): MapThing => ({ id: `${sessionId}:${path}`, sessionId, kind, name: path.split('/').at(-1)!, place: path, note: changes, at: null });

function answer(now: number): SessionMapAnswer {
  return {
    questions: [question('demo-q1', 'demo-offline-maps', 'Reviewer', { text: 'Is it safe to keep map tiles for a month?', outcome: 'answered', minutes: 12 }, now), question('demo-q2', 'demo-order-form', 'Designer', { text: 'Which fields does the cake order really need?', outcome: 'waiting', minutes: 3 }, now)],
    things: [
      file('demo-offline-maps', `${ROOTS.trail}/src/map/tileCache.ts`, 'file', '3 changes'),
      file('demo-offline-maps', `${ROOTS.trail}/src/map/MapView.tsx`, 'file', '1 change'),
      file('demo-release-notes', `${ROOTS.trail}/README.md`, 'document', '2 changes'),
      { id: 'demo-order-form:port-5173', sessionId: 'demo-order-form', kind: 'page', name: 'localhost:5173', place: 'http://localhost:5173', note: 'node', at: null },
    ],
    from: { 'demo-gallery': { sessionId: 'demo-order-form', link: 'continued' } },
    models: { 'demo-offline-maps': 'opus', 'demo-date-crash': 'sonnet' },
    titles: {},
  };
}

export const SESSION_MAP: Answers = {
  'get-session-map': ({ world }) => answer(world.now),
};
