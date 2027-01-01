// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Try with two agents": the same line of the plan or the todos to two of them, each in a worktree of its own, after a
// yes to what that costs and to what each may do without asking.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { DUEL_COST_NOTE, DUEL_NEEDS_REPOSITORY, secondOfDuel, TWO_AGENTS_NEEDED } from '@axiboard/shared/agents-quality-words';
import type { AgentDuelRequest } from '@axiboard/shared/remote/dto-agents-review';
import type { ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { accepted, attempt } from '../../ui/attempt';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, plainText, State, type Field } from '../../ui/kit';
import { projectOf } from '../../ui/target';
import { useBusy } from '../attempt';
import { useEdits } from '../sessions/options-form';
import { useAgents } from './data';
import { textOf } from './ask-form';
import { mayStartSessions } from './model';
import { permissionWords } from './permission-words';

/** The most of a title the computer takes (src/main/agents/quality/duel.ts). */
const TITLE_MAX = 120;

interface Starting {
  readonly target: ViewTarget;
  /** Two at least. */
  readonly agents: readonly AgentProfileRow[];
  /** One at least. */
  readonly repositories: readonly string[];
  readonly focused: boolean;
}

type Busy = ReturnType<typeof useBusy>;

type Asked = AgentDuelRequest & { folder: string };

/** Starts both after a yes; busy from then on, as nothing starts before it. */
function useStart(agents: readonly AgentProfileRow[], starting: Busy): (asked: Asked) => Promise<void> {
  const { link, dialogs, navigation } = useShell();
  // The folder's settings are read first: a second ctrl+s asks nothing more meanwhile.
  const asking = useBusy();
  const ask = async (asked: Asked): Promise<void> => {
    let folder: Record<string, unknown> = {};
    const read = await attempt(dialogs, async () => {
      folder = fieldsOf(await link.request('get-effective-settings', asked.folder));
    });
    if (!read) return;
    const chosen = asked.profileIds.flatMap((id) => agents.filter((one) => one.id === id));
    const names = chosen.map((one) => plainText(one.name)).join(' and ');
    const may = chosen.map((one) => `${plainText(one.name)} may: ${permissionWords(one, folder)}`).join('\n');
    const text = `${plainText(asked.title)}\n\n${names}, in ${plainText(asked.folder)}.\n\n${may}\n\n${DUEL_COST_NOTE}`;
    if (!(await dialogs.confirm({ title: 'Try with two agents', text, yes: 'Start both', allows: true }))) return;
    await starting.run(async () => {
      if (!(await attempt(dialogs, async () => accepted(await link.request('start-agent-duel', asked))))) return;
      dialogs.notice('Both started. Open either session to compare them.');
      navigation.close();
    });
  };
  return (asked) => asking.run(() => ask(asked));
}

function DuelForm({ target, agents, repositories, focused }: Readonly<Starting>): ReactNode {
  const { dialogs, navigation } = useShell();
  const { values, keep } = useEdits({});
  const starting = useBusy();
  const start = useStart(agents, starting);
  const { title: line = '', prompt = '' } = target.focusOn ?? {};
  const title = line.slice(0, TITLE_MAX);
  const first = textOf(values, 'first', present(agents[0], 'agent').id);
  const second = textOf(values, 'second', present(secondOfDuel(agents), 'agent').id);
  const folder = textOf(values, 'folder', repositories[0]);
  const choices = agents.map((one) => ({ id: one.id, title: `${one.name} (${one.cli})` }));
  const where: Field[] = repositories.length > 1 ? [{ kind: 'choice', id: 'folder', label: 'Repository', value: folder, choices: repositories.map((one) => ({ id: one, title: plainText(one) })) }] : [];
  const fields: Field[] = [...where, { kind: 'choice', id: 'first', label: 'First', value: first, choices }, { kind: 'choice', id: 'second', label: 'Second', value: second, choices, help: DUEL_COST_NOTE }];
  const submit = (): void => {
    if (first === second) dialogs.notice('Choose two different agents that can start.', 'error');
    else if (!starting.busy) void start({ projectId: projectOf(target), title, prompt, profileIds: [first, second], folder });
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(title)} tone="accent" />
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      <Form fields={fields} focused={focused} onChange={keep} onSubmit={submit} onCancel={() => navigation.close()} submitLabel="Start both" />
    </box>
  );
}

export function DuelStartView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const projectId = projectOf(target);
  const agents = useAgents();
  const repositories = useLoaded(`duel-repositories:${projectId}`, (link) => link.request('get-agent-duel-repositories', projectId));
  const able = (agents.data ?? []).filter(mayStartSessions);
  const short = !!agents.data && able.length < 2;
  const bare = repositories.data?.length === 0;
  useKeys(focused && (short || bare), [{ key: 'escape', label: 'back', run: () => navigation.close() }]);
  if (short) return <Message text={TWO_AGENTS_NEEDED} />;
  if (bare) return <Message text={DUEL_NEEDS_REPOSITORY} />;
  return <State of={repositories}>{(found) => <State of={agents}>{() => <DuelForm target={target} agents={able} repositories={found} focused={focused} />}</State>}</State>;
}
