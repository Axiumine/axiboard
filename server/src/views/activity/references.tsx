// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "N references no longer valid": the paths and scripts that the project's instruction files, and the memories and skills
// of its agents, cite and that are gone. "f" lists them; one of an agent opens its page on the right section.
import { times } from '@axiboard/shared/activity-text';
import { INVALID_REFERENCES_HINT } from '@axiboard/shared/agents-knowledge-memory';
import type { AgentInvalidReference } from '@axiboard/shared/remote/dto-agents-knowledge';
import type { ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { plainText } from '../../ui/plain-text';

/** What was found; nothing where it cannot be read, as on the desktop. */
function useReferences(projectId: string): readonly AgentInvalidReference[] {
  const loaded = useLoaded(
    `references:${projectId}`,
    async (link) => {
      const answer = await link.request('get-invalid-references', projectId);
      return 'error' in answer ? [] : answer;
    },
    ['agent-profiles-changed'],
  );
  return loaded.data ?? [];
}

export function References({ projectId, focused }: Readonly<{ projectId: string; focused: boolean }>): ReactNode {
  const { dialogs, navigation } = useShell();
  const found = useReferences(projectId);
  const title = `${times(found.length, 'reference')} no longer valid`;
  const show = async (): Promise<void> => {
    // None is shown as unavailable: what is gone is what the file cites, not the file.
    const choices = found.map((one, at) => ({ id: String(at), title: plainText(one.text), detail: plainText(one.where) }));
    const picked = await dialogs.pick({ title: `${title}. ${INVALID_REFERENCES_HINT}`, choices });
    const chosen = found.find((_, at) => String(at) === picked);
    if (!chosen) return;
    if (chosen.profileId) navigation.open('agents.page', { focusOn: { id: chosen.profileId, tab: String(chosen.tab) } });
    else dialogs.notice(`${plainText(chosen.where)} cites it: change it there.`);
  };
  useKeys(focused, found.length ? [{ key: 'f', label: 'broken references', run: () => void show() }] : []);
  return found.length ? <Message text={`${title}: press f`} tone="warning" /> : null;
}
