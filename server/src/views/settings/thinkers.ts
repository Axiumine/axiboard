// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Who does the work, as the desktop's: the CLIs that the user let think about their tasks when the
// voice asked, and a way to take each yes back. Without one there is nothing to show: the voice asks the first time.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { AllowedThinker } from '../../../../src/common/ipc/voice-plan-api';
import { plainText } from '../../ui/plain-text';
import type { PressDeps, SettingRow } from './rows';

const SECTION = 'Allowed to think about your tasks';
const WHAT =
  'The CLIs you said yes to, when the voice asked or when a session asked one of your agents, with any model and any account of theirs. By voice they get your task, the names of your projects and, for a change or an explanation, the plan; as an agent, the question, the text passed with it and the agent’s instructions and memory. Taking a yes back takes both, and you are asked again before anything is sent.';

async function takeBack({ provider, label }: AllowedThinker, { link, dialogs }: PressDeps): Promise<SaveNote | null> {
  const name = plainText(label);
  const yes = await dialogs.confirm({ title: `Stop allowing ${name}?`, text: 'You are asked again before anything is sent to it.', yes: 'Stop allowing', danger: true });
  if (!yes) return null;
  try {
    await link.computer('disallow-voice-thinker', provider);
  } catch {
    return { error: `${name} still has your yes: it could not be taken back. Try again.` };
  }
  dialogs.notice(`${name} gets nothing more until you say yes again.`);
  return null;
}

/** None until the list is read. */
export function thinkerRows(allowed: readonly AllowedThinker[] | undefined): SettingRow[] {
  return (allowed ?? []).map((thinker) => ({ id: `thinker:${thinker.provider}`, tab: 'agents', section: SECTION, title: plainText(thinker.label), help: WHAT, value: 'Stop allowing', kind: 'action', press: (deps) => takeBack(thinker, deps) }));
}
