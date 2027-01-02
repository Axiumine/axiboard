// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The consents of a project's factory, asked in the words of the desktop: some need the project's name typed.
import { AGREE_LABEL, CONSENT_TEXT, TURN_OFF_TEXT, TYPED_LABEL, type ConsentWhat } from '@axiboard/shared/factory-consent-text';
import { consentAction, revokeAction } from '@axiboard/shared/factory-consent-rows';
import type { Shell } from '../../ui/hooks';
import { send } from './send';

type Asked = Pick<Shell, 'link' | 'dialogs'>;

export async function projectName({ link }: Asked, projectId: string): Promise<string> {
  const { projects } = await link.request('get-project-tree');
  return projects.find((project) => project.id === projectId)?.name ?? '';
}

/** Shows what is agreed to and asks for it; true when it was given. */
export async function askConsent(asked: Asked, projectId: string, what: ConsentWhat): Promise<boolean> {
  const { title, intro, points, typed } = CONSENT_TEXT[what];
  const text = [intro, ...points.map((point) => `• ${point}`)].join('\n');
  if (!(await asked.dialogs.confirm({ title, text, yes: AGREE_LABEL, danger: true, allows: true }))) return false;
  let name = '';
  if (typed) {
    const written = await asked.dialogs.prompt({ title, label: TYPED_LABEL, verb: 'confirm' });
    if (written === null) return false;
    name = written;
  }
  await send(asked.link, projectId, consentAction(what, name));
  return true;
}

export async function turnOff(asked: Asked, projectId: string): Promise<void> {
  if (await asked.dialogs.confirm({ title: TURN_OFF_TEXT.button, text: TURN_OFF_TEXT.question, yes: TURN_OFF_TEXT.button, danger: true })) {
    await send(asked.link, projectId, revokeAction('enable'));
  }
}
