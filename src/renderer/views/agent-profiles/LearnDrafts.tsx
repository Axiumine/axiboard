// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The drafts of a new agent: from a description, to correct before it is created; from a project, with the commands
// and first memories to tick, each with the part of the repository it comes from.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX } from '../../../../shared/src/agent-profile';
import { LEARN_WORDS } from '../../../../shared/src/agents-learn-words';
import type { AgentLearnResult } from '../../../common/ipc/agents-learn-api';
import { changing } from './agent-changes';

type Result<Kind> = Extract<AgentLearnResult, { kind: Kind }>;

interface Identity {
  name: string;
  role: string;
}

function IdentityFields({ value, onChange }: Readonly<{ value: Identity; onChange: (value: Identity) => void }>): ReactElement {
  return (
    <>
      <input className="settings-input" aria-label="Name" maxLength={AGENT_NAME_MAX} value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} />
      <input className="settings-input" aria-label="Role" maxLength={AGENT_ROLE_MAX} value={value.role} onChange={(event) => onChange({ ...value, role: event.target.value })} />
    </>
  );
}

function CreateButton({ isDisabled, onClick }: Readonly<{ isDisabled: boolean; onClick: () => void }>): ReactElement {
  return (
    <div className="agp-form-row">
      <span className="ws-flex" />
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-learn-create" disabled={isDisabled} onClick={onClick}>
        {LEARN_WORDS.create}
      </button>
    </div>
  );
}

export function DraftResult({ result, onCreated }: Readonly<{ result: Result<'draft'>; onCreated: (profileId: string) => void }>): ReactElement {
  const [identity, setIdentity] = useState({ name: result.name, role: result.role });
  const [instructions, setInstructions] = useState(result.instructions);
  const [isBusy, setBusy] = useState(false);
  const create = async (): Promise<void> => {
    setBusy(true);
    const made = await changing(() => window.api.createAgentProfile({ ...identity, instructions }));
    setBusy(false);
    if (made) onCreated(made.id);
  };
  return (
    <>
      <IdentityFields value={identity} onChange={setIdentity} />
      <textarea className="settings-input agp-area agp-area--body" aria-label="Instructions" spellCheck={false} maxLength={AGENT_INSTRUCTIONS_MAX} value={instructions} onChange={(event) => setInstructions(event.target.value)} />
      <CreateButton isDisabled={isBusy || !identity.name.trim()} onClick={() => void create()} />
    </>
  );
}

interface Ticks {
  picked: ReadonlySet<number>;
  toggle: (place: number) => void;
}

function useTicks(): Ticks {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const toggle = (place: number): void => {
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(place)) next.add(place);
      return next;
    });
  };
  return { picked, toggle };
}

function TickList({ title, rows, ticks }: Readonly<{ title: string; rows: readonly { text: string; source: string }[]; ticks: Ticks }>): ReactElement | null {
  if (!rows.length) return null;
  return (
    <fieldset className="agp-learn-ticks">
      <legend>{title}</legend>
      {rows.map((row, place) => (
        <label key={`${row.source}\n${row.text}`}>
          <input type="checkbox" checked={ticks.picked.has(place)} onChange={() => ticks.toggle(place)} />
          <span>{row.text}</span>
          <span className="agp-dim">from {row.source}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function ProjectResult({ result, onCreate }: Readonly<{ result: Result<'project'>; onCreate: (choice: { name: string; role: string; commands: number[]; memories: number[] }) => void }>): ReactElement {
  const [identity, setIdentity] = useState({ name: result.name, role: result.role });
  const commands = useTicks();
  const memories = useTicks();
  return (
    <>
      <IdentityFields value={identity} onChange={setIdentity} />
      <pre className="agp-learn-text">{result.instructions}</pre>
      <TickList title={LEARN_WORDS.commands} rows={result.commands.map((one) => ({ text: `${one.command} — ${one.purpose}`, source: one.source }))} ticks={commands} />
      <TickList title={LEARN_WORDS.memories} rows={result.memories} ticks={memories} />
      <CreateButton isDisabled={!identity.name.trim()} onClick={() => onCreate({ ...identity, commands: [...commands.picked], memories: [...memories.picked] })} />
    </>
  );
}
