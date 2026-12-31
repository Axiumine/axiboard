// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Skills tab: the changes its sessions propose, then the skills of this agent, to write, import and turn on or off.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentSkill, AgentSkillDraft } from '../../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { changing } from './agent-changes';
import { useAgentSkills } from './agent-knowledge-reads';
import { ReadState } from './agent-knowledge-state';
import type { AgentTabProps } from './agent-tabs';
import { openLearnDialog } from './learn-dialog';
import { SkillEditor } from './SkillsTab-editor';
import { SkillImport } from './SkillsTab-import';
import { isNewSkill } from './SkillsTab-model';
import { leaveEditors } from './unsaved-editors';
import { SkillProposal } from './SkillsTab-proposal';
import { SkillRow } from './SkillsTab-row';

const BLANK: AgentSkillDraft = { name: '', description: '', body: '' };

/** What is open above the list. */
type Open = { kind: 'edit'; draft: AgentSkillDraft } | { kind: 'import' } | null;

function Toolbar({ profileId, onOpen }: Readonly<{ profileId: string; onOpen: (open: Open) => void }>): ReactElement {
  return (
    <div className="agp-toolbar">
      <span className="agp-dim">Used only by this agent. The skills of the project and of your home stay available.</span>
      <span className="ws-flex" />
      <button type="button" className="ws-btn ws-btn--sm agp-import-open" onClick={() => onOpen({ kind: 'import' })}>
        Import…
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-from-session" onClick={() => openLearnDialog({ mode: 'session', what: 'skill', profileId })}>
        From a session…
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-new-skill" onClick={() => onOpen({ kind: 'edit', draft: BLANK })}>
        <Icon svg={PICONS.plus(11)} /> New skill
      </button>
    </div>
  );
}

interface ListProps {
  agent: AgentProfile;
  skills: readonly AgentSkill[];
  reload: () => void;
  onOpen: (open: Open) => void;
}

function List({ agent, skills, reload, onOpen }: Readonly<ListProps>): ReactElement {
  const listed = skills.filter((skill) => !isNewSkill(skill));
  return (
    <section className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Skills</span>
        <span className="ws-card-meta">{listed.length}</span>
      </div>
      {listed.length ? null : <div className="ws-card-text">No skill yet. New skill writes one; Import… copies one you have.</div>}
      {listed.map((skill) => (
        <SkillRow key={skill.id} skill={skill} command={agent.cli === 'claude' ? `/${agent.slug}:${skill.name}` : ''} reload={reload} onEdit={() => onOpen({ kind: 'edit', draft: { id: skill.id, name: skill.name, description: skill.description, body: skill.body } })} />
      ))}
    </section>
  );
}

export function SkillsTab({ profile }: Readonly<AgentTabProps>): ReactElement {
  const read = useAgentSkills(profile.id);
  const [open, setOpen] = useState<Open>(null);
  const close = (): void => setOpen(null);
  // What is being written goes with the editor another choice replaces.
  const show = (next: Open): void => {
    if (leaveEditors()) setOpen(next);
  };
  const save = async (draft: AgentSkillDraft): Promise<boolean> => {
    const saved = await changing(() => window.api.saveAgentSkill(profile.id, draft));
    if (saved) read.reload();
    return !!saved;
  };
  return (
    <ReadState read={read}>
      <div className="agp-page">
        <Toolbar profileId={profile.id} onOpen={show} />
        {open?.kind === 'edit' ? <SkillEditor key={open.draft.id ?? ''} start={open.draft} taken={read.data.filter((skill) => skill.id !== open.draft.id).map((skill) => skill.name)} onSave={save} onClose={close} /> : null}
        {open?.kind === 'import' ? <SkillImport agentId={profile.id} onClose={close} onImported={read.reload} /> : null}
        {read.data.map((skill) => (
          <SkillProposal key={skill.id} skill={skill} reload={read.reload} />
        ))}
        <List agent={profile} skills={read.data} reload={read.reload} onOpen={show} />
      </div>
    </ReadState>
  );
}
