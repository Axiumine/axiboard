// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Runs with": everything the agent brings to this start, the permissions and the account too, to change for this one.

import { ActivityIndicator } from 'react-native';

import type { RunsWithState } from '@/agents/actions/useRunsWith';
import { PERMISSION_FIELDS } from '@/agents/actions/runs-with';
import { ErrorText, Hint, Label, SwitchRow } from '@/components/form';
import { OptionsForm } from '@/components/OptionsForm';
import { SectionLink } from '@/components/project/Section';
import { colors } from '@/theme';

/** `without`: the settings this start does not offer. */
export function RunsWith({ state, readOnly, without = [] }: { state: RunsWithState; readOnly?: boolean; without?: readonly string[] }) {
  const { values, cli, change, error } = state;
  if (!state.on) return null;
  if (error)
    return (
      <>
        <ErrorText>{error}</ErrorText>
        <SectionLink label="Try again" onPress={state.reload} />
      </>
    );
  if (!values) return <ActivityIndicator color={colors.accent} />;
  return (
    <>
      <Label>Runs with</Label>
      <Hint>From the agent. Change it here for this session only.</Hint>
      {readOnly ? <Hint>Read only: it is asked to change nothing.</Hint> : null}
      <OptionsForm runtime={cli} values={values} onChange={change} without={readOnly ? [...without, ...PERMISSION_FIELDS] : without} />
      {cli === 'claude' && !readOnly ? <SwitchRow label="Dangerous Skip" help="Skip all permission prompts" value={!!values.dangerouslySkipPermissions} onChange={(on) => change({ ...values, dangerouslySkipPermissions: on, ...(on ? { permissionMode: null } : {}) })} /> : null}
    </>
  );
}
