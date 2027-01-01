// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus over the list of pull requests: which states show, whose (People, by author), and a prompt about those shown.
import { PR_FILTERS, type PrFilterKey } from '@axiboard/shared/pulls-list-model';
import { PR_PROMPTS, prGroupedPrompt, prPeopleChoices, type PromptKind, type PromptRepo } from '@axiboard/shared/pulls-search-model';
import type { PullRequest } from '@axiboard/shared/remote/dto-review';
import type { Dialogs } from '../../ui/contract';
import { menu, pickMany } from '../forges/dialogs';
import { plural } from '../forges/text';

/** null when left, or with nothing chosen: a list of nothing is no list. */
export async function chooseShown(dialogs: Dialogs, filter: readonly PrFilterKey[]): Promise<readonly PrFilterKey[] | null> {
  const chosen = await pickMany(
    dialogs,
    'Show pull requests',
    PR_FILTERS.map(({ key, label }) => ({ id: key, title: label })),
    filter,
  );
  return chosen?.size ? PR_FILTERS.map(({ key }) => key).filter((key) => chosen.has(key)) : null;
}

/** The authors of the pull requests the states show, the account's own first, each with how many; none chosen is everyone. */
export async function choosePeople(dialogs: Dialogs, prs: PullRequest[], people: readonly string[]): Promise<string[] | null> {
  const choices = prPeopleChoices(prs, [...people]).map(({ login, count, you }) => ({ id: login, title: you ? `${login} (you)` : login, detail: plural(count, 'pull request') }));
  const chosen = await pickMany(dialogs, 'People', choices, people);
  return chosen ? [...chosen] : null;
}

/** A pull request shown, with the repository it is of. */
export interface Shown {
  readonly folder: string;
  readonly repo: PromptRepo | undefined;
  readonly pr: PullRequest;
}

const WHAT: Readonly<Record<PromptKind, string>> = { numbers: 'the numbers', titles: 'the numbers and titles' };

export interface Copier {
  readonly dialogs: Dialogs;
  readonly copy: (text: string) => boolean;
}

/** Copies a prompt, in English, naming the pull requests shown right now, for an agent to read them with gh. */
export async function promptMenu({ dialogs, copy }: Copier, shown: readonly Shown[]): Promise<void> {
  const groups = new Map<string, { repo: PromptRepo | undefined; prs: PullRequest[] }>();
  for (const { folder, repo, pr } of shown) {
    const group = groups.get(folder) ?? { repo, prs: [] };
    groups.set(folder, group);
    group.prs.push(pr);
  }
  const title = shown.length ? `${plural(shown.length, 'pull request')} shown` : 'No pull requests shown';
  const entries = PR_PROMPTS.map(([kind, label]) => ({
    title: label,
    run: () => {
      if (copy(prGroupedPrompt(kind, [...groups.values()]))) dialogs.notice(`Copied a prompt with ${WHAT[kind]} of ${plural(shown.length, 'pull request')}.`);
    },
  }));
  await menu(dialogs, title, shown.length ? entries : []);
}
