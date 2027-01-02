// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight: which todos and plan items, to which agent, from when to when, and how many at once. Each runs in a
// worktree and a branch of its own; nothing is merged or pushed.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { HandOverChoice, HandOverChoices, UnattendedSettings } from '../../../common/ipc/agents-unattended-api';
import { present } from '../../../common/present';
import { AWAY_WORDS, nightWindow } from '../../../../shared/src/agents-away-unattended';
import { AGENTS_MODE_HINT } from '../../../../shared/src/start-permissions';
import { FormDialog } from '../../ui/FormDialog';
import { AskingModeNote } from './AskingModeNote';

export interface HandOverOpening {
  projects: readonly { id: string; name: string; root: string }[];
  agents: readonly AgentProfileRow[];
  settings: UnattendedSettings;
  projectId: string;
  profileId: string;
  /** The entry the dialog opened from, chosen at the start. */
  itemText: string;
}

interface Form {
  projectId: string;
  /** '' for the first of the project. */
  repository: string;
  profileId: string;
  from: string;
  to: string;
  parallel: number;
  chosen: ReadonlySet<string>;
}

interface Choices {
  rows: readonly HandOverChoice[];
  repositories: HandOverChoices['repositories'];
  error: string;
}

function useChoices(projectId: string): Choices {
  const [choices, setChoices] = useState<Choices>({ rows: [], repositories: [], error: '' });
  useEffect(() => {
    let isCurrent = true;
    void window.api.getHandOverChoices(projectId).then((answer) => {
      if (isCurrent) setChoices('error' in answer ? { rows: [], repositories: [], error: answer.error } : { rows: answer.entries, repositories: answer.repositories, error: '' });
    });
    return () => {
      isCurrent = false;
    };
  }, [projectId]);
  return choices;
}

/** The settings a session of the night starts with: those of the project's folder (src/main/agents/unattended-night.ts). */
function useFolderOptions(root: string): Record<string, unknown> {
  const [read, setRead] = useState<{ root: string; options: Record<string, unknown> }>({ root, options: {} });
  useEffect(() => {
    // Settings that cannot be read leave the dialog without the line on them.
    window.api.getEffectiveSettings(root).then(
      (options) => setRead({ root, options }),
      () => setRead({ root, options: {} }),
    );
  }, [root]);
  return read.root === root ? read.options : {};
}

async function send(form: Form, close: () => void): Promise<void> {
  if (!form.chosen.size) throw new Error(AWAY_WORDS.chooseOne);
  const { projectId, repository, profileId, parallel } = form;
  const answer = await window.api.handOverTonight({ projectId, ...(repository && { repository }), profileId, parallel, entryIds: [...form.chosen], ...nightWindow(form.from, form.to, new Date()) });
  if ('error' in answer) throw new Error(answer.error);
  close();
}

type Change = (change: Partial<Form>) => void;

function Entries({ choices, chosen, change }: Readonly<{ choices: Choices; chosen: ReadonlySet<string>; change: Change }>): ReactElement {
  const toggle = (id: string): void => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    change({ chosen: next });
  };
  if (!choices.rows.length) return <div className="agp-dim">{choices.error || AWAY_WORDS.noChoice}</div>;
  return (
    <div className="agp-un-list">
      {choices.rows.map((row) => (
        <label key={row.id} className="agp-un-row">
          <input type="checkbox" checked={chosen.has(row.id)} disabled={row.taken !== ''} onChange={() => toggle(row.id)} />
          <span className="agp-un-text">
            {row.text}
            <span className="agp-dim">{[row.phase ?? 'Todo', row.taken].filter(Boolean).join(' · ')}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function Pick({ label, value, options, onPick }: Readonly<{ label: string; value: string; options: readonly { id: string; name: string }[]; onPick: (id: string) => void }>): ReactElement {
  return (
    <label className="agp-un-field">
      {label}
      <select className="settings-select" value={value} onChange={(event) => onPick(event.target.value)}>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Times({ form, change }: Readonly<{ form: Form; change: Change }>): ReactElement {
  return (
    <div className="agp-un-times">
      <label className="agp-un-field">
        {AWAY_WORDS.startAt}
        <input type="time" className="settings-input" value={form.from} onChange={(event) => change({ from: event.target.value })} />
      </label>
      <label className="agp-un-field">
        {AWAY_WORDS.notAfter}
        <input type="time" className="settings-input" value={form.to} onChange={(event) => change({ to: event.target.value })} />
      </label>
      <label className="agp-un-field">
        {AWAY_WORDS.atOnce}
        <input type="number" className="settings-input" min={1} max={6} value={form.parallel} onChange={(event) => change({ parallel: Number(event.target.value) })} />
      </label>
    </div>
  );
}

function NightMode({ opening, form }: Readonly<{ opening: HandOverOpening; form: Form }>): ReactElement {
  const project = present(
    opening.projects.find(({ id }) => id === form.projectId),
    'project',
  );
  const agent = present(
    opening.agents.find(({ id }) => id === form.profileId),
    'agent',
  );
  const options = useFolderOptions(project.root);
  return <AskingModeNote cli={agent.cli} agent={agent} options={options} hint={AGENTS_MODE_HINT} />;
}

export function HandOverDialog({ opening, onClose }: Readonly<{ opening: HandOverOpening; onClose: () => void }>): ReactElement {
  const { projects, agents, settings } = opening;
  const [form, setForm] = useState<Form>({ projectId: opening.projectId, repository: '', profileId: opening.profileId, from: settings.nightFrom, to: settings.nightTo, parallel: 2, chosen: new Set() });
  const change: Change = (part) => setForm((before) => ({ ...before, ...part }));
  const choices = useChoices(form.projectId);
  useEffect(() => {
    const asked = choices.rows.find((row) => row.text === opening.itemText && !row.taken);
    if (asked) change({ chosen: new Set([asked.id]) });
  }, [choices.rows, opening.itemText]);
  return (
    <FormDialog title={AWAY_WORDS.handOver} className="agp-un-dialog" primaryLabel={AWAY_WORDS.handOverButton} onSubmit={() => send(form, onClose)} onCancel={onClose}>
      <Pick label="Project" value={form.projectId} options={projects} onPick={(projectId) => change({ projectId, repository: '', chosen: new Set() })} />
      {choices.repositories.length > 1 ? <Pick label="Repository" value={form.repository} options={choices.repositories.map(({ path, name }) => ({ id: path, name }))} onPick={(repository) => change({ repository })} /> : null}
      <Entries choices={choices} chosen={form.chosen} change={change} />
      <Pick label="Agent" value={form.profileId} options={agents} onPick={(profileId) => change({ profileId })} />
      <NightMode opening={opening} form={form} />
      <Times form={form} change={change} />
      <div className="agp-dim">{AWAY_WORDS.handOverNote}</div>
    </FormDialog>
  );
}
