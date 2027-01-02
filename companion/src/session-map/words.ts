// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the cards, the tree and the details of the session map say. The words themselves are the shared ones.
import { relativeTime, runtimeLabel } from '@/sessions/model';
import { ROW_STATE_WORDS } from '@axiboard/shared/session-state-word';
import type { SeenNode } from '@axiboard/shared/session-map/filters';
import type { MapNode } from '@axiboard/shared/session-map/types';
import { VEILED, counted, questionFacts, sessionFacts, thingFacts, type MapWords } from '@axiboard/shared/session-map/words';
import { formatBytes } from '@axiboard/shared/usage-chart';

export const MAP_WORDS: MapWords = {
  ago: (at) => relativeTime(new Date(at).toISOString()),
  cli: runtimeLabel,
  bytes: formatBytes,
};

/** The name of a card: a session's title, the question, the name of a file or page. */
export function nodeTitle(node: MapNode): string {
  if (node.kind === 'session') return node.owner.title;
  return node.kind === 'question' ? `“${node.question.text}”` : node.thing.name;
}

/** All a card says, for who hears it. */
export function nodeLabel({ node, isVeiled, isDimmed }: Pick<SeenNode, 'node' | 'isVeiled' | 'isDimmed'>): string {
  if (isVeiled) return VEILED;
  let words: string[];
  if (node.kind === 'session') words = [node.owner.title, node.owner.project.name, ...sessionFacts(node.owner, MAP_WORDS)];
  else if (node.kind === 'question') words = [`Question to ${node.question.agent.name}`, node.question.text, ...questionFacts(node.question, MAP_WORDS)];
  else words = [node.thing.name, node.thing.place, ...thingFacts(node.thing, MAP_WORDS)];
  return [...words, isDimmed ? 'dimmed by the filters' : ''].filter(Boolean).join(', ');
}

/** A line of the details: what it is and what it says. */
export type Fact = readonly [string, string];

const said = (rows: readonly (readonly [string, string | null | false])[]): Fact[] => rows.filter((row): row is Fact => !!row[1]);

function sessionRows({ owner }: Extract<MapNode, { kind: 'session' }>): Fact[] {
  const { state, project, agent, track, squad, cli, model, at, messages, context, pullRequest, memory } = owner;
  return said([
    ['State', ROW_STATE_WORDS[state]],
    ['Project', project.name],
    ['Agent', agent?.name ?? 'No agent'],
    ['Track', track],
    ['Squad', squad],
    ['CLI', [MAP_WORDS.cli(cli), model].filter(Boolean).join(', ')],
    ['Last activity', at !== null && MAP_WORDS.ago(at)],
    ['Messages', messages > 0 && counted(messages, 'message')],
    ['Context', context !== null && `${Math.round(context / 1000)}k tokens`],
    ['Pull request', pullRequest !== null && `#${pullRequest}`],
    ['Memory', memory !== null && MAP_WORDS.bytes(memory)],
  ]);
}

/** Every fact of a card, for its details. */
export function detailRows(node: MapNode): Fact[] {
  if (node.kind === 'session') return sessionRows(node);
  if (node.kind === 'question') {
    const [outcome, ago, cli] = questionFacts(node.question, MAP_WORDS);
    return said([
      ['Answered by', node.question.agent.name],
      ['On', cli!],
      ['When', ago!],
      ['Answer', outcome!],
    ]);
  }
  const { place, note, at } = node.thing;
  return said([
    [node.thing.kind === 'page' ? 'Address' : 'Place', place],
    ['Note', note],
    ['When', at !== null && MAP_WORDS.ago(at)],
  ]);
}
