// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must have passed before a change lands: the reviewer the project asks for every change, and those it asks for
// some paths. A verdict holds for one commit with nothing uncommitted, so that what lands is what was read. The user
// may pass over it, which is kept as a verdict of its own for that commit. A git push from a terminal asks nobody.

import type { AgentLandingCheck, AgentLandingRule } from '../../../common/ipc/agents-review-api';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { matchesGlob } from '../../../common/factory/escalation';
import { fieldsOf, isList } from '../../../common/unknown-values';
import type { RunGit } from '../../merge-queue/worktree-git';
import { baseOf, changesOf } from './git';
import type { LandingAsked } from './hooks';
import type { QualityStore, StoredReview } from './store';

export interface LandingDeps {
  store: QualityStore;
  git: RunGit;
  profile: (id: string) => AgentProfile | null;
  now: () => string;
  newId: () => string;
}

const COMMIT = /^[0-9a-f]{40}$/;
export const RULES_MAX = 50;
export const PATTERN_MAX = 300;

const globOf = (pattern: string): string => (pattern.endsWith('/') ? `${pattern}**` : pattern);

/** The files the commit brings; null when this folder cannot tell, as when git shows none. */
async function filesOf(git: RunGit, { folder, commit, target }: LandingAsked): Promise<string[] | null> {
  const { code } = await git(['cat-file', '-e', `${commit}^{commit}`], folder);
  if (code !== 0) return null;
  const changes = await changesOf(git, folder, await baseOf(git, folder, target, commit), commit);
  return changes.length ? changes.flatMap(({ path, from }) => (from ? [from, path] : [path])) : null;
}

/** The agents whose pass this change needs. With unknown files every rule holds. */
function requiredOf(rules: readonly AgentLandingRule[], files: readonly string[] | null): string[] {
  const holds = ({ pattern }: AgentLandingRule): boolean => !pattern || files === null || files.some((file) => matchesGlob(file, globOf(pattern)));
  return [...new Set(rules.filter(holds).map((rule) => rule.profileId))];
}

/** Whether the last word of that agent on the commit is a pass. */
function hasPassed(reviews: readonly StoredReview[], profileId: string): boolean {
  const last = reviews.find((review) => review.profileId === profileId && review.verdict !== 'override' && !review.dirty);
  return last?.verdict === 'pass';
}

export async function landingRefusal(deps: LandingDeps, asked: LandingAsked): Promise<string | null> {
  const rules = deps.store.rules(asked.projectId);
  if (!rules.length) return null;
  const reviews = deps.store.reviewsOfCommit(asked.projectId, asked.commit);
  if (reviews.some((review) => review.verdict === 'override')) return null;
  const required = requiredOf(rules, await filesOf(deps.git, asked));
  const missing = required.filter((id) => !hasPassed(reviews, id)).flatMap((id) => deps.profile(id) ?? []);
  if (!missing.length) return null;
  const names = missing.map((profile) => profile.name).join(' and ');
  return `This project asks a review before landing: commit ${asked.commit.slice(0, 12)} has no pass from ${names}. ${nextStep(missing)}`;
}

/** A rule of an agent that cannot review holds too: a protection is taken away by the user, not by archiving. */
function nextStep(missing: readonly AgentProfile[]): string {
  const unable = missing.filter((profile) => profile.status !== 'active' || !profile.approved).map((profile) => profile.name);
  if (!unable.length) return 'Commit everything, then the user can ask the review from the session, or land it anyway from the app.';
  return `${unable.join(' and ')} cannot review, being archived or not approved: the user can change the rule in the project's settings, or land it anyway from the app.`;
}

function askedOf(request: unknown): LandingAsked {
  const { projectId, folderPath, commit } = fieldsOf(request);
  if (typeof projectId !== 'string' || typeof folderPath !== 'string' || typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error('This is not a commit of a project.');
  return { projectId, folder: folderPath, commit };
}

export async function checkLanding(deps: LandingDeps, folderOf: (projectId: string, folder: string) => string, request: unknown): Promise<AgentLandingCheck> {
  const { projectId, commit } = fieldsOf(request);
  // A project with no rule is never held, whatever else cannot be read.
  if (typeof projectId === 'string' && !deps.store.rules(projectId).length) return { ok: true };
  if (!commit) return { ok: false, reason: 'The commit of this merge is not known.', needsCommit: true };
  const asked = askedOf(request);
  const reason = await landingRefusal(deps, { ...asked, folder: folderOf(asked.projectId, asked.folder) });
  return reason ? { ok: false, reason } : { ok: true };
}

/** The user's "Merge anyway". */
export function allowLanding(deps: LandingDeps, request: unknown): void {
  const { projectId, folder, commit } = askedOf(request);
  deps.store.addReview({ id: deps.newId(), projectId, folder, branch: '', commit, dirty: '', profileId: '', profileName: 'You', cli: '', verdict: 'override', summary: 'You let this commit land without a pass.', findings: [], at: deps.now() });
}

/** The rules a window sends, checked. */
export function readRules(deps: Pick<LandingDeps, 'profile'>, rules: unknown): AgentLandingRule[] {
  if (!isList(rules) || rules.length > RULES_MAX) throw new Error('Too many rules.');
  return rules.map((rule) => {
    const { pattern, profileId } = fieldsOf(rule);
    if (typeof pattern !== 'string' || pattern.length > PATTERN_MAX || typeof profileId !== 'string' || !deps.profile(profileId)) throw new Error('This rule is not complete.');
    return { pattern: pattern.trim(), profileId };
  });
}
