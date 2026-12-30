// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What show_ui and ui_reference need from OpenUI's library: the guide an agent reads, and the
// check of a source against the library's schema. Both come from genui-guide.generated.json,
// made by scripts/build-genui-guide.mjs, so the React library never loads in the main process.
// Only @openuidev/lang-core does, and only at the first check.

import type { Parser } from '@openuidev/lang-core';
import { messageOf } from '../common/unknown-values';
import generated from './genui-guide.generated.json';
import { present } from '../common/present';

/** The guide: syntax, the components' signatures, the actions and examples, for an agent inside Axiboard. */
export function uiGuide(): string {
  return generated.guide;
}

let parser: Parser | null = null;

function openuiParser(): Parser {
  if (!parser) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: the main process loads lang-core only at the first check of a source
    const { createParser } = require('@openuidev/lang-core') as typeof import('@openuidev/lang-core');
    parser = createParser(generated.schema);
  }
  return parser;
}

const OPEN_URL = /@OpenUrl\(\s*"((?:[^"\\]|\\.)*)"/g;

type Parsed = ReturnType<Parser['parse']>;

/** The parser's own errors; then that there is nothing to show, or that the source is cut off. */
function parseProblems({ root, meta }: Parsed): string[] {
  const problems = meta.errors.map(({ message, statementId }) => {
    const where = statementId ? ` (in "${statementId}")` : '';
    return `${message}${where}`;
  });
  if (!root && !problems.length && !meta.incomplete) problems.push('There is no OpenUI Lang to show: write statements like `root = Stack([...])`, one per line, starting with root.');
  if (meta.incomplete) problems.push('The source is cut off: a bracket, a parenthesis or a string is not closed.');
  return problems;
}

/** Statements that would not be shown, and calls of a data source, of which there is none. */
function statementProblems({ meta, queryStatements, mutationStatements }: Parsed): string[] {
  const problems: string[] = [];
  const unresolved = [...new Set(meta.unresolved)];
  if (unresolved.length) problems.push(`These names are used but never defined: ${unresolved.join(', ')}.`);
  if (meta.orphaned.length) problems.push(`These names are defined but not reachable from root, so they would not be shown: ${meta.orphaned.join(', ')}. Use them in a parent's list, or delete them.`);
  if (queryStatements.length || mutationStatements.length) problems.push('Query() and Mutation() are not available: there is no data source. Put the data in the source.');
  return problems;
}

/** The addresses to open that are not http or https. */
function addressProblems(source: string): string[] {
  const problems: string[] = [];
  for (const [, url] of source.matchAll(OPEN_URL)) {
    if (!/^https?:\/\//i.test(present(url, 'url'))) problems.push(`@OpenUrl takes an http or https address, not "${url}".`);
  }
  return problems;
}

/**
 * What is wrong with a source, one sentence each, as the agent should read them; empty when it
 * can be shown. A source the parser accepts but would not render whole (a name that is never
 * used, one that is never defined), a call to a data source Axiboard does not have, and an
 * address to open that is not http(s) all count.
 */
export function checkUiSource(source: string): string[] {
  let result: Parsed;
  try {
    result = openuiParser().parse(source);
  } catch (err) {
    return [`The source could not be read: ${messageOf(err)}`];
  }
  return [...parseProblems(result), ...statementProblems(result), ...addressProblems(source)];
}
