// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session started on a GitHub issue is about: the first message and the name it is filed under, from the issue's
// address, which names its repository.
import { githubIssuePrompt, issueKey } from '@axiboard/shared/forge-prompts';
import type { StartItem } from '../forges/start-session';

const REPOSITORY = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/issues\//;

export function githubStart(issue: { number: number; title: string; url: string }, folder: string): StartItem | null {
  const name = REPOSITORY.exec(issue.url)?.[1];
  if (name === undefined) return null;
  return { kind: 'issues', itemText: issueKey(name, issue.number), prompt: githubIssuePrompt(name, issue, folder), factory: { folder, number: issue.number } };
}
