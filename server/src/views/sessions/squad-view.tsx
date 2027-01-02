// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New squad…" of a project, as the desktop's dialog: a ready-made squad of sessions for a goal.
import { squadStartNote } from '@axiboard/shared/agent-squads';
import { bypassNote } from '@axiboard/shared/start-permissions';
import type { Project } from '@axiboard/shared/remote/dto';
import type { SquadPresets } from '@axiboard/shared/remote/dto-squad';
import { useContext, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { PreferencesContext } from '../../ui/preferences';
import { attempt, useBusy } from '../attempt';
import { starting } from '../session-overview/holding';
import { squadStarted } from '../session-overview/memory';
import { readSession } from '../schedules/session-settings';
import { CliProblem } from './cli-check';
import { launchedId } from '../terminal/session-terminal';
import { useEdits } from './options-form';
import { projectOf } from '../../ui/target';

const FIRST_PRESET = 'pair';

interface Sources extends SquadPresets {
  readonly labels: ReadonlyMap<string, string>;
}

function useSources() {
  return useLoaded('squads', async (link): Promise<Sources> => {
    const [squads, harnesses] = await Promise.all([link.request('get-squad-presets'), link.request('get-harnesses')]);
    return { ...squads, labels: new Map(harnesses.map((one) => [one.id, one.label])) };
  });
}

function fieldsOf(sources: Sources, project: Project | undefined, values: FormValues): Field[] {
  const preset = String(values['preset'] ?? FIRST_PRESET);
  const members = sources.presets[preset] ?? [];
  // The squads of agents are presets too, whose only session is the lead: here is what each one is.
  const ofAgents = sources.squads ?? [];
  const squad = ofAgents.find(({ id }) => id === preset);
  const titleOf = (id: string, names: string[]): string => ofAgents.find((one) => one.id === id)?.name ?? `${id}: ${names.join(', ')}`;
  const choices = sources.clis.map((id) => ({ id, title: sources.labels.get(id) ?? id }));
  const tracks = (project?.tracks ?? []).filter((track) => track.status !== 'done');
  return [
    {
      kind: 'choice',
      id: 'preset',
      label: 'Preset',
      value: preset,
      help: squad ? squadStartNote(squad) : 'The lead splits the goal and gives the others their tasks; the reviewer reviews them.',
      choices: Object.entries(sources.presets).map(([id, list]) => ({
        id,
        title: titleOf(
          id,
          list.map((one) => one.name),
        ),
      })),
    },
    { kind: 'text', id: 'goal', label: 'Goal', value: String(values['goal'] ?? ''), multiline: true, placeholder: 'What should the squad do?', help: 'What the squad must do. Every session gets it in its first prompt.' },
    { kind: 'choice', id: 'track', label: 'Track', value: String(values['track'] ?? ''), help: 'Its sessions land here and start where the track’s sessions start', choices: [{ id: '', title: 'General' }, ...tracks.map((track) => ({ id: track.id, title: track.name }))] },
    ...members.map((member): Field => ({ kind: 'choice', id: `cli:${member.name}`, label: `CLI of ${member.name}`, value: String(values[`cli:${member.name}`] ?? member.cli), choices })),
  ];
}

/** The CLIs the members of the preset start with, each once. */
const clisOf = (fields: readonly Field[]): string[] => [...new Set(fields.flatMap((field) => (field.kind === 'choice' && field.id.startsWith('cli:') ? [field.value] : [])))];

/** The settings the sessions of the track start with; none while they are read, or when they cannot be. */
function useFolderOptions(projectId: string, trackId: string): Readonly<Record<string, unknown>> | undefined {
  return useLoaded(`squad-modes:${projectId}:${trackId}`, async (link) => (await readSession(link, { projectId, trackId: trackId || null })).defaults).data;
}

/** A line for each CLI that would start with nothing to stop it, as the desktop's dialog has them. */
const unchecked = (options: Readonly<Record<string, unknown>> | undefined, clis: readonly string[]): string[] => (options ? clis.flatMap((cli) => bypassNote({ cli, agent: undefined, options }) ?? []) : []);

/** Starts the squad; what did not start is said, and what started keeps running. */
function useStart(projectId: string, stay: string | undefined) {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  return async (sources: Sources, filled: FormValues): Promise<void> => {
    const presetId = String(filled['preset']);
    const goal = String(filled['goal']).trim();
    if (!goal) {
      dialogs.notice('Write the goal of the squad.', 'error');
      return;
    }
    const clis = Object.fromEntries((sources.presets[presetId] ?? []).map((member) => [member.name, String(filled[`cli:${member.name}`])]));
    const ask = async (): Promise<string | undefined> => {
      const result = await link.request('start-squad', { projectId, trackId: String(filled['track']) || null, presetId, goal, clis });
      if (!result.sessions?.length && result.error) throw new Error(result.error);
      const started = (result.sessions ?? []).flatMap((one) => launchedId(one) ?? []);
      // Asked from a page of cards: they are on it, the lead in front.
      if (stay) squadStarted(preferences, stay, started);
      navigation.close();
      if (result.error) dialogs.notice(`Not all of the squad started: ${result.error}`, 'error');
      return started[0];
    };
    await attempt(dialogs, () => starting(link, ask));
  };
}

export function SquadView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const loaded = useSources();
  const project = useLiveSessions().projects.find((one) => one.id === projectId);
  const start = useStart(projectId, target.focusOn?.['stay']);
  const busy = useBusy();
  const { navigation } = useShell();
  // Only what the user changed is kept: another preset has its own CLI for each member.
  const { values, keep } = useEdits();
  // "New squad…" of a squad of agents opens with it chosen.
  const preset = target.focusOn?.['preset'];
  const asked: FormValues = preset ? { preset } : {};
  const folder = useFolderOptions(projectId, String(values['track'] ?? ''));
  return (
    <State of={loaded}>
      {(sources) => {
        const fields = fieldsOf(sources, project, { ...asked, ...values });
        return (
          <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
            <Message text={project ? `New squad — ${project.name}` : 'New squad'} tone="accent" />
            {busy.busy ? <Message text="Starting…" tone="info" /> : null}
            {clisOf(fields).map((cli) => (
              <CliProblem key={cli} runtime={cli} />
            ))}
            {unchecked(folder, clisOf(fields)).map((note) => (
              <Message key={note} text={note} tone="warning" />
            ))}
            <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void busy.run(() => start(sources, filled))} onCancel={() => navigation.close()} submitLabel="Start squad" />
          </box>
        );
      }}
    </State>
  );
}
