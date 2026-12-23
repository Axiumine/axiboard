// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// decisions.ts: what people decided for earlier jobs of a project (the answers to the intake's questions, the reasons of a rejection), so the
// intake follows them instead of asking again. They are precedents, never permissions: the rules that send a change to a person read
// none of this. The intake of an issue is given only what was already said on issues: its words can end in a public comment.
import type { FactoryJob, FactorySource } from '../../common/factory/types';
import { holdsTexts, isList } from '../../common/unknown-values';
import type { EngineDeps } from './engine-types';

const NOTE = 'decisions';
const DECISIONS_FILE = 'decisions.md';
const MAX_DECISIONS = 60;
const TEXT_CHARS = 500;

interface Decision {
  kind: 'answer' | 'reject';
  source: FactorySource;
  title: string;
  question: string;
  text: string;
  at: string;
}

type Deps = Pick<EngineDeps, 'store' | 'files' | 'now'>;

const isDecision = (one: unknown): one is Decision => holdsTexts(one, ['kind', 'source', 'title', 'question', 'text', 'at']);

/** One line of at most TEXT_CHARS characters. */
const short = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, TEXT_CHARS);

function decisionsOf(deps: Pick<Deps, 'store'>, projectId: string): Decision[] {
  const kept = deps.store.note(projectId, NOTE);
  return isList(kept) ? kept.filter(isDecision) : [];
}

/** Keeps what a person answered, or why they rejected the job; the oldest go. */
function rememberDecision(deps: Deps, job: FactoryJob & { question: string }, kind: Decision['kind'], text: string): void {
  const { source, title } = job.item;
  const one: Decision = { kind, source, title: short(title), question: kind === 'answer' ? short(job.question) : '', text: short(text), at: deps.now().toISOString() };
  deps.store.saveNote(job.projectId, NOTE, [...decisionsOf(deps, job.projectId), one].slice(-MAX_DECISIONS));
}

const said = ({ kind, title, question, text, at }: Decision): string => [
  `- ${at.slice(0, 10)}, on "${title}"`,
  ...(kind === 'answer' ? [`  Asked: ${question}`, `  Answered: ${text}`] : [`  Rejected: ${text}`]),
].join('\n');

/** Writes the decisions the intake of a job may read in the folder of the job, the latest first; nothing when there is none. */
function writeDecisions(deps: Deps, job: FactoryJob): void {
  const open = (one: Decision): boolean => job.item.source !== 'issue' || (one.source === 'issue' && one.kind === 'answer');
  const known = decisionsOf(deps, job.projectId).filter(open).reverse();
  if (known.length > 0) deps.files.write(job.projectId, job.id, DECISIONS_FILE, `${known.map(said).join('\n')}\n`);
}

export { DECISIONS_FILE, rememberDecision, writeDecisions };
