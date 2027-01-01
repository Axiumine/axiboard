// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…": a new session, of the same CLI or another, that carries on the work of this one and may read it. The
// computer chooses the folder and writes the start of the first prompt.
import type { ContinuationPlanDto } from '@axiboard/shared/remote/dto-session-extras';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import type { ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field } from '../../ui/kit';
import { attempt, useBusy } from '../attempt';
import { optionFields, optionsOf, scoped, unscoped, useEdits } from './options-form';
import { sessionOf } from '../../ui/target';

/** The new session works in the old one's folder: a new worktree would not have its uncommitted changes. */
const WITHOUT = ['worktree', 'worktreeName'];
/** Who gets what the new session reads. */
const PROVIDERS: Readonly<Partial<Record<string, string>>> = { claude: 'Anthropic', codex: 'OpenAI', opencode: 'the provider of the OpenCode model' };
const MOST_INSTRUCTIONS = 4000;

interface Sources {
  readonly plan: ContinuationPlanDto;
  readonly clis: readonly Harness[];
  readonly defaults: Record<string, unknown>;
}

function useSources(sessionId: string) {
  return useLoaded(`handoff:${sessionId}`, async (link): Promise<Sources> => {
    const plan = await link.request('plan-continuation', sessionId);
    if ('error' in plan) throw new Error(plan.error);
    const [harnesses, defaults] = await Promise.all([link.request('get-harnesses'), link.request('get-effective-settings', plan.projectPath)]);
    return { plan, clis: harnesses.filter((one) => one.enabled), defaults: fieldsOf(defaults) };
  });
}

function warnings(plan: ContinuationPlanDto, runtime: string): string[] {
  const sent = runtime !== plan.cli || runtime === 'opencode' ? [`What it reads is sent to ${PROVIDERS[runtime] ?? runtime}.`] : [];
  return [
    ...(plan.running ? ['The old session is still running in this folder. Stop it first so two agents do not edit the same files.'] : []),
    'The new session can read this conversation, including what its tools read and answered. A copy of the messages is saved on the computer for up to 30 days.',
    ...sent,
    `Added before your instructions: ${plan.head}`,
  ];
}

function useStart(sessionId: string) {
  const { link, dialogs, navigation } = useShell();
  return async (runtime: string, options: Record<string, unknown>, instructions: string): Promise<void> => {
    await attempt(dialogs, async () => {
      const result = await link.request('continue-session', sessionId, { runtime, options, instructions: instructions.slice(0, MOST_INSTRUCTIONS) });
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      navigation.open('terminal.live', { sessionId: result.sessionId });
    });
  };
}

/** `first` is the CLI picked to start with, as the offer at a limit asks. */
function HandoffForm({ sessionId, sources, focused, first }: Readonly<{ sessionId: string; sources: Sources; focused: boolean; first: string | undefined }>): ReactNode {
  const { plan, clis, defaults } = sources;
  const { navigation } = useShell();
  const start = useStart(sessionId);
  const starting = useBusy();
  const { values, keep } = useEdits();
  const picked = String(values['runtime'] ?? first ?? plan.cli);
  const runtime = clis.some((cli) => cli.id === picked) ? picked : (clis[0]?.id ?? plan.cli);
  const shape = { without: WITHOUT };
  const instructions = String(values['instructions'] ?? plan.instructions);
  const fields: Field[] = [
    { kind: 'choice', id: 'runtime', label: 'Agent', value: runtime, choices: clis.map(({ id, label }) => ({ id, title: label })) },
    { kind: 'text', id: 'instructions', label: 'Instructions', value: instructions, multiline: true },
    ...scoped(runtime, optionFields(runtime, { ...defaults, ...unscoped(runtime, values) }, shape)),
  ];
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Continue session — ${plan.title}`} tone="accent" />
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      {warnings(plan, runtime).map((text) => (
        <Message key={text} text={text} />
      ))}
      <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void starting.run(() => start(runtime, optionsOf(runtime, unscoped(runtime, filled), defaults, shape), instructions))} onCancel={() => navigation.close()} submitLabel="Start" />
    </box>
  );
}

export function HandoffView({ target, focused }: ViewProps): ReactNode {
  const sessionId = sessionOf(target);
  const loaded = useSources(sessionId);
  return <State of={loaded}>{(sources) => <HandoffForm sessionId={sessionId} sources={sources} focused={focused} first={target.focusOn?.['runtime']} />}</State>;
}
