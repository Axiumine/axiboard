// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What other parts of the app do around a project, beside what projects.ts
// tells its listeners: they are asked before a project is deleted, and may keep
// it or delete what they hold of it with its rows; and they hear when a session
// is filed under a project.

/** `error` keeps the project, and says why. `clean` runs with the deletion of its rows, in the same transaction. */
export type BeforeDelete = { error: string } | { clean: () => void };

const guards: ((project: { id: string; name: string }) => BeforeDelete)[] = [];
const filers: (() => void)[] = [];

export function beforeProjectDeleted(ask: (typeof guards)[number]): void {
  guards.push(ask);
}

/** The first refusal, or what is to be done with the deletion. */
export function askBeforeDelete(project: { id: string; name: string }): BeforeDelete {
  const answers = guards.map((ask) => ask(project));
  const refusal = answers.find((answer) => 'error' in answer);
  return (
    refusal ?? {
      clean: () => {
        for (const answer of answers) if ('clean' in answer) answer.clean();
      },
    }
  );
}

export function onSessionFiled(hear: () => void): void {
  filers.push(hear);
}

export function sessionFiled(): void {
  for (const hear of filers) hear();
}
