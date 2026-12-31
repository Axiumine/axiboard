// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings tab of an agent: who it is, what it runs on and what it may do.
import type { ReactElement } from 'react';
import { AGENT_NAME_MAX, AGENT_ROLE_MAX, type AgentDraft } from '../../../../shared/src/agent-profile';
import { SETTINGS_WORDS } from '../../../../shared/src/agents-roster-settings';
import { changeAgent } from './agent-changes';
import type { AgentTabProps } from './agent-tabs';
import { AllowedSettings } from './AllowedSettings';
import { LookPicker } from './LookPicker';
import { ResetAgent } from './ResetAgent';
import { RunsWithSettings } from './RunsWithSettings';
import { Field, Group, TextSetting } from './settings-fields';
import { WeeklyLimit } from '../unattended/WeeklyLimit';

export function SettingsTab({ profile, row }: Readonly<AgentTabProps>): ReactElement {
  const save = (change: AgentDraft): Promise<boolean> => changeAgent(profile.id, change).then(Boolean);
  return (
    <div className="agp-settings">
      <Group title="Identity">
        <Field label="Name" wide>
          <TextSetting label="Name" value={profile.name} maxLength={AGENT_NAME_MAX} onSave={(name) => save({ name })} />
        </Field>
        <Field label="What it is for" text={SETTINGS_WORDS.purpose} wide>
          <TextSetting label="What it is for" value={profile.role} maxLength={AGENT_ROLE_MAX} onSave={(role) => save({ role })} />
        </Field>
        <Field label="Icon and color" wide>
          <LookPicker icon={profile.icon} color={profile.color} onPick={(change) => void save(change)} />
        </Field>
      </Group>
      <RunsWithSettings agent={profile} />
      <AllowedSettings agent={profile} />
      <WeeklyLimit agent={profile} />
      <ResetAgent key={profile.id} profile={profile} row={row} />
    </div>
  );
}
