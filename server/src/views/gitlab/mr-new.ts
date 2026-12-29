// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new merge request, asked a question at a time.
import { titleProblem } from '@axiboard/shared/pulls-detail-model';
import { messageOf } from '../../ui/hooks';
import { editMr, type GitlabContext } from './gitlab-data';
import { candidates } from './mr-sides';

async function branch(context: GitlabContext, title: string): Promise<string | null> {
  const query = await context.dialogs.prompt({ title, label: 'Find a branch' });
  if (query === null) return null;
  const choices = await candidates(context, 'branches', query.trim());
  const initial = choices.find((choice) => choice.detail === 'default')?.id;
  return context.dialogs.pick({ title, choices, ...(initial ? { initial } : {}) });
}

async function ask(context: GitlabContext): Promise<Record<string, unknown> | null> {
  const { dialogs } = context;
  const sourceBranch = await branch(context, 'Source branch');
  const targetBranch = sourceBranch === null ? null : await branch(context, 'Target branch');
  if (sourceBranch === null || targetBranch === null) return null;
  const title = await dialogs.prompt({ title: 'New merge request', label: `Title (${sourceBranch} → ${targetBranch})` });
  if (title === null) return null;
  const problem = sourceBranch === targetBranch ? 'The source and the target branch must differ.' : titleProblem(title);
  if (problem) {
    dialogs.notice(problem, 'error');
    return null;
  }
  const description = await dialogs.prompt({ title: 'Description', multiline: true });
  if (description === null) return null;
  const kind = await dialogs.pick({
    title: 'Create merge request',
    choices: [
      { id: 'ready', title: 'Create merge request' },
      { id: 'draft', title: 'Create as a draft' },
    ],
  });
  return kind === null ? null : { kind: 'create', sourceBranch, targetBranch, title: title.trim(), description, draft: kind === 'draft' };
}

export async function newMergeRequest(context: GitlabContext): Promise<void> {
  try {
    const params = await ask(context);
    if (params) await editMr(context, params);
  } catch (error) {
    context.dialogs.notice(messageOf(error), 'error');
  }
}
