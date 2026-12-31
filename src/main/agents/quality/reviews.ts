// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask Reviewer: an agent judges the work of a session, as a closed question (reasoning/cli-question.ts), with no tool
// and no file, so it can change nothing. It gets what was asked, the plan and the diff, with secrets masked. The
// verdict is kept for the commit and the uncommitted changes it saw.

import type { AgentReview, AgentReviewPreview } from '../../../common/ipc/agents-review-api';
import { AGENT_CLIS, type AgentCli, type AgentProfile } from '../../../../shared/src/agent-profile';
import { providerLabel } from '../../../../shared/src/settings-work';
import { isSecretPath } from '../../../common/factory/escalation';
import { fieldsOf } from '../../../common/unknown-values';
import { maskSecrets } from '../ask-prompt';
import type { CliQuestion } from '../../reasoning/cli-question';
import type { RunGit } from '../../merge-queue/worktree-git';
import { baseOf, branchOf, changesOf, diffOf, dirtyOf, headOf } from './git';
import { DIFF_MAX, REVIEW_SCHEMA, readVerdict, reviewQuestion, reviewSystem, type ReviewMaterial } from './review-text';
import type { QualityStore, StoredReview } from './store';

/** What is read of the session whose work is judged. */
export interface ReviewedSession {
  projectId: string;
  folder: string;
  cli: string;
}

export interface ReviewDeps {
  store: QualityStore;
  git: RunGit;
  profile: (id: string) => AgentProfile | null;
  memory: (profileId: string, projectId: string) => readonly { text: string }[];
  session: (sessionId: string) => ReviewedSession | null;
  /** The first thing the user asked of the session. */
  requestOf: (sessionId: string) => Promise<string>;
  planOf: (projectId: string) => string;
  isCliEnabled: (cli: string) => boolean;
  /** Why the commit must not land yet (landing.ts); null when it may. */
  landingRefusal: (asked: { projectId: string; folder: string; commit: string }) => Promise<string | null>;
  ask: (question: CliQuestion, signal: AbortSignal) => Promise<string>;
  now: () => string;
  newId: () => string;
}

interface Asked {
  sessionId: string;
  session: ReviewedSession;
  profile: AgentProfile;
  cli: AgentCli;
}

const WITHIN_MS = 300_000;

/** The CLI asked for, else another than the one that did the work, when there is one. */
function cliOf(deps: ReviewDeps, profile: AgentProfile, worked: string, asked: unknown): AgentCli {
  const other = AGENT_CLIS.find((one) => one !== worked && deps.isCliEnabled(one));
  const usual = profile.cli === worked ? (other ?? profile.cli) : profile.cli;
  const chosen = AGENT_CLIS.find((one) => one === asked) ?? usual;
  if (!deps.isCliEnabled(chosen)) throw new Error(`${providerLabel(chosen)} is turned off in Settings › CLIs & sessions.`);
  return chosen;
}

function askedOf(deps: ReviewDeps, request: unknown): Asked {
  const { sessionId, profileId, cli } = fieldsOf(request);
  if (typeof sessionId !== 'string' || typeof profileId !== 'string') throw new Error('Choose a session and a reviewer.');
  const session = deps.session(sessionId);
  if (!session) throw new Error('This session is not in a project.');
  const profile = deps.profile(profileId);
  if (!profile || profile.status !== 'active' || !profile.approved) throw new Error('This agent cannot review: it is archived, not approved or gone.');
  return { sessionId, session, profile, cli: cliOf(deps, profile, session.cli, cli) };
}

async function materialOf(deps: ReviewDeps, { sessionId, session }: Asked): Promise<ReviewMaterial & { masked: number }> {
  const { folder, projectId } = session;
  const base = await baseOf(deps.git, folder);
  const changes = await changesOf(deps.git, folder, base);
  if (!changes.length) throw new Error('There is nothing to review: the folder has no change of its own.');
  const raw = await diffOf(deps.git, folder, base, isSecretPath);
  const safe = maskSecrets(raw);
  const diff = safe.text;
  const request = maskSecrets(await deps.requestOf(sessionId)).text;
  const plan = maskSecrets(deps.planOf(projectId)).text;
  const files = changes.map(({ status, path }) => `${status} ${path}`);
  return { request, plan, files, diff: diff.slice(0, DIFF_MAX), cut: diff.length > DIFF_MAX, masked: safe.masked };
}

async function landingOf(deps: ReviewDeps, { projectId, folder }: ReviewedSession): Promise<AgentReviewPreview['landing']> {
  const commit = await headOf(deps.git, folder);
  const reason = await deps.landingRefusal({ projectId, folder, commit });
  return reason ? { projectId, folderPath: folder, commit, reason } : null;
}

export async function previewReview(deps: ReviewDeps, request: unknown): Promise<AgentReviewPreview> {
  const asked = askedOf(deps, request);
  const material = await materialOf(deps, asked);
  const clis = AGENT_CLIS.filter((cli) => deps.isCliEnabled(cli)).map((id) => ({ id, label: providerLabel(id) }));
  return {
    provider: providerLabel(asked.cli),
    cli: asked.cli,
    sameCli: asked.cli === asked.session.cli,
    clis,
    files: material.files.length,
    chars: reviewQuestion(material).length,
    masked: material.masked,
    cut: material.cut,
    landing: await landingOf(deps, asked.session),
  };
}

export async function askReview(deps: ReviewDeps, request: unknown): Promise<AgentReview> {
  const asked = askedOf(deps, request);
  const { session, profile, cli, sessionId } = asked;
  const { folder, projectId } = session;
  // Read before the answer: what changes meanwhile makes the verdict outdated.
  const commit = await headOf(deps.git, folder);
  const dirty = await dirtyOf(deps.git, folder);
  const material = await materialOf(deps, asked);
  const ownCli = cli === profile.cli;
  const answer = await deps.ask(
    {
      cli,
      model: ownCli ? profile.model : '',
      effort: ownCli ? profile.effort : '',
      system: reviewSystem(profile, deps.memory(profile.id, projectId)),
      user: reviewQuestion(material),
      schema: REVIEW_SCHEMA,
      askedFor: sessionId,
      systemInFile: true,
    },
    AbortSignal.timeout(WITHIN_MS),
  );
  const { verdict, summary, findings } = readVerdict(maskSecrets(answer).text);
  const review = { id: deps.newId(), profileId: profile.id, profileName: profile.name, cli, branch: await branchOf(deps.git, folder), commit, dirty, verdict, summary, findings, at: deps.now() };
  deps.store.addReview({ ...review, projectId, folder });
  return { ...review, projectId, folder, stale: false };
}

function shownReview({ id, projectId, folder, profileId, profileName, cli, branch, commit, dirty, verdict, summary, findings, at }: StoredReview, stale: boolean): AgentReview {
  return { id, projectId, folder, profileId, profileName, cli, branch, commit, dirty, verdict, summary, findings, at, stale };
}

/** The verdicts of the folder of a session, each with whether the branch changed since. */
export async function reviewsOf(deps: ReviewDeps, sessionId: unknown): Promise<AgentReview[]> {
  const session = typeof sessionId === 'string' ? deps.session(sessionId) : null;
  if (!session) return [];
  const reviews = deps.store.reviewsOfFolder(session.folder);
  if (!reviews.length) return [];
  const commit = await headOf(deps.git, session.folder);
  const dirty = await dirtyOf(deps.git, session.folder);
  return reviews.map((stored) => shownReview(stored, stored.commit !== commit || (stored.verdict !== 'override' && stored.dirty !== dirty)));
}
