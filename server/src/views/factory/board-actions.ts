// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The buttons of the run bar: stop all, the level of autonomy and Ask the factory.
import { applyState, autonomyAction, confirmationOf, levelRows, runChoice } from '@axiboard/shared/factory-level-rows';
import { RUN_TEXT } from '@axiboard/shared/factory-run-text';
import { startPicked } from '@axiboard/shared/factory-queue-rows';
import { runView, type FullState } from '@axiboard/shared/factory-run-view';
import { STOP_ALL, proposalConfirmation } from '@axiboard/shared/factory-state-text';
import type { FactoryAutonomy } from '@axiboard/shared/factory-types';
import type { FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { accepted } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { projectName } from './consents';
import { send } from './send';

export type Asked = Pick<Shell, 'link' | 'dialogs'>;

export async function stopAll({ link, dialogs }: Asked, projectId: string): Promise<void> {
  if (await dialogs.confirm({ title: RUN_TEXT.stopAll, text: RUN_TEXT.stopQuestion, yes: RUN_TEXT.stopAll, danger: true })) await send(link, projectId, STOP_ALL);
}

function levelText(from: FactoryAutonomy, to: FactoryAutonomy, name: string) {
  const change = confirmationOf(from, to, name);
  const extras = change.extras.flatMap(({ title, points }) => ['', title, ...points.map((point) => `• ${point}`)]);
  return { ...change, text: [change.intro, ...change.points.map((point) => `• ${point}`), ...extras].join('\n') };
}

/** Apply alone, or apply and queue the marked work: asked only going up, where something starts to run. */
async function runNow({ dialogs }: Asked, state: FullState): Promise<boolean | null> {
  const choice = runChoice(startPicked(state).size);
  const picked = await dialogs.pick({
    title: 'Apply the level',
    choices: [
      { id: 'apply', title: 'Apply' },
      { id: 'run', title: choice.label, detail: choice.hint ?? '', disabled: choice.disabled },
    ],
  });
  return picked === null ? null : picked === 'run';
}

async function pickLevel({ dialogs }: Asked, from: FactoryAutonomy): Promise<FactoryAutonomy | null> {
  const choices = levelRows(from).map((row) => ({ id: row.value, title: `${row.current ? '● ' : '  '}${row.label}`, detail: row.description }));
  const picked = await dialogs.pick({ title: RUN_TEXT.autonomy, choices, initial: from });
  const to = levelRows(from).find((row) => row.value === picked)?.value;
  return to === undefined || to === from ? null : to;
}

/** What the change does, agreed to; for merging alone the project's name typed. null when the user leaves it. */
async function agreed(asked: Asked, projectId: string, { from, to }: { from: FactoryAutonomy; to: FactoryAutonomy }): Promise<{ typed: string | undefined } | null> {
  const name = await projectName(asked, projectId);
  const change = levelText(from, to, name);
  if (!(await asked.dialogs.confirm({ title: change.title, text: change.text, yes: 'Apply', danger: true }))) return null;
  if (!change.typed) return { typed: undefined };
  const typed = await asked.dialogs.prompt({ title: change.title, label: `Type ${name} to confirm`, verb: 'confirm' });
  return typed !== null && applyState({ typed: true, text: typed, projectName: name, busy: false, error: null }).ready ? { typed } : null;
}

/** The level of autonomy: the four of them, what a change does, and for merging alone the project's name. */
export async function changeAutonomy(asked: Asked, projectId: string, state: FullState): Promise<void> {
  const from = runView(state).autonomy;
  const to = await pickLevel(asked, from);
  if (to === null) return;
  const given = await agreed(asked, projectId, { from, to });
  if (!given) return;
  const queue = to === 'pr' || to === 'merge' ? await runNow(asked, state) : false;
  if (queue === null) return;
  await send(asked.link, projectId, autonomyAction({ from, to }, given.typed, queue));
}

/** What the engine proposes is one of its own actions. */
const isAction = (value: unknown): value is FactoryRemoteAction => typeof value === 'object' && value !== null && 'op' in value;

/** A question in plain words; the action it proposes runs only when the user confirms it. */
export async function askFactory({ link, dialogs }: Asked, projectId: string): Promise<void> {
  const question = (await dialogs.prompt({ title: 'Ask the factory', label: 'What do you want to know or do?', verb: 'ask' }))?.trim();
  if (!question) return;
  const { answer, proposal } = accepted(await link.request('ask-factory', projectId, question));
  if (!proposal) {
    await dialogs.confirm({ title: 'The factory says', text: answer, yes: 'Close' });
    return;
  }
  const { title, message } = proposalConfirmation(proposal);
  const { action } = proposal;
  if (isAction(action) && (await dialogs.confirm({ title, text: `${answer}\n\n${message}`, yes: 'Run it', danger: true, allows: true }))) await send(link, projectId, action);
}
