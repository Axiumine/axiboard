// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the reviews, of what must pass before a change lands and of the work given to two agents, the same on the
// computer and on a paired device, with the small choices that go with them.
//
// Shared with the phone app: no DOM, no Node.

import type { AgentReview, AgentReviewPreview, AgentDuelSide } from './remote/dto-agents-review';

const VERDICT_TEXT: Record<AgentReview['verdict'], string> = { pass: 'pass', issues: 'issues', 'cannot-check': 'cannot check', override: 'passed over by you' };

const NO_REVIEWER = 'No agent can review yet. Create one in the Agents tab, for example from the Reviewer template.';

/** The reviewer's template first, else the first agent. */
function firstReviewer<A extends { name: string }>(agents: readonly A[]): A | undefined {
  return agents.find((agent) => /review/i.test(agent.name)) ?? agents[0];
}

const counted = (count: number, one: string): string => {
  const word = count === 1 ? one : `${one}s`;
  return `${count} ${word}`;
};

/** What a review sends and to whom, said before the button. */
function reviewSentText({ files, chars, cut, masked, provider, sameCli }: Pick<AgentReviewPreview, 'files' | 'chars' | 'cut' | 'masked' | 'provider' | 'sameCli'>): string {
  const same = sameCli ? ' This is the CLI that did the work: not an independent model.' : '';
  const size = `${Math.ceil(chars / 1000)}k characters${cut ? ', cut' : ''}, ${counted(masked, 'secret')} masked`;
  return `The request, the plan and the diff of ${counted(files, 'file')} (${size}) go to ${provider}. It has no tool and no file, so it changes nothing.${same}`;
}

/** What was found wrong can be a case of a trial: its name. */
const trialTitleOf = ({ summary, branch }: Pick<AgentReview, 'summary' | 'branch'>): string => summary.split('\n', 1).join('').slice(0, 200) || `Work on ${branch}`;

const passOverQuestion = (reason: string): string => `${reason}\n\nLet it land without a pass?`;
const mergeAnywayQuestion = (reason: string): string => `${reason}\n\nMerge it anyway?`;
const REVIEW_MISSING = 'Not merged: the review is missing.';
const COMMIT_UNREAD = 'Not merged: the last commit could not be read. Reload the page and try again.';

const LANDING_TITLE = 'Before landing: review by';
const LANDING_HELP = 'The merge queue and the merge buttons of pull and merge requests ask a pass on the last commit, which you can pass over. The software factory leaves such a merge to you. A git push or a merge from a terminal or the Git graph asks nothing.';

const TWO_AGENTS_NEEDED = 'Two agents are needed. Create them in the Agents tab.';
const DUEL_NEEDS_REPOSITORY = 'A try needs a git repository: attach one to the project.';
const DUEL_COST_NOTE = 'This runs the work twice: about double the use of your quota. Each works in a new worktree. Open either session to compare them.';
const DUEL_KEPT_NOTE = 'The other session is archived. Nothing was deleted: its worktree stays until you remove it in the Worktrees tab.';

/** Two different CLIs first, when the agents have them. */
function secondOfDuel<A extends { cli: string }>(agents: readonly A[]): A | undefined {
  const lead = agents[0];
  return agents.find((agent) => agent.cli !== lead?.cli) ?? agents[1];
}

function duelCostText({ costUsd, tokens }: Pick<AgentDuelSide, 'costUsd' | 'tokens'>): string {
  const price = costUsd === null ? 'price not known' : `about $${costUsd.toFixed(2)}`;
  return `${Math.round(tokens / 1000)}k tokens, ${price}`;
}

/** "3 files, +12 −4" and what it cost. */
function duelSummary(side: Pick<AgentDuelSide, 'files' | 'costUsd' | 'tokens'>): string {
  const added = side.files.reduce((sum, file) => sum + file.added, 0);
  const removed = side.files.reduce((sum, file) => sum + file.removed, 0);
  return `${side.files.length} files, +${added} −${removed} · ${duelCostText(side)}`;
}

export { VERDICT_TEXT, NO_REVIEWER, firstReviewer, reviewSentText, trialTitleOf, passOverQuestion, mergeAnywayQuestion, REVIEW_MISSING, COMMIT_UNREAD, LANDING_TITLE, LANDING_HELP, TWO_AGENTS_NEEDED, DUEL_NEEDS_REPOSITORY, DUEL_COST_NOTE, DUEL_KEPT_NOTE, secondOfDuel, duelSummary };
