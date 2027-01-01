// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…": a new session, of the same CLI or another, with an agent or none, that carries on the work of this one
// and may read it. The computer chooses the folder and writes the start of the first prompt.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { ContinuationPlanDto } from '@axiboard/shared/remote/dto-session-extras';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import type { ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { sessionOf } from '../../ui/target';
import { ask } from '../agents/data';
import { mayStartSessions } from '../agents/model';
import { attempt, useBusy } from '../attempt';
import { CliProblem } from './cli-check';
import { useCodexModels } from './codex-models';
import { agentOptions, givenWith, mayStart } from './new-agent';
import { editedOptions, formFields, optionsOf, optionsProblem, scoped, unscoped, useEdits } from './options-form';

/** The new session works in the old one's folder: a new worktree would not have its uncommitted changes. */
const WITHOUT = ['worktree', 'worktreeName'];
/** Who gets what the new session reads. */
const PROVIDERS: Readonly<Partial<Record<string, string>>> = { claude: 'Anthropic', codex: 'OpenAI', opencode: 'the provider of the OpenCode model' };
const MOST_INSTRUCTIONS = 4000;

interface Sources {
  readonly plan: ContinuationPlanDto;
  readonly clis: readonly Harness[];
  readonly defaults: Record<string, unknown>;
  /** The agents that can start a session. */
  readonly agents: readonly AgentProfileRow[];
}

function useSources(sessionId: string) {
  return useLoaded(`handoff:${sessionId}`, async (link): Promise<Sources> => {
    const plan = await link.request('plan-continuation', sessionId);
    if ('error' in plan) throw new Error(plan.error);
    const [harnesses, defaults, agents] = await Promise.all([link.request('get-harnesses'), link.request('get-effective-settings', plan.projectPath), link.has('get-agents') ? ask(link, 'get-agent-profiles') : []]);
    return { plan, clis: harnesses.filter((one) => one.enabled), defaults: fieldsOf(defaults), agents: agents.filter(mayStartSessions) };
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

interface Picked {
  readonly agent: AgentProfileRow | undefined;
  readonly runtime: string;
}

/**
 * The agent and the CLI: the old session's, until others are picked. Another agent brings its CLI; `first` is the CLI the
 * view was opened for, as the offer at a limit asks.
 */
function pickedOf({ plan, clis, agents }: Sources, values: FormValues, first: string | undefined): Picked {
  const agentId = String(values['agent'] ?? plan.agentProfileId ?? '');
  const agent = agents.find((one) => one.id === agentId);
  const own = agent && agent.id !== plan.agentProfileId ? agent.cli : plan.cli;
  const wanted = String(values[`runtime:${agentId}`] ?? first ?? own);
  const runtime = clis.some((cli) => cli.id === wanted) ? wanted : (clis[0]?.id ?? plan.cli);
  return { agent, runtime };
}

function agentFields(agents: readonly AgentProfileRow[], agent: AgentProfileRow | undefined): Field[] {
  if (!agents.length) return [];
  const choices = [{ id: '', title: 'No agent' }, ...agents.map(({ id, name }) => ({ id, title: name }))];
  return [{ kind: 'choice', id: 'agent', label: 'Agent', value: agent?.id ?? '', choices, help: agent?.role || undefined }];
}

/**
 * What the new session is told of its agent: none is said as such where the old one had one, which the computer would
 * else go on with. The desktop starts without it too when that agent cannot start a session any more.
 */
function withAgent({ agentProfileId }: ContinuationPlanDto, { agent }: Picked, options: Record<string, unknown>, edited: FormValues): Record<string, unknown> {
  if (agent) return agentOptions(agent.id, options, edited);
  return agentProfileId ? { ...options, agentProfileId: '' } : options;
}

interface Continued {
  readonly runtime: string;
  readonly options: Record<string, unknown>;
  readonly instructions: string;
}

function useStart(sessionId: string, plan: ContinuationPlanDto) {
  const { link, dialogs, navigation } = useShell();
  return async ({ agent, ...continued }: Continued & { agent: AgentProfileRow | undefined }): Promise<void> => {
    const refused = optionsProblem(continued.runtime, continued.options);
    if (refused) {
      dialogs.notice(refused, 'error');
      return;
    }
    const place = { projectPath: plan.projectPath, ...(plan.projectId ? { projectId: plan.projectId } : {}) };
    if (agent && !(await mayStart({ link, dialogs }, { agent, place, runtime: continued.runtime, account: continued.options['claudeConfigDir'] }))) return;
    await attempt(dialogs, async () => {
      const result = await link.request('continue-session', sessionId, { ...continued, instructions: continued.instructions.slice(0, MOST_INSTRUCTIONS) });
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      navigation.open('terminal.live', { sessionId: result.sessionId });
    });
  };
}

function useHandoffForm(sources: Sources, first: string | undefined) {
  const { plan, clis, agents } = sources;
  const { values, keep } = useEdits();
  const picked = pickedOf(sources, values, first);
  const { agent, runtime } = picked;
  const defaults = givenWith(sources.defaults, agent, runtime);
  const shape = { without: WITHOUT, codex: useCodexModels() };
  const agentId = agent?.id ?? '';
  // Another agent or CLI has options of its own.
  const scope = `${runtime}:${agentId}`;
  const instructions = String(values['instructions'] ?? plan.instructions);
  const fields: Field[] = [
    ...agentFields(agents, agent),
    { kind: 'choice', id: `runtime:${agentId}`, label: 'CLI', value: runtime, choices: clis.map(({ id, label }) => ({ id, title: label })) },
    { kind: 'text', id: 'instructions', label: 'Instructions', value: instructions, multiline: true },
    ...scoped(scope, formFields(runtime, { given: defaults, own: unscoped(scope, values), shape })),
  ];
  const continuedWith = (filled: FormValues): Continued => {
    const options = optionsOf(runtime, unscoped(scope, filled), defaults, shape);
    const edited = editedOptions(runtime, { given: defaults, own: unscoped(scope, values), codex: shape.codex });
    return { runtime, options: withAgent(plan, picked, options, edited), instructions };
  };
  const change = (all: FormValues, id: string): void => {
    keep(all, id);
    // "No agent" keeps the CLI that was on screen, as the desktop's window does.
    if (id === 'agent' && all[id] === '' && values['runtime:'] === undefined) keep({ 'runtime:': runtime }, 'runtime:');
  };
  return { fields, change, agent, runtime, continuedWith };
}

function HandoffForm({ sessionId, sources, focused, first }: Readonly<{ sessionId: string; sources: Sources; focused: boolean; first: string | undefined }>): ReactNode {
  const { plan } = sources;
  const { navigation } = useShell();
  const start = useStart(sessionId, plan);
  const starting = useBusy();
  const form = useHandoffForm(sources, first);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Continue session — ${plan.title}`} tone="accent" />
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      <CliProblem runtime={form.runtime} />
      {warnings(plan, form.runtime).map((text) => (
        <Message key={text} text={text} />
      ))}
      <Form fields={form.fields} focused={focused} onChange={form.change} onSubmit={(filled) => void starting.run(() => start({ ...form.continuedWith(filled), agent: form.agent }))} onCancel={() => navigation.close()} submitLabel="Start" />
    </box>
  );
}

export function HandoffView({ target, focused }: ViewProps): ReactNode {
  const sessionId = sessionOf(target);
  const loaded = useSources(sessionId);
  return <State of={loaded}>{(sources) => <HandoffForm sessionId={sessionId} sources={sources} focused={focused} first={target.focusOn?.['runtime']} />}</State>;
}
