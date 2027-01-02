// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as a Markdown list: what is in sight, each card under the one it came from.
import type { SeenMap, SeenNode } from './filters';
import { byProject } from './layout';
import type { MapThing } from './types';
import { VEILED, originSentence, questionFacts, sessionFacts, thingFacts } from './words';
import type { MapWords } from './words';

/** A text as it is: nothing in it is read as Markdown, and it takes one line. */
const plain = (text: string): string => text.replace(/\s+/g, ' ').replace(/([\\`*_[\]<>#|~])/g, '\\$1');

/** A path or an address between backticks, more of them than it has in it. */
function code(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return longest ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

const facts = (list: readonly string[]): string => list.map(plain).join(' · ');

function thingLine(thing: MapThing, words: MapWords): string {
  const about = facts(thingFacts(thing, words));
  const said = about && ` (${about})`;
  if (thing.kind === 'more') return `${plain(thing.name)}${said}`;
  return `${thing.kind === 'page' ? 'Page' : 'File'}: ${code(thing.place)}${said}`;
}

function lineOf({ node, isVeiled }: SeenNode, words: MapWords, origin: string): string {
  if (isVeiled) return `_${VEILED}_`;
  if (node.kind === 'question') return `Asked ${plain(node.question.agent.name)}: “${plain(node.question.text)}” (${facts(questionFacts(node.question, words))})`;
  if (node.kind === 'thing') return thingLine(node.thing, words);
  return `**${plain(node.owner.title)}**${origin}: ${facts(sessionFacts(node.owner, words))}`;
}

function listOf(seen: SeenNode, words: MapWords, { depth, origin }: { depth: number; origin: string }): string {
  const line = `${'  '.repeat(depth)}- ${lineOf(seen, words, origin)}\n`;
  return line + seen.children.map((child) => listOf(child, words, { depth: depth + 1, origin: '' })).join('');
}

function mapMarkdown({ roots }: Pick<SeenMap, 'roots'>, words: MapWords): string {
  const parts = byProject(roots).map(({ project, roots: mine }) => {
    const trees = mine.map((root) => listOf(root.seen, words, { depth: 0, origin: ` (${plain(originSentence(root))})` }));
    return `\n## ${plain(project.name)}\n\n${trees.join('')}`;
  });
  return `# Session map\n${parts.join('')}`;
}

export { mapMarkdown };
