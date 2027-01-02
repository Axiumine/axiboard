// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a case, new, changed or filled in from work that was turned down. Saving it approves its commands.
import { readTrialCase, type TrialCaseDraft } from '@axiboard/shared/agent-trials';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import { useLoaded, useMayLeave, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, plainText, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useBusy } from '../attempt';
import { request, useAgents } from './data';
import { draftOfCase, projectOfForm, trialFields, type TrialSources } from './trial-fields';

export interface TrialFormProps {
  readonly agentId: string;
  readonly start: TrialCaseDraft;
  /** It was filled in for the user: it is lost by leaving even with nothing typed. */
  readonly filled: boolean;
  readonly focused: boolean;
  readonly close: () => void;
}

function useSources(project: string): TrialSources {
  const { projects } = useLiveSessions();
  const agents = useAgents();
  const folders = useLoaded(`trial-folders:${project}`, async (link) => (project ? await request(link, 'get-agent-trial-folders', project) : []));
  return {
    projects: projects.filter((one) => one.status !== 'done').map((one) => ({ id: one.id, title: one.name })),
    folders: folders.data ?? [],
    reviewers: (agents.data ?? []).filter((agent) => agent.status === 'active' && agent.approved).map((agent) => ({ id: agent.id, title: plainText(agent.name) })),
  };
}

export function TrialForm({ agentId, start, filled, focused, close }: TrialFormProps): ReactNode {
  const { link, dialogs } = useShell();
  const [values, setValues] = useState<FormValues>({});
  const sources = useSources(projectOfForm(start, values));
  const saved = useUnsaved(filled || Object.keys(values).length > 0 ? 'the trial case you are writing' : null);
  const mayLeave = useMayLeave();
  const { run } = useBusy();
  const save = async (written: FormValues): Promise<void> => {
    // Read here as the computer reads it, so that what is wrong is said in its words.
    if (!(await attempt(dialogs, () => request(link, 'save-agent-trial', agentId, readTrialCase(draftOfCase(start.id, written)))))) return;
    saved();
    close();
  };
  const keep = (all: FormValues, id: string): void => setValues((was) => ({ ...was, ...Object.fromEntries(Object.entries(all).filter(([key]) => key === id)) }));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(start.id ? `Case: ${start.name}` : 'New case')} tone="accent" />
      <Message text={TRIAL_WORDS.commandsNote} />
      <Form fields={trialFields(start, values, sources)} focused={focused} onChange={keep} onSubmit={(written) => void run(() => save(written))} onCancel={() => mayLeave(close)} submitLabel={TRIAL_WORDS.saveCase} />
    </box>
  );
}
