// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ago, ROOTS } from './projects';

// The made-up conversations of the demo, as transcript entries (read-session-entries).

export type Entry = { type: 'user' | 'assistant'; uuid: string; timestamp: string; message: { content: unknown } };

type Line = { you: string } | { agent: string } | { tool: string; input: Record<string, unknown>; result?: string } | { thinking: string };

const MAPS: Line[] = [
  { you: 'Let hikers download a trail map and use it without a signal.' },
  { thinking: 'The map view already takes a tile source. A second source that reads from a local cache would cover it.' },
  { agent: 'I will add a local tile cache and a **Download** button on the trail page. First I look at how the map loads its tiles.' },
  { tool: 'Read', input: { file_path: `${ROOTS.trail}/src/map/MapView.tsx` }, result: 'export function MapView({ trail }: Props) {\n  return <Map tiles={onlineTiles} route={trail.route} />;\n}' },
  { tool: 'Write', input: { file_path: `${ROOTS.trail}/src/map/tileCache.ts`, content: 'export async function downloadTiles(trail: Trail) {}' }, result: 'File created successfully' },
  { tool: 'Bash', input: { command: 'npm test -- tileCache' }, result: 'Tests: 6 passed, 6 total' },
  { agent: 'The tile cache works and its 6 tests pass. Next: the Download button, with a progress bar and the size on disk before you confirm.' },
];

const CRASH: Line[] = [
  { you: 'The app crashes when a note is dated on 29 February.' },
  { tool: 'Grep', input: { pattern: 'new Date\\(year - 1' }, result: 'src/notes/history.ts:14:  const lastYear = new Date(year - 1, month, day);' },
  { agent: 'Found it: `lastYear` builds 29 February of a year that has none, and the date picker rejects it.' },
  {
    tool: 'AskUserQuestion',
    input: {
      questions: [
        {
          question: 'Which date should "one year ago" show for 29 February?',
          header: 'Leap day',
          multiSelect: false,
          options: [
            { label: '28 February', description: 'Stays in the same month' },
            { label: '1 March', description: 'The day after 28 February' },
          ],
        },
      ],
    },
  },
];

const ORDERS: Line[] = [
  { you: 'Add an order form for birthday cakes.' },
  { tool: 'Write', input: { file_path: `${ROOTS.bakery}/src/order.html`, content: '<form id="order">…</form>' }, result: 'File created successfully' },
  { agent: 'The order form is ready:\n\n- cake size and flavour\n- pick-up day, at least **two days** ahead\n- a note for the message on the cake\n\nIt checks the fields before sending. Shall I add a confirmation email?' },
];

const NOTES: Line[] = [
  { you: 'Write the notes for version 2.1.' },
  { tool: 'Bash', input: { command: 'git log --oneline v2.0..HEAD' }, result: '4c1a9e2 feat: share a note as a picture\n7b02d51 fix: photos rotated twice' },
  { agent: '## Version 2.1\n\n- Share a note as a picture\n- Photos are no longer rotated twice' },
];

const GALLERY: Line[] = [{ you: 'The gallery page is slow on old phones.' }, { agent: 'The page loaded every photo at full size. It now serves smaller copies and loads them as you scroll: the first view went from 6.2 to 1.1 MB.' }];

const JSON_FLAG: Line[] = [{ you: 'Add a --json flag to the forecast command.' }, { agent: 'Done: `forecast --json` prints the same data as the table, one object per day.' }];

const LINES: Record<string, Line[]> = {
  'demo-offline-maps': MAPS,
  'demo-date-crash': CRASH,
  'demo-order-form': ORDERS,
  'demo-release-notes': NOTES,
  'demo-gallery': GALLERY,
  'demo-json-output': JSON_FLAG,
};

let serial = 0;
const nextId = () => `demo-entry-${++serial}`;

export const userEntry = (text: string, timestamp: string): Entry => ({ type: 'user', uuid: nextId(), timestamp, message: { content: text } });
export const agentEntry = (text: string, timestamp: string): Entry => ({ type: 'assistant', uuid: nextId(), timestamp, message: { content: [{ type: 'text', text }] } });
export const resultEntry = (toolUseId: string, content: string, timestamp: string): Entry => ({ type: 'user', uuid: nextId(), timestamp, message: { content: [{ type: 'tool_result', tool_use_id: toolUseId, content }] } });

function entriesOf(line: Line, timestamp: string): Entry[] {
  if ('you' in line) return [userEntry(line.you, timestamp)];
  if ('agent' in line) return [agentEntry(line.agent, timestamp)];
  if ('thinking' in line) return [{ type: 'assistant', uuid: nextId(), timestamp, message: { content: [{ type: 'thinking', thinking: line.thinking }] } }];
  const id = nextId();
  const call: Entry = { type: 'assistant', uuid: nextId(), timestamp, message: { content: [{ type: 'tool_use', id, name: line.tool, input: line.input }] } };
  return line.result === undefined ? [call] : [call, resultEntry(id, line.result, timestamp)];
}

/** Each sample conversation, its last message a few minutes old. */
export function demoTranscripts(now: number): Record<string, Entry[]> {
  return Object.fromEntries(Object.entries(LINES).map(([id, lines]) => [id, lines.flatMap((line, index) => entriesOf(line, ago(now, lines.length - index + 1)))]));
}
