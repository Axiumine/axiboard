// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stopping a session or a task, and ending one of its processes: each asks first, in the phone app's words.
import { forceStopQuestion, killKey, killQuestion, ownerKey, ownerRef, stopQuestion, type OwnedProcess, type Owner } from '@axiboard/shared/process-usage';
import type { OwnerActionResult } from '@axiboard/shared/remote/dto-actions';
import { errorText, type ActionDeps } from './deps';
import type { Mark } from './marks';

export interface OwnerAsked {
  readonly owner: Owner;
  /** The name it has in the list (ownerTitle). */
  readonly title: string;
}

export interface ProcessAsked {
  readonly owner: Owner;
  readonly proc: OwnedProcess;
  /** It was asked to end and is still there. */
  readonly force: boolean;
}

/** Sends one of the calls, and says what failed. */
async function sent({ dialogs }: ActionDeps, failed: string, call: () => Promise<OwnerActionResult>): Promise<OwnerActionResult> {
  try {
    const result = await call();
    if (result && !result.ok && result.error) dialogs.notice(`${failed}: ${result.error}`, 'error');
    return result;
  } catch (error) {
    dialogs.notice(`${failed}: ${errorText(error)}`, 'error');
    return null;
  }
}

/** Answers false when the user says no. */
export async function stopOwner(deps: ActionDeps, { owner, title }: OwnerAsked, mark: Mark): Promise<boolean> {
  if (!(await deps.dialogs.confirm({ ...stopQuestion(owner, title), danger: true }))) return false;
  const keys = [ownerKey(owner)];
  mark('stopAsked', keys, true);
  mark('stopping', keys, true);
  await sent(deps, 'Could not stop it', () => deps.link.request('stop-owner', ownerRef(owner)));
  mark('stopping', keys, false);
  return true;
}

export async function forceStopOwner(deps: ActionDeps, { owner, title }: OwnerAsked): Promise<boolean> {
  if (!(await deps.dialogs.confirm({ ...forceStopQuestion(title), danger: true }))) return false;
  await sent(deps, 'Could not kill it', () => deps.link.request('force-stop-owner', ownerRef(owner)));
  return true;
}

/** Answers true when the process was told to end. */
export async function killProcess(deps: ActionDeps, { owner, proc, force }: ProcessAsked, mark: Mark): Promise<boolean> {
  if (!(await deps.dialogs.confirm({ ...killQuestion(owner, proc, force), danger: true }))) return false;
  const result = await sent(deps, 'Could not end it', () => deps.link.request('kill-owned-process', ownerRef(owner), proc.pid, force));
  if (!result?.ok) return false;
  mark('killAsked', [killKey(owner, proc.pid)], true);
  return true;
}
