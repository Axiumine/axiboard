// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One skill in the list: on or off, what it is for, how often it was used, where it comes from.
import type { ReactElement } from 'react';
import type { AgentSkill } from '../../../../shared/src/agent-knowledge';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { sessionAge } from './agent-sessions';
import { Toggle } from './settings-fields';
import { deleteSkillTitle, SKILL_WORDS, sourceText, usedText } from '../../../../shared/src/agents-knowledge-skills';
import { SkillFiles } from './SkillFiles';
import { Warnings } from './SkillsTab-warnings';

interface Props {
  skill: AgentSkill;
  /** '/slug:name' for Claude Code, '' for the others. */
  command: string;
  reload: () => void;
  onEdit: () => void;
}

export function SkillRow({ skill, command, reload, onEdit }: Readonly<Props>): ReactElement {
  const setOn = (on: boolean): void => {
    void changing(() => window.api.setAgentSkillOn(skill.id, on)).then(reload);
  };
  const remove = (): void => {
    if (!confirmOnTarget(`${deleteSkillTitle(skill.name)}\n\n${SKILL_WORDS.deleteNote}`)) return;
    void changing(() => window.api.removeAgentSkill(skill.id)).then(reload);
  };
  return (
    <div className="agp-item" data-skill-id={skill.id}>
      <div className="agp-item-text">
        <Warnings warnings={skill.warnings} />
        <p className="agp-mono">{skill.name}</p>
        <span>{skill.description}</span>
        {skill.invalid?.length ? (
          <span className="agp-tag-warn" title={skill.invalid.join('\n')}>
            {skill.invalid.length === 1 ? '1 step' : `${skill.invalid.length} steps`} no longer valid: {skill.invalid[0]}
          </span>
        ) : null}
        <span className="agp-dim agp-about">
          <span title={skill.lastUsedAt ? `Last used ${sessionAge(skill.lastUsedAt)}` : 'Times its sessions used it'}>{usedText(skill.used)}</span>
          {skill.source ? <span>{sourceText(skill.source)}</span> : null}
          {command ? <code className="agp-mono">{command}</code> : null}
        </span>
        <SkillFiles key={skill.filesHash} files={skill.files} read={(path) => window.api.getAgentSkillFile(skill.id, path, false)} />
      </div>
      <Toggle label={`Use ${skill.name}`} isOn={skill.on} onSave={setOn} />
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-edit" aria-label={`Edit ${skill.name}`} title="Edit" onClick={onEdit}>
        <Icon svg={PICONS.pencil(12)} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-delete" aria-label={`Delete ${skill.name}`} title="Delete" onClick={remove}>
        <Icon svg={PICONS.trash(12)} />
      </button>
    </div>
  );
}
