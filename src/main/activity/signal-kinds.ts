// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The kinds of signals: for each one, in SQL, what it is about and the actions
// it is made of. signals.ts counts them, and queries.ts finds the actions of
// one, so that both speak of the same ones. `a` is activity_actions.
import type { SignalKind } from '../../../shared/src/activity-types';

/** Commands that only look, or wait: run often, and worth no tool of their own. */
const LOOKING = ['ls', 'cat', 'echo', 'pwd', 'head', 'tail', 'which', 'grep', 'rg', 'find', 'sed -n', 'sleep', 'git status', 'git log', 'git diff', 'git show', 'git branch'];
const LOOKS = LOOKING.map((command) => `a.gist = '${command}' OR a.gist LIKE '${command} %'`).join(' OR ');

/** How a script written in the command starts, for LIKE: `_` is the letter of an option before it (python3 -I - <<EOF). */
const PYTHON = [' -c%', ' -_ -c%', ' - %<<%', ' -_ - %<<%'];
const SCRIPTS: Record<string, string[]> = {
  python: [...PYTHON.map((start) => `python3${start}`), ...PYTHON.map((start) => `python${start}`)],
  node: ['node -e%', 'node -p%', 'node --input-type%', 'node - %<<%'],
  ruby: ['ruby -e%'],
  perl: ['perl -e%'],
};
const startsWith = (starts: string[]): string => starts.map((start) => `a.gist LIKE '${start}'`).join(' OR ');
const RUNNER = ['CASE', ...Object.entries(SCRIPTS).map(([runner, starts]) => `WHEN ${startsWith(starts)} THEN '${runner}'`), 'END'].join(' ');

/** From how many characters an answer is a large one: some thousands of tokens of the context. */
export const LARGE_OUTPUT = 20_000;

/** What makes a signal of each kind: its subject, the actions it is made of, and how many it takes. */
export const KINDS: Record<SignalKind, { subject: string; where: string; having: string }> = {
  'repeated-command': {
    subject: 'a.gist',
    where: `a.tool IN ('Bash', 'PowerShell') AND a.gist <> '' AND NOT (${LOOKS}) AND ${RUNNER} IS NULL`,
    having: 'COUNT(DISTINCT a.sessionId) >= 3',
  },
  'failing-tool': { subject: 'a.tool', where: '1', having: "COUNT(*) >= 10 AND SUM(a.state = 'error') * 10 >= COUNT(*)" },
  // Failed, and the same tried again within ten minutes.
  retried: {
    subject: "CASE WHEN COALESCE(a.gist, a.target) = '' THEN a.tool ELSE COALESCE(a.gist, a.target) END",
    where: `a.state = 'error' AND EXISTS (SELECT 1 FROM activity_actions n WHERE n.sessionId = a.sessionId AND n.tool = a.tool AND n.at > a.at
      AND n.at < strftime('%Y-%m-%dT%H:%M:%fZ', a.at, '+10 minutes') AND n.agent IS a.agent AND COALESCE(n.gist, n.target) = COALESCE(a.gist, a.target))`,
    having: 'COUNT(*) >= 3',
  },
  'throwaway-script': { subject: RUNNER, where: `a.tool IN ('Bash', 'PowerShell') AND ${RUNNER} IS NOT NULL`, having: 'COUNT(*) >= 3' },
  'reread-file': { subject: 'a.target', where: "a.tool = 'Read' AND a.target <> ''", having: 'COUNT(*) >= 10' },
  'large-output': { subject: "COALESCE(NULLIF(a.gist, ''), a.tool)", where: `a.outputChars >= ${LARGE_OUTPUT}`, having: 'COUNT(*) >= 3' },
};

/** The order they are told in: what is worth the most first. */
export const SIGNAL_KINDS: readonly SignalKind[] = ['repeated-command', 'throwaway-script', 'large-output', 'retried', 'failing-tool', 'reread-file'];

/** The signals of large answers come last, and by themselves: a project may not keep the sizes. */
export const TOLD_FIRST: readonly SignalKind[] = SIGNAL_KINDS.filter((kind) => kind !== 'large-output');

export const isSignalKind = (value: unknown): value is SignalKind => SIGNAL_KINDS.some((kind) => kind === value);

/** The actions of a signal, whose subject is `@subject`. Of a tool that fails, only the calls that did. */
export const ofSignal = (kind: SignalKind): string => `${KINDS[kind].where} AND (${KINDS[kind].subject}) = @subject${kind === 'failing-tool' ? " AND a.state = 'error'" : ''}`;
